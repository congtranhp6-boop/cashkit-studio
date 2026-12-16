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
  type AuthedRequest,
  type UserRow,
} from '../auth.ts';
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

  router.get('/me', (req: AuthedRequest, res) => {
    res.json({
      user: req.user || null,
      demoMode: process.env.DEMO_MODE !== 'false',
    });
  });

  router.post('/register', (req: AuthedRequest, res) => {
    const { email, password, name, handle, refCode } = req.body as {
      email?: string;
      password?: string;
      name?: string;
      handle?: string;
      refCode?: string;
    };

    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Email không hợp lệ.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
      return;
    }
    if (!cleanName || cleanName.length < 2) {
      res.status(400).json({ error: 'Vui lòng nhập họ tên hoặc tên shop.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (exists) {
      res.status(409).json({ error: 'Email này đã được đăng ký.' });
      return;
    }

    let baseHandle = slugifyHandle(handle || cleanName || cleanEmail.split('@')[0]);
    let finalHandle = baseHandle;
    let suffix = 1;
    while (
      db.prepare('SELECT id FROM users WHERE handle = ?').get(finalHandle) ||
      db.prepare('SELECT user_id FROM store_profiles WHERE handle = ?').get(finalHandle)
    ) {
      finalHandle = `${baseHandle}${suffix++}`;
    }

    let referredByUserId: number | null = null;
    if (refCode && refCode.trim()) {
      const refRow = db
        .prepare('SELECT id FROM users WHERE UPPER(ref_code) = ?')
        .get(refCode.trim().toUpperCase()) as { id: number } | undefined;
      if (refRow) {
        referredByUserId = refRow.id;
      }
    }

    let userRefCode = generateCode('CK', 6);
    while (db.prepare('SELECT id FROM users WHERE ref_code = ?').get(userRefCode)) {
      userRefCode = generateCode('CK', 6);
    }

    const now = Date.now();
    const pwHash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO users (email, password_hash, name, handle, role, plan, ref_code, referred_by_user_id, created_at)
         VALUES (?, ?, ?, ?, 'user', 'free', ?, ?, ?)`
      )
      .run(cleanEmail, pwHash, cleanName, finalHandle, userRefCode, referredByUserId, now);

    const userId = Number(result.lastInsertRowid);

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

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
    const token = signToken(db, userId);
    setSessionCookie(res, token);

    res.status(201).json({ user: toSafeUser(created), token });
  });

  router.post('/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Vui lòng nhập email và mật khẩu.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(cleanEmail) as unknown as UserRow | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Email hoặc mật khẩu không chính xác.' });
      return;
    }

    const token = signToken(db, row.id);
    setSessionCookie(res, token);
    res.json({ user: toSafeUser(row), token });
  });

  router.post('/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.put('/profile', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const { name, bank_bin, bank_account_no, bank_account_name, currentPassword, newPassword } =
      req.body as {
        name?: string;
        bank_bin?: string;
        bank_account_no?: string;
        bank_account_name?: string;
        currentPassword?: string;
        newPassword?: string;
      };

    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as unknown as UserRow;

    if (newPassword) {
      if (!currentPassword || !verifyPassword(currentPassword, row.password_hash)) {
        res.status(400).json({ error: 'Mật khẩu hiện tại không đúng.' });
        return;
      }
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Mật khẩu mới phải tối thiểu 6 ký tự.' });
        return;
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        hashPassword(newPassword),
        uid
      );
    }

    db.prepare(
      `UPDATE users
       SET name = ?, bank_bin = ?, bank_account_no = ?, bank_account_name = ?
       WHERE id = ?`
    ).run(
      (name ?? row.name).trim() || row.name,
      (bank_bin ?? row.bank_bin).trim(),
      (bank_account_no ?? row.bank_account_no).trim(),
      (bank_account_name ?? row.bank_account_name).trim().toUpperCase(),
      uid
    );

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as unknown as UserRow;
    res.json({ user: toSafeUser(updated) });
  });

  return router;
}
