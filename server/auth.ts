import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { getSetting, setSetting } from './db.ts';

export interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  name: string;
  handle: string;
  role: 'user' | 'admin';
  plan: 'free' | 'pro' | 'lifetime';
  plan_expires_at: number | null;
  ref_code: string;
  referred_by_user_id: number | null;
  referral_clicks: number;
  bank_bin: string;
  bank_account_no: string;
  bank_account_name: string;
  created_at: number;
}

export interface SafeUser {
  id: number;
  email: string;
  name: string;
  handle: string;
  role: 'user' | 'admin';
  plan: 'free' | 'pro' | 'lifetime';
  effectivePlan: 'free' | 'pro' | 'lifetime';
  isPaid: boolean;
  plan_expires_at: number | null;
  ref_code: string;
  referred_by_user_id: number | null;
  referral_clicks: number;
  bank_bin: string;
  bank_account_no: string;
  bank_account_name: string;
  created_at: number;
}

export interface AuthedRequest extends Request {
  user?: SafeUser;
}

export const SESSION_COOKIE = 'cashkit_session';
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function getJwtSecret(db: DatabaseSync): string {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  const existing = getSetting(db, 'jwt_secret', '');
  if (existing && existing.length >= 32) {
    return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  setSetting(db, 'jwt_secret', generated);
  return generated;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64').toString('utf8');
}

export interface TokenPayload {
  uid: number;
  exp: number;
}

export function signToken(db: DatabaseSync, userId: number): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({ uid: userId, exp: Date.now() + TOKEN_TTL_MS })
  );
  const secret = getJwtSecret(db);
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest();
  return `${header}.${payload}.${base64UrlEncode(sig)}`;
}

export function verifyToken(db: DatabaseSync, token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const secret = getJwtSecret(db);
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest()
  );
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as TokenPayload;
    if (typeof parsed.uid !== 'number' || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function setSessionCookie(res: Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  const maxAgeSec = Math.floor(TOKEN_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isProd && process.env.COOKIE_SECURE === 'true') {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

export function isPaidPlan(user: Pick<UserRow, 'role' | 'plan' | 'plan_expires_at'>): boolean {
  if (user.role === 'admin') return true;
  if (user.plan === 'lifetime') return true;
  if (user.plan === 'pro' && user.plan_expires_at && user.plan_expires_at > Date.now()) {
    return true;
  }
  return false;
}

export function toSafeUser(row: UserRow): SafeUser {
  const paid = isPaidPlan(row);
  let effectivePlan: 'free' | 'pro' | 'lifetime' = 'free';
  if (row.plan === 'lifetime' || row.role === 'admin') {
    effectivePlan = 'lifetime';
  } else if (row.plan === 'pro' && row.plan_expires_at && row.plan_expires_at > Date.now()) {
    effectivePlan = 'pro';
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    handle: row.handle,
    role: row.role,
    plan: row.plan,
    effectivePlan,
    isPaid: paid,
    plan_expires_at: row.plan_expires_at,
    ref_code: row.ref_code,
    referred_by_user_id: row.referred_by_user_id,
    referral_clicks: row.referral_clicks,
    bank_bin: row.bank_bin,
    bank_account_no: row.bank_account_no,
    bank_account_name: row.bank_account_name,
    created_at: row.created_at,
  };
}

export function attachUser(db: DatabaseSync) {
  return (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    let token: string | undefined;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      token = cookies[SESSION_COOKIE];
    }
    if (token) {
      const verified = verifyToken(db, token);
      if (verified) {
        const row = db
          .prepare('SELECT * FROM users WHERE id = ?')
          .get(verified.uid) as unknown as UserRow | undefined;
        if (row) {
          req.user = toSafeUser(row);
        }
      }
    }
    next();
  };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.' });
    return;
  }
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Chỉ quản trị viên mới có quyền truy cập.' });
    return;
  }
  next();
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
