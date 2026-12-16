import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  hashPassword,
  verifyPassword,
  signToken,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  toSafeUser,
  getJwtSecret,
  extractRequestToken,
  revokeToken,
  parseCookies,
  isPaidPlan,
  type AuthedRequest,
  type UserRow,
} from '../auth.ts';
import {
  asString,
  canCreateAccountForIp,
  clearLoginFailures,
  createRateLimiter,
  getClientIp,
  hashClientIp,
  hashClientSubnet,
  isDemoMode,
  isIpLoginSprayBlocked,
  isLoginLocked,
  isReservedHandle,
  recordAccountCreatedForIp,
  recordLoginFailure,
  validateEmailAddress,
  validatePasswordStrength,
} from '../security.ts';
import { generateCode } from '../vietqr.ts';

const DEVICE_COOKIE = 'ck_did';

function ensureDeviceIdHash(req: Request, res: Response, secret: string): string {
  const cookies = parseCookies(req.headers.cookie);
  let did = cookies[DEVICE_COOKIE] || '';
  if (!/^[a-f0-9]{32}$/.test(did)) {
    did = crypto.randomBytes(16).toString('hex');
    const isProd = process.env.NODE_ENV === 'production';
    const parts = [
      `${DEVICE_COOKIE}=${did}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=31536000',
    ];
    if (isProd && process.env.COOKIE_SECURE !== 'false') {
      parts.push('Secure');
    }
    res.append('Set-Cookie', parts.join('; '));
  }
  return crypto.createHash('sha256').update(`${secret}:did:${did}`).digest('hex').slice(0, 32);
}

function slugifyHandle(raw: string): string {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 20);
  return clean.length >= 3 ? clean : `shop${Math.floor(1000 + Math.random() * 9000)}`;
}

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();

  // High flood cap per IP (NAT-friendly); brute-force & spray are enforced per-email (5 fails) & failed-only per-IP (20 fails)
  const loginLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 40,
    keyPrefix: 'auth_login',
    message: 'Quá nhiều yêu cầu đăng nhập từ mạng của bạn. Vui lòng đợi ít phút.',
  });

  const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    keyPrefix: 'auth_reg',
    message: 'Quá nhiều yêu cầu đăng ký từ mạng của bạn. Vui lòng thử lại sau.',
  });

  router.get('/me', (req: AuthedRequest, res) => {
    res.json({
      user: req.user || null,
      demoMode: isDemoMode(),
    });
  });

  router.post('/register', registerLimiter, (req: AuthedRequest, res) => {
    const body = req.body as Record<string, unknown>;
    if (
      typeof body.email !== 'string' ||
      typeof body.password !== 'string' ||
      typeof body.name !== 'string'
    ) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ email, mật khẩu và họ tên hợp lệ.' });
      return;
    }

    if (body.handle !== undefined && typeof body.handle !== 'string') {
      res.status(400).json({ error: 'Đường dẫn gian hàng không hợp lệ.' });
      return;
    }

    const clientIp = getClientIp(req);
    if (!canCreateAccountForIp(clientIp)) {
      res.status(429).json({
        error: 'Bạn đã tạo tối đa số lượng tài khoản cho phép trong 1 giờ qua.',
      });
      return;
    }

    const emailCheck = validateEmailAddress(body.email);
    if (!emailCheck.ok) {
      res.status(400).json({ error: emailCheck.error || 'Email không hợp lệ.' });
      return;
    }
    const cleanEmail = emailCheck.email;
    const canonicalEmail = emailCheck.canonicalEmail;

    const pwCheck = validatePasswordStrength(body.password);
    if (!pwCheck.ok) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }

    const cleanName = asString(body.name, 80);
    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Vui lòng nhập họ tên hoặc tên shop (tối thiểu 2 ký tự).' });
      return;
    }

    const exists = db
      .prepare(
        `SELECT id FROM users
         WHERE LOWER(email) = ? OR (canonical_email != '' AND canonical_email = ?)`
      )
      .get(cleanEmail, canonicalEmail);
    if (exists) {
      res.status(409).json({ error: 'Email này đã được đăng ký.' });
      return;
    }

    const rawHandle = asString(body.handle, 32);
    let baseHandle: string;
    if (rawHandle.length > 0) {
      const cleanExplicit = rawHandle
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'd')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 20);
      if (cleanExplicit.length < 3) {
        res.status(400).json({
          error: 'Đường dẫn gian hàng phải ít nhất 3 ký tự chữ/số không dấu (a-z, 0-9).',
        });
        return;
      }
      if (isReservedHandle(cleanExplicit)) {
        res.status(400).json({
          error: 'Đường dẫn gian hàng này thuộc danh sách hệ thống bảo lưu, vui lòng chọn tên khác.',
        });
        return;
      }
      baseHandle = cleanExplicit;
    } else {
      baseHandle = slugifyHandle(cleanName || cleanEmail.split('@')[0]);
      if (isReservedHandle(baseHandle)) {
        baseHandle = `shop${Math.floor(1000 + Math.random() * 9000)}`;
      }
    }

    let finalHandle = baseHandle;
    let suffix = 1;
    while (
      isReservedHandle(finalHandle) ||
      db.prepare('SELECT id FROM users WHERE handle = ?').get(finalHandle) ||
      db.prepare('SELECT user_id FROM store_profiles WHERE handle = ?').get(finalHandle)
    ) {
      finalHandle = `${baseHandle}${suffix++}`;
    }

    const secret = getJwtSecret(db);
    const ipHash = hashClientIp(req, secret);
    const subnetHash = hashClientSubnet(req, secret);
    const deviceHash = ensureDeviceIdHash(req, res, secret);

    let referredByUserId: number | null = null;
    const rawRefCode = asString(body.refCode, 24).toUpperCase();
    if (rawRefCode) {
      const refRow = db
        .prepare(
          `SELECT id, email, canonical_email, role, plan, plan_expires_at, email_verified,
                  registered_ip_hash, registered_subnet_hash, device_id_hash
           FROM users
           WHERE UPPER(ref_code) = ?`
        )
        .get(rawRefCode) as
        | {
            id: number;
            email: string;
            canonical_email: string;
            role: 'user' | 'admin';
            plan: 'free' | 'pro' | 'lifetime';
            plan_expires_at: number | null;
            email_verified: number;
            registered_ip_hash: string;
            registered_subnet_hash: string;
            device_id_hash: string;
          }
        | undefined;

      if (!refRow) {
        res.status(400).json({ error: 'Mã giới thiệu không tồn tại.' });
        return;
      }

      const isSelfReferral =
        (req.user && req.user.id === refRow.id) ||
        refRow.email.toLowerCase() === cleanEmail ||
        (refRow.canonical_email && refRow.canonical_email === canonicalEmail) ||
        (refRow.registered_ip_hash && refRow.registered_ip_hash === ipHash) ||
        (refRow.registered_subnet_hash && refRow.registered_subnet_hash === subnetHash) ||
        (refRow.device_id_hash && refRow.device_id_hash === deviceHash);

      if (isSelfReferral) {
        res.status(400).json({
          error:
            'Không thể áp dụng mã giới thiệu (Affiliate) của chính bạn trên cùng thiết bị hoặc kết nối mạng.',
        });
        return;
      }

      if (!isPaidPlan(refRow) && refRow.email_verified !== 1) {
        res.status(400).json({
          error:
            'Mã giới thiệu chưa được kích hoạt (chỉ tài khoản Đối tác đã xác thực hoặc gói Pro/Lifetime mới có quyền giới thiệu nhận hoa hồng).',
        });
        return;
      }

      referredByUserId = refRow.id;
    }

    let userRefCode = generateCode('CK', 6);
    while (db.prepare('SELECT id FROM users WHERE ref_code = ?').get(userRefCode)) {
      userRefCode = generateCode('CK', 6);
    }

    const now = Date.now();
    const pwHash = hashPassword(body.password);
    let userId = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db
        .prepare(
          `INSERT INTO users
           (email, canonical_email, password_hash, name, handle, role, plan, ref_code, referred_by_user_id, email_verified, token_version, registered_ip_hash, registered_subnet_hash, device_id_hash, created_at)
           VALUES (?, ?, ?, ?, ?, 'user', 'free', ?, ?, 0, 1, ?, ?, ?, ?)`
        )
        .run(
          cleanEmail,
          canonicalEmail,
          pwHash,
          cleanName,
          finalHandle,
          userRefCode,
          referredByUserId,
          ipHash,
          subnetHash,
          deviceHash,
          now
        );

      userId = Number(result.lastInsertRowid);

      // Auto-create starter Bio-Store profile
      db.prepare(
        `INSERT INTO store_profiles (user_id, handle, display_name, headline, bio, avatar_emoji, theme, updated_at)
         VALUES (?, ?, ?, ?, ?, '🚀', 'emerald', ?)`
      ).run(
        userId,
        finalHandle,
        cleanName,
        'Sản phẩm số & Deal chọn lọc chính hãng',
        'Chào mừng bạn ghé thăm gian hàng của tôi! Bấm vào từng mục bên dưới để nhận ưu đãi hoặc tài liệu ngay.',
        now
      );

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Email hoặc đường dẫn gian hàng đã được đăng ký.' });
        return;
      }
      throw err;
    }

    recordAccountCreatedForIp(clientIp);
    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
    const token = signToken(db, userId, created.token_version ?? 1);
    setSessionCookie(res, token);

    res.status(201).json({ user: toSafeUser(created) });
  });

  router.post('/login', loginLimiter, (req, res) => {
    const body = req.body as Record<string, unknown>;
    if (typeof body.email !== 'string' || typeof body.password !== 'string') {
      res.status(400).json({ error: 'Vui lòng nhập email và mật khẩu hợp lệ.' });
      return;
    }

    const cleanEmail = asString(body.email, 120).toLowerCase();
    const rawPassword = body.password;
    if (!cleanEmail || rawPassword.length === 0) {
      res.status(400).json({ error: 'Vui lòng nhập email và mật khẩu.' });
      return;
    }

    const clientIp = getClientIp(req);
    const ipSpray = isIpLoginSprayBlocked(clientIp);
    if (ipSpray.locked) {
      res.setHeader('Retry-After', String(ipSpray.retryAfterSec));
      res.status(429).json({
        error: 'Quá nhiều lần đăng nhập thất bại từ mạng của bạn. Vui lòng thử lại sau 10 phút.',
      });
      return;
    }

    const emailLock = isLoginLocked(cleanEmail);
    if (emailLock.locked) {
      res.setHeader('Retry-After', String(emailLock.retryAfterSec));
      res.status(429).json({
        error: 'Tài khoản tạm khóa 15 phút do nhập sai mật khẩu quá 5 lần.',
      });
      return;
    }

    if (rawPassword.length > 128) {
      recordLoginFailure(cleanEmail, clientIp);
      res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
      .get(cleanEmail) as unknown as UserRow | undefined;

    if (!row || !verifyPassword(rawPassword, row.password_hash)) {
      recordLoginFailure(cleanEmail, clientIp);
      res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
      return;
    }

    clearLoginFailures(cleanEmail);
    const secret = getJwtSecret(db);
    const deviceHash = ensureDeviceIdHash(req, res, secret);
    if (!row.device_id_hash) {
      db.prepare('UPDATE users SET device_id_hash = ? WHERE id = ?').run(deviceHash, row.id);
    }

    const token = signToken(db, row.id, row.token_version ?? 1);
    setSessionCookie(res, token);
    res.json({ user: toSafeUser(row) });
  });

  router.post('/logout', (req, res) => {
    revokeToken(db, extractRequestToken(req));
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.put('/profile', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const body = req.body as Record<string, unknown>;

    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as unknown as UserRow;

    let rotatedSession = false;
    if (body.newPassword !== undefined && body.newPassword !== '') {
      if (typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') {
        res.status(400).json({ error: 'Mật khẩu không hợp lệ.' });
        return;
      }
      if (!verifyPassword(body.currentPassword, row.password_hash)) {
        res.status(400).json({ error: 'Mật khẩu hiện tại không đúng.' });
        return;
      }
      const pwCheck = validatePasswordStrength(body.newPassword);
      if (!pwCheck.ok) {
        res.status(400).json({ error: pwCheck.error });
        return;
      }
      const nextVersion = (row.token_version ?? 1) + 1;
      db.prepare('UPDATE users SET password_hash = ?, token_version = ? WHERE id = ?').run(
        hashPassword(body.newPassword),
        nextVersion,
        uid
      );
      revokeToken(db, extractRequestToken(req));
      const freshToken = signToken(db, uid, nextVersion);
      setSessionCookie(res, freshToken);
      rotatedSession = true;
    }

    const nextName =
      body.name !== undefined ? asString(body.name, 80) || row.name : row.name;
    const nextBankBin =
      body.bank_bin !== undefined ? asString(body.bank_bin, 16) : row.bank_bin;
    const nextBankAcc =
      body.bank_account_no !== undefined ? asString(body.bank_account_no, 32) : row.bank_account_no;
    const nextBankName =
      body.bank_account_name !== undefined
        ? asString(body.bank_account_name, 80).toUpperCase()
        : row.bank_account_name;

    db.prepare(
      `UPDATE users
       SET name = ?, bank_bin = ?, bank_account_no = ?, bank_account_name = ?
       WHERE id = ?`
    ).run(nextName, nextBankBin, nextBankAcc, nextBankName, uid);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as unknown as UserRow;
    res.json({ user: toSafeUser(updated), rotatedSession });
  });

  return router;
}
