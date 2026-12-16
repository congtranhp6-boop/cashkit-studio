import { Router } from 'express';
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
  isLoginLocked,
  isReservedHandle,
  recordAccountCreatedForIp,
  recordLoginFailure,
  validateEmailAddress,
  validatePasswordStrength,
} from '../security.ts';
import { generateCode } from '../vietqr.ts';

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

  const loginLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 12,
    keyPrefix: 'auth_login',
    message: 'Quá nhiều lần thử đăng nhập. Vui lòng đợi 10 phút.',
  });

  const registerLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 12,
    keyPrefix: 'auth_reg',
    message: 'Quá nhiều yêu cầu đăng ký từ mạng của bạn. Vui lòng thử lại sau.',
  });

  router.get('/me', (req: AuthedRequest, res) => {
    res.json({
      user: req.user || null,
      demoMode: process.env.DEMO_MODE !== 'false',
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

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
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

    const ipHash = hashClientIp(req, getJwtSecret(db));
    let referredByUserId: number | null = null;
    const rawRefCode = asString(body.refCode, 24).toUpperCase();
    if (rawRefCode) {
      const refRow = db
        .prepare('SELECT id, email, registered_ip_hash FROM users WHERE UPPER(ref_code) = ?')
        .get(rawRefCode) as
        | { id: number; email: string; registered_ip_hash: string }
        | undefined;
      if (refRow) {
        if (
          (req.user && req.user.id === refRow.id) ||
          refRow.email.toLowerCase() === cleanEmail ||
          (refRow.registered_ip_hash && refRow.registered_ip_hash === ipHash)
        ) {
          res.status(400).json({
            error:
              'Không thể áp dụng mã giới thiệu (Affiliate) của chính bạn trên cùng thiết bị hoặc kết nối mạng.',
          });
          return;
        }
        referredByUserId = refRow.id;
      }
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
          `INSERT INTO users (email, password_hash, name, handle, role, plan, ref_code, referred_by_user_id, token_version, registered_ip_hash, created_at)
           VALUES (?, ?, ?, ?, 'user', 'free', ?, ?, 1, ?, ?)`
        )
        .run(
          cleanEmail,
          pwHash,
          cleanName,
          finalHandle,
          userRefCode,
          referredByUserId,
          ipHash,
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

    const lock = isLoginLocked(cleanEmail);
    if (lock.locked) {
      res.setHeader('Retry-After', String(lock.retryAfterSec));
      res.status(429).json({
        error: 'Tài khoản tạm khóa 15 phút do nhập sai mật khẩu quá 5 lần.',
      });
      return;
    }

    if (rawPassword.length > 128) {
      recordLoginFailure(cleanEmail);
      res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(cleanEmail) as unknown as UserRow | undefined;

    if (!row || !verifyPassword(rawPassword, row.password_hash)) {
      recordLoginFailure(cleanEmail);
      res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
      return;
    }

    clearLoginFailures(cleanEmail);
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
