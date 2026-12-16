import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

export function asString(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.replace(CONTROL_CHARS_RE, '').trim().slice(0, maxLen);
}

const DEFAULT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://qr.sepay.vn https://img.vietqr.io",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader('Content-Security-Policy', DEFAULT_CSP);
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  next();
}

export function sanitizeJsonBodyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const method = req.method.toUpperCase();
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  const isMutation = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';

  if (
    isMutation &&
    contentType.includes('application/json') &&
    req.body !== undefined &&
    (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body))
  ) {
    res.status(400).json({ error: 'Payload JSON phải là một đối tượng hợp lệ.' });
    return;
  }

  if (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body)) {
    req.body = {};
  }
  next();
}

export function getClientIp(req: Request): string {
  return String(req.ip || req.socket.remoteAddress || 'unknown').trim() || 'unknown';
}

export function hashClientIp(req: Request, salt: string): string {
  return crypto
    .createHash('sha256')
    .update(`${salt}:${getClientIp(req)}`)
    .digest('hex')
    .slice(0, 32);
}

const MAX_BUCKETS = 10_000;

export function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  keyPrefix: string;
  message?: string;
  keyFn?: (req: Request) => string;
}): RequestHandler {
  const buckets = new Map<string, number[]>();

  const sweep = setInterval(() => {
    const cutoff = Date.now() - opts.windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const kept = timestamps.filter((t) => t > cutoff);
      if (kept.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, kept);
      }
    }
  }, 60_000);
  sweep.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const rawKey = opts.keyFn ? opts.keyFn(req) : getClientIp(req);
    const key = `${opts.keyPrefix}:${rawKey}`;

    const existing = buckets.get(key) || [];
    const hits = existing.filter((t) => t > cutoff);

    res.setHeader('RateLimit-Limit', String(opts.max));

    if (hits.length >= opts.max) {
      const oldest = hits[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000));
      res.setHeader('RateLimit-Remaining', '0');
      res.setHeader('RateLimit-Reset', String(retryAfterSec));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: opts.message || 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.',
      });
      return;
    }

    hits.push(now);
    if (!buckets.has(key) && buckets.size >= MAX_BUCKETS) {
      const firstKey = buckets.keys().next().value;
      if (firstKey !== undefined) buckets.delete(firstKey);
    }
    buckets.set(key, hits);

    const remaining = Math.max(0, opts.max - hits.length);
    const resetSec = Math.max(1, Math.ceil((hits[0] + opts.windowMs - now) / 1000));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSec));
    next();
  };
}

// Per-email consecutive failed-login lockout (5 failures within 15m -> 15m lockout)
const LOGIN_LOCK_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MAX_FAILURES = 5;

interface LoginFailureState {
  timestamps: number[];
  lockedUntil: number;
}

const loginFailures = new Map<string, LoginFailureState>();

const loginSweep = setInterval(() => {
  const now = Date.now();
  const cutoff = now - LOGIN_LOCK_WINDOW_MS;
  for (const [email, state] of loginFailures.entries()) {
    const kept = state.timestamps.filter((t) => t > cutoff);
    if (kept.length === 0 && state.lockedUntil <= now) {
      loginFailures.delete(email);
    } else {
      loginFailures.set(email, { timestamps: kept, lockedUntil: state.lockedUntil });
    }
  }
}, 60_000);
loginSweep.unref();

export function isLoginLocked(email: string): { locked: boolean; retryAfterSec: number } {
  const key = email.trim().toLowerCase();
  const state = loginFailures.get(key);
  if (!state) return { locked: false, retryAfterSec: 0 };
  const now = Date.now();
  if (state.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((state.lockedUntil - now) / 1000)),
    };
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordLoginFailure(email: string): void {
  const key = email.trim().toLowerCase();
  if (!key) return;
  const now = Date.now();
  const cutoff = now - LOGIN_LOCK_WINDOW_MS;
  const current = loginFailures.get(key);
  const timestamps = (current?.timestamps || []).filter((t) => t > cutoff);
  timestamps.push(now);

  let lockedUntil = current?.lockedUntil || 0;
  if (timestamps.length >= LOGIN_LOCK_MAX_FAILURES) {
    lockedUntil = now + LOGIN_LOCK_WINDOW_MS;
  }

  if (!loginFailures.has(key) && loginFailures.size >= MAX_BUCKETS) {
    const firstKey = loginFailures.keys().next().value;
    if (firstKey !== undefined) loginFailures.delete(firstKey);
  }
  loginFailures.set(key, { timestamps, lockedUntil });
}

export function clearLoginFailures(email: string): void {
  const key = email.trim().toLowerCase();
  loginFailures.delete(key);
}

// Per-IP successful account creation quota (max 4 accounts per 60 minutes)
const ACCOUNT_QUOTA_WINDOW_MS = 60 * 60 * 1000;
const ACCOUNT_QUOTA_MAX = 4;
const accountCreationsByIp = new Map<string, number[]>();

const accountSweep = setInterval(() => {
  const cutoff = Date.now() - ACCOUNT_QUOTA_WINDOW_MS;
  for (const [ip, timestamps] of accountCreationsByIp.entries()) {
    const kept = timestamps.filter((t) => t > cutoff);
    if (kept.length === 0) {
      accountCreationsByIp.delete(ip);
    } else {
      accountCreationsByIp.set(ip, kept);
    }
  }
}, 60_000);
accountSweep.unref();

export function canCreateAccountForIp(ip: string): boolean {
  const cutoff = Date.now() - ACCOUNT_QUOTA_WINDOW_MS;
  const kept = (accountCreationsByIp.get(ip) || []).filter((t) => t > cutoff);
  if (kept.length === 0) {
    accountCreationsByIp.delete(ip);
  } else {
    accountCreationsByIp.set(ip, kept);
  }
  return kept.length < ACCOUNT_QUOTA_MAX;
}

export function recordAccountCreatedForIp(ip: string): void {
  const now = Date.now();
  const cutoff = now - ACCOUNT_QUOTA_WINDOW_MS;
  const kept = (accountCreationsByIp.get(ip) || []).filter((t) => t > cutoff);
  kept.push(now);
  if (!accountCreationsByIp.has(ip) && accountCreationsByIp.size >= MAX_BUCKETS) {
    const firstKey = accountCreationsByIp.keys().next().value;
    if (firstKey !== undefined) accountCreationsByIp.delete(firstKey);
  }
  accountCreationsByIp.set(ip, kept);
}

export const RESERVED_HANDLES = new Set<string>([
  'admin',
  'administrator',
  'quantri',
  'quantrivien',
  'root',
  'system',
  'sysadmin',
  'owner',
  'founder',
  'ceo',
  'api',
  'www',
  'app',
  'auth',
  'login',
  'register',
  'signup',
  'signin',
  'logout',
  'pay',
  'store',
  'shop',
  'u',
  'r',
  'billing',
  'checkout',
  'invoice',
  'invoices',
  'studio',
  'copy',
  'affiliate',
  'dashboard',
  'settings',
  'profile',
  'account',
  'user',
  'users',
  'webhook',
  'webhooks',
  'sepay',
  'casso',
  'vietqr',
  'vietinbank',
  'mbbank',
  'cashkit',
  'cashkitstudio',
  'ktol',
  'support',
  'help',
  'official',
  'verified',
  'staff',
  'team',
  'mod',
  'moderator',
  'security',
  'abuse',
  'mail',
  'email',
  'status',
  'health',
  'static',
  'assets',
  'public',
  'internal',
  'null',
  'undefined',
  'test',
]);

export function isReservedHandle(raw: string): boolean {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

  if (!clean) return true;
  if (RESERVED_HANDLES.has(clean)) return true;
  if (clean.startsWith('admin') || clean.startsWith('cashkit')) return true;
  return false;
}

export const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  'mailinator.com',
  'yopmail.com',
  'guerrillamail.com',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'trashmail.com',
  'dispostable.com',
  'maildrop.cc',
  'fakeinbox.com',
  'getnada.com',
  'mohmal.com',
  'throwawaymail.com',
]);

const EMAIL_RE = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,24}$/i;

export function validateEmailAddress(raw: unknown): {
  ok: boolean;
  email: string;
  error?: string;
} {
  if (typeof raw !== 'string') {
    return { ok: false, email: '', error: 'Email không hợp lệ.' };
  }
  const email = asString(raw, 120).toLowerCase();
  if (email.length < 5 || email.length > 120 || email.includes('..') || !EMAIL_RE.test(email)) {
    return { ok: false, email, error: 'Email không hợp lệ.' };
  }
  const domain = email.split('@')[1] || '';
  const domainParts = domain.split('.');
  const rootDomain = domainParts.length >= 2 ? domainParts.slice(-2).join('.') : domain;
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain) || DISPOSABLE_EMAIL_DOMAINS.has(rootDomain)) {
    return {
      ok: false,
      email,
      error: 'Vui lòng sử dụng email thật (không hỗ trợ email rác / tạm thời).',
    };
  }
  return { ok: true, email };
}

export function validatePasswordStrength(raw: unknown): { ok: boolean; error?: string } {
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: 'Mật khẩu phải từ 8–128 ký tự và bao gồm cả chữ cái lẫn chữ số.',
    };
  }
  if (raw.length < 8 || raw.length > 128 || !/[A-Za-z]/.test(raw) || !/[0-9]/.test(raw)) {
    return {
      ok: false,
      error: 'Mật khẩu phải từ 8–128 ký tự và bao gồm cả chữ cái lẫn chữ số.',
    };
  }
  return { ok: true };
}
