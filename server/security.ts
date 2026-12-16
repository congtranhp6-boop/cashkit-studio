import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === 'true';
}

export function asString(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.replace(CONTROL_CHARS_RE, '').trim().slice(0, maxLen);
}

const DEFAULT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://qr.sepay.vn https://img.vietqr.io",
  "media-src 'self' blob:",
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

function normalizeIpString(raw: string): string {
  const clean = raw.split(',')[0].trim();
  if (clean.startsWith('::ffff:')) {
    return clean.slice(7);
  }
  return clean || 'unknown';
}

export function getClientIp(req: Request): string {
  const behindCloudflareRender =
    process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  if (behindCloudflareRender) {
    const cfIp = req.headers['cf-connecting-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
      return normalizeIpString(cfIp);
    }
    const trueClientIp = req.headers['true-client-ip'];
    if (typeof trueClientIp === 'string' && trueClientIp.trim()) {
      return normalizeIpString(trueClientIp);
    }
  }
  return normalizeIpString(String(req.ip || req.socket.remoteAddress || 'unknown'));
}

export function getClientSubnet(req: Request): string {
  const ip = getClientIp(req);
  const ipv4Parts = ip.split('.');
  if (ipv4Parts.length === 4 && ipv4Parts.every((p) => /^\d{1,3}$/.test(p))) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.${ipv4Parts[2]}.0/24`;
  }
  if (ip.includes(':')) {
    const segs = ip.split(':').filter(Boolean);
    return `${segs.slice(0, 3).join(':')}::/48`;
  }
  return ip;
}

export function hashClientIp(req: Request, salt: string): string {
  return crypto
    .createHash('sha256')
    .update(`${salt}:ip:${getClientIp(req)}`)
    .digest('hex')
    .slice(0, 32);
}

export function hashClientSubnet(req: Request, salt: string): string {
  return crypto
    .createHash('sha256')
    .update(`${salt}:subnet:${getClientSubnet(req)}`)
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

// Per-email consecutive failed-login lockout (5 failures within 15m -> 15m lockout for that email ONLY)
// Plus failed-only IP credential-stuffing spray protection (20 failed attempts within 10m -> 10m IP block)
const LOGIN_LOCK_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MAX_FAILURES = 5;
const IP_SPRAY_WINDOW_MS = 10 * 60 * 1000;
const IP_SPRAY_MAX_FAILURES = 20;

interface FailureState {
  timestamps: number[];
  lockedUntil: number;
}

const loginFailures = new Map<string, FailureState>();
const ipLoginFailures = new Map<string, FailureState>();

const loginSweep = setInterval(() => {
  const now = Date.now();
  const emailCutoff = now - LOGIN_LOCK_WINDOW_MS;
  for (const [email, state] of loginFailures.entries()) {
    const kept = state.timestamps.filter((t) => t > emailCutoff);
    if (kept.length === 0 && state.lockedUntil <= now) {
      loginFailures.delete(email);
    } else {
      loginFailures.set(email, { timestamps: kept, lockedUntil: state.lockedUntil });
    }
  }
  const ipCutoff = now - IP_SPRAY_WINDOW_MS;
  for (const [ip, state] of ipLoginFailures.entries()) {
    const kept = state.timestamps.filter((t) => t > ipCutoff);
    if (kept.length === 0 && state.lockedUntil <= now) {
      ipLoginFailures.delete(ip);
    } else {
      ipLoginFailures.set(ip, { timestamps: kept, lockedUntil: state.lockedUntil });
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

export function isIpLoginSprayBlocked(ip: string): { locked: boolean; retryAfterSec: number } {
  const key = ip.trim();
  const state = ipLoginFailures.get(key);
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

export function recordLoginFailure(email: string, ip?: string): void {
  const now = Date.now();

  const key = email.trim().toLowerCase();
  if (key) {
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

  if (ip && ip.trim()) {
    const ipKey = ip.trim();
    const cutoff = now - IP_SPRAY_WINDOW_MS;
    const current = ipLoginFailures.get(ipKey);
    const timestamps = (current?.timestamps || []).filter((t) => t > cutoff);
    timestamps.push(now);
    let lockedUntil = current?.lockedUntil || 0;
    if (timestamps.length >= IP_SPRAY_MAX_FAILURES) {
      lockedUntil = now + IP_SPRAY_WINDOW_MS;
    }
    if (!ipLoginFailures.has(ipKey) && ipLoginFailures.size >= MAX_BUCKETS) {
      const firstKey = ipLoginFailures.keys().next().value;
      if (firstKey !== undefined) ipLoginFailures.delete(firstKey);
    }
    ipLoginFailures.set(ipKey, { timestamps, lockedUntil });
  }
}

export function clearLoginFailures(email: string): void {
  const key = email.trim().toLowerCase();
  loginFailures.delete(key);
}

// Per-IP successful account creation quota (max 6 accounts per 60 minutes)
const ACCOUNT_QUOTA_WINDOW_MS = 60 * 60 * 1000;
const ACCOUNT_QUOTA_MAX = 6;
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

// Unique view deduplicator per (storeUserId, ipHash) with 30m TTL
const uniqueViewCache = new Map<string, number>();

const viewSweep = setInterval(() => {
  const now = Date.now();
  for (const [k, exp] of uniqueViewCache.entries()) {
    if (exp <= now) uniqueViewCache.delete(k);
  }
}, 60_000);
viewSweep.unref();

export function shouldCountUniqueView(
  storeUserId: number,
  ipHash: string,
  windowMs = 30 * 60 * 1000
): boolean {
  const now = Date.now();
  const key = `${storeUserId}:${ipHash}`;
  const exp = uniqueViewCache.get(key);
  if (exp && exp > now) {
    return false;
  }
  if (!uniqueViewCache.has(key) && uniqueViewCache.size >= MAX_BUCKETS) {
    const firstKey = uniqueViewCache.keys().next().value;
    if (firstKey !== undefined) uniqueViewCache.delete(firstKey);
  }
  uniqueViewCache.set(key, now + windowMs);
  return true;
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

export const RESERVED_SYSTEM_EMAILS = new Set<string>([
  'admin@cashkit.vn',
  'seller@cashkit.vn',
  'root@cashkit.vn',
  'support@cashkit.vn',
  'owner@cashkit.vn',
]);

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
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'invalid',
  'localhost',
  'mailnesia.com',
  'inboxkitten.com',
  'burnermail.io',
  'tempail.com',
  'emailondeck.com',
  'mintemail.com',
  'mytemp.email',
  'nada.email',
  'tmpmail.net',
  'tmpmail.org',
]);

const EMAIL_RE = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,24}$/i;

export function canonicalizeEmail(rawEmail: string): string {
  const lower = rawEmail.trim().toLowerCase();
  const atIdx = lower.lastIndexOf('@');
  if (atIdx <= 0) return lower;
  let local = lower.slice(0, atIdx);
  let domain = lower.slice(atIdx + 1);
  const plusIdx = local.indexOf('+');
  if (plusIdx !== -1) {
    local = local.slice(0, plusIdx);
  }
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    domain = 'gmail.com';
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

export function validateEmailAddress(raw: unknown): {
  ok: boolean;
  email: string;
  canonicalEmail: string;
  error?: string;
} {
  if (typeof raw !== 'string') {
    return { ok: false, email: '', canonicalEmail: '', error: 'Email không hợp lệ.' };
  }
  const email = asString(raw, 120).toLowerCase();
  if (email.length < 5 || email.length > 120 || email.includes('..') || !EMAIL_RE.test(email)) {
    return { ok: false, email, canonicalEmail: '', error: 'Email không hợp lệ.' };
  }
  const canonicalEmail = canonicalizeEmail(email);
  if (RESERVED_SYSTEM_EMAILS.has(email) || RESERVED_SYSTEM_EMAILS.has(canonicalEmail)) {
    return {
      ok: false,
      email,
      canonicalEmail,
      error: 'Email này thuộc danh sách hệ thống bảo lưu, vui lòng dùng email cá nhân của bạn.',
    };
  }
  const domain = email.split('@')[1] || '';
  const domainParts = domain.split('.');
  const rootDomain = domainParts.length >= 2 ? domainParts.slice(-2).join('.') : domain;
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain) || DISPOSABLE_EMAIL_DOMAINS.has(rootDomain)) {
    return {
      ok: false,
      email,
      canonicalEmail,
      error: 'Vui lòng sử dụng email thật (không hỗ trợ email rác / tạm thời).',
    };
  }
  return { ok: true, email, canonicalEmail };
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

const PHONE_RE = /^\+?[0-9][0-9\s.-]{7,15}$/;

export function validateContactInfo(raw: unknown): {
  ok: boolean;
  contact: string;
  error?: string;
} {
  const clean = asString(raw, 120);
  if (!clean) {
    return {
      ok: false,
      contact: '',
      error: 'Vui lòng nhập số điện thoại/Zalo (8–15 số) hoặc email thật hợp lệ.',
    };
  }
  if (clean.includes('@')) {
    const check = validateEmailAddress(clean);
    if (!check.ok) {
      return { ok: false, contact: '', error: check.error };
    }
    return { ok: true, contact: check.email };
  }
  const digits = clean.replace(/\D/g, '');
  if (!PHONE_RE.test(clean) || digits.length < 8 || digits.length > 15) {
    return {
      ok: false,
      contact: '',
      error: 'Vui lòng nhập số điện thoại/Zalo (8–15 số) hoặc email thật hợp lệ.',
    };
  }
  return { ok: true, contact: clean };
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '0.0.0.0' || h === '::1' || h.endsWith('.local')) {
    return true;
  }
  if (h.startsWith('127.') || h.startsWith('10.') || h.startsWith('169.254.') || h.startsWith('192.168.')) {
    return true;
  }
  const m172 = h.match(/^172\.(\d{1,3})\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) {
    return true;
  }
  return false;
}

export function validateSafeExternalUrl(
  raw: unknown,
  opts?: { httpsOnly?: boolean; allowEmpty?: boolean }
): { ok: boolean; url: string; error?: string } {
  const str = asString(raw, 500);
  if (!str) {
    if (opts?.allowEmpty) return { ok: true, url: '' };
    return { ok: false, url: '', error: 'Đường dẫn không hợp lệ.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(str);
  } catch {
    return { ok: false, url: '', error: 'Đường dẫn URL không đúng định dạng.' };
  }
  const httpsOnly = opts?.httpsOnly !== false;
  if (httpsOnly) {
    if (parsed.protocol !== 'https:') {
      return { ok: false, url: '', error: 'Đường dẫn bắt buộc phải sử dụng giao thức https://.' };
    }
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      url: '',
      error: 'Đường dẫn chỉ hỗ trợ giao thức http:// hoặc https://.',
    };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, url: '', error: 'Đường dẫn không được chứa thông tin đăng nhập.' };
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return { ok: false, url: '', error: 'Không cho phép đường dẫn nội bộ / localhost.' };
  }
  return { ok: true, url: parsed.toString() };
}

export function maskEmail(raw: string): string {
  const clean = (raw || '').trim();
  const at = clean.indexOf('@');
  if (at <= 0) return clean ? '***' : '';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function maskPhone(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length < 6) return raw ? '***' : '';
  return `${digits.slice(0, 3)}***${digits.slice(-3)}`;
}

export function inspectImageBuffer(buf: Buffer): {
  valid: boolean;
  mime?: 'image/png' | 'image/jpeg' | 'image/webp';
  width?: number;
  height?: number;
} {
  if (!Buffer.isBuffer(buf) || buf.length < 24) {
    return { valid: false };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a &&
    buf.toString('ascii', 12, 16) === 'IHDR'
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width >= 1 && height >= 1 && width <= 8192 && height <= 8192) {
      return { valid: true, mime: 'image/png', width, height };
    }
    return { valid: false };
  }

  // WebP: RIFF....WEBP
  if (
    buf.length >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buf.toString('ascii', 12, 16);
    let width = 0;
    let height = 0;
    if (chunk === 'VP8 ' && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      width = buf.readUInt16LE(26) & 0x3fff;
      height = buf.readUInt16LE(28) & 0x3fff;
    } else if (chunk === 'VP8L' && buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    } else if (chunk === 'VP8X') {
      width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
      height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
    }
    if (width >= 1 && height >= 1 && width <= 8192 && height <= 8192) {
      return { valid: true, mime: 'image/webp', width, height };
    }
    return { valid: false };
  }

  // JPEG: FF D8
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break;
      while (offset < buf.length && buf[offset] === 0xff) offset++;
      if (offset >= buf.length) break;
      const marker = buf[offset];
      offset++;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) break;
      const isSof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc;
      if (isSof && offset + 7 < buf.length) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        if (width >= 1 && height >= 1 && width <= 8192 && height <= 8192) {
          return { valid: true, mime: 'image/jpeg', width, height };
        }
        return { valid: false };
      }
      offset += segLen;
    }
    return { valid: false };
  }

  return { valid: false };
}
