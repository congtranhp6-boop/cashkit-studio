import crypto from 'node:crypto';
import { Router, type NextFunction, type Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  getJwtSecret,
  requireAuth,
  toSafeUser,
  type AuthedRequest,
  type SafeUser,
  type UserRow,
} from '../auth.ts';
import { asString, createRateLimiter, getClientIp } from '../security.ts';
import {
  buildBanhangShopeeExtensionZip,
  buildShopeeSellerAppMacro,
  CATEGORY_LABELS,
  decryptSecret,
  encryptSecret,
  evaluateShopeeOrderRisk,
  hashPhoneForShield,
  normalizeShopeeUsername,
  normalizeViSlug,
  parseShopeePhone,
  parseShopeeTextDump,
  publishShieldAlert,
  sendTelegramShieldAlert,
  sha256Hex,
  subscribeShieldAlerts,
  TELEGRAM_CHAT_RE,
  TELEGRAM_TOKEN_RE,
  type ShieldCategory,
  type ShieldScanInput,
  type ShieldScanResult,
} from '../shieldEngine.ts';

const ALLOWED_CATEGORIES: ShieldCategory[] = ['bom_hang', 'trao_hang', 'hoan_hang_rac', 'boom_ao'];

interface ShieldSettingsRow {
  user_id: number;
  shield_token_hash: string;
  shield_token_enc: string;
  shield_token_preview: string;
  shop_name: string;
  shopee_shop_id: string;
  telegram_bot_token_enc: string;
  telegram_chat_id: string;
  alert_threshold: number;
  auto_alert_telegram: number;
  updated_at: number;
}

interface ShieldAlertDbRow {
  id: number;
  user_id: number;
  source: string;
  order_sn: string;
  buyer_username: string;
  recipient_name: string;
  phone_masked: string;
  address_snippet: string;
  cod_amount_vnd: number;
  risk_score: number;
  risk_level: 'low' | 'medium' | 'high';
  reasons_json: string;
  actions_json: string;
  matched_reports: number;
  notified_telegram: number;
  created_at: number;
}

interface ShieldAuthedRequest extends AuthedRequest {
  shieldAuthMode?: 'session' | 'token';
}

function generateShieldToken(): { raw: string; hash: string; preview: string } {
  const raw = `cks_sh_${crypto.randomBytes(24).toString('hex')}`;
  const hash = sha256Hex(raw);
  const preview = `${raw.slice(0, 11)}••••${raw.slice(-4)}`;
  return { raw, hash, preview };
}

function ensureShieldSettings(
  db: DatabaseSync,
  user: SafeUser,
  masterKey: string
): ShieldSettingsRow {
  let row = db
    .prepare('SELECT * FROM shield_settings WHERE user_id = ?')
    .get(user.id) as unknown as ShieldSettingsRow | undefined;

  if (!row) {
    const tok = generateShieldToken();
    const now = Date.now();
    db.prepare(
      `INSERT INTO shield_settings
       (user_id, shield_token_hash, shield_token_enc, shield_token_preview, shop_name, alert_threshold, auto_alert_telegram, updated_at)
       VALUES (?, ?, ?, ?, ?, 50, 1, ?)`
    ).run(user.id, tok.hash, encryptSecret(tok.raw, masterKey), tok.preview, user.name, now);
    row = db
      .prepare('SELECT * FROM shield_settings WHERE user_id = ?')
      .get(user.id) as unknown as ShieldSettingsRow;
  } else if (!row.shield_token_hash || !row.shield_token_enc) {
    const tok = generateShieldToken();
    db.prepare(
      `UPDATE shield_settings
       SET shield_token_hash = ?, shield_token_enc = ?, shield_token_preview = ?, updated_at = ?
       WHERE user_id = ?`
    ).run(tok.hash, encryptSecret(tok.raw, masterKey), tok.preview, Date.now(), user.id);
    row = db
      .prepare('SELECT * FROM shield_settings WHERE user_id = ?')
      .get(user.id) as unknown as ShieldSettingsRow;
  }
  return row;
}

function formatAlertRow(row: ShieldAlertDbRow) {
  let reasons: string[] = [];
  let actions: string[] = [];
  try {
    reasons = JSON.parse(row.reasons_json) as string[];
  } catch {
    reasons = [];
  }
  try {
    actions = JSON.parse(row.actions_json) as string[];
  } catch {
    actions = [];
  }
  return {
    id: row.id,
    source: row.source,
    order_sn: row.order_sn,
    buyer_username: row.buyer_username,
    recipient_name: row.recipient_name,
    phone_masked: row.phone_masked,
    address_snippet: row.address_snippet,
    cod_amount_vnd: row.cod_amount_vnd,
    risk_score: row.risk_score,
    risk_level: row.risk_level,
    reasons,
    actions,
    matched_reports: row.matched_reports,
    notified_telegram: Boolean(row.notified_telegram),
    created_at: row.created_at,
  };
}

function getApiOrigin(req: AuthedRequest): string {
  const configured = process.env.PUBLIC_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = req.get('host') || 'cashkit-studio.onrender.com';
  return `${proto}://${host}`;
}

export function createShieldRouter(db: DatabaseSync): Router {
  const router = Router();

  // Scoped CORS ONLY for Chrome/Edge/CocCoc Extension running on https://banhang.shopee.vn
  // NEVER sets Access-Control-Allow-Credentials (uses X-Shield-Token header, never cookies!)
  const extensionCors = (req: ShieldAuthedRequest, res: Response, next: NextFunction) => {
    const origin = String(req.headers.origin || '').trim();
    const allowed =
      origin === 'https://banhang.shopee.vn' ||
      origin.startsWith('chrome-extension://') ||
      origin.startsWith('moz-extension://');
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Shield-Token');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };

  // Dual authentication: normal logged-in session OR scoped X-Shield-Token
  const requireShieldUser = (req: ShieldAuthedRequest, res: Response, next: NextFunction) => {
    if (req.user) {
      req.shieldAuthMode = 'session';
      next();
      return;
    }
    const rawToken = asString(req.headers['x-shield-token'], 120);
    if (!rawToken || !rawToken.startsWith('cks_sh_')) {
      res.status(401).json({ error: 'Vui lòng đăng nhập hoặc cung cấp X-Shield-Token hợp lệ.' });
      return;
    }
    const tokHash = sha256Hex(rawToken);
    const settings = db
      .prepare('SELECT user_id FROM shield_settings WHERE shield_token_hash = ?')
      .get(tokHash) as { user_id: number } | undefined;
    if (!settings) {
      res.status(401).json({ error: 'X-Shield-Token không hợp lệ hoặc đã bị thu hồi.' });
      return;
    }
    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(settings.user_id) as unknown as UserRow | undefined;
    if (!userRow) {
      res.status(401).json({ error: 'Tài khoản không tồn tại.' });
      return;
    }
    req.user = toSafeUser(userRow);
    req.shieldAuthMode = 'token';
    next();
  };

  const scanLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 40,
    keyPrefix: 'shield_scan',
    keyFn: (req) => {
      const uid = (req as AuthedRequest).user?.id;
      return uid ? `u:${uid}` : `ip:${getClientIp(req)}`;
    },
    message: 'Bạn quét đơn hàng quá nhanh. Vui lòng đợi vài phút.',
  });

  const batchLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 45,
    keyPrefix: 'shield_batch',
    keyFn: (req) => {
      const uid = (req as AuthedRequest).user?.id;
      return uid ? `u:${uid}` : `ip:${getClientIp(req)}`;
    },
    message: 'Extension gửi quá nhiều yêu cầu quét trong 1 phút.',
  });

  const blacklistLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 20,
    keyPrefix: 'shield_bl',
    keyFn: (req) => {
      const uid = (req as AuthedRequest).user?.id;
      return uid ? `u:${uid}` : `ip:${getClientIp(req)}`;
    },
    message: 'Bạn thêm danh sách đen quá nhanh, vui lòng thử lại sau ít phút.',
  });

  const telegramTestLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 3,
    keyPrefix: 'shield_tg_test',
    keyFn: (req) => `u:${(req as AuthedRequest).user?.id || getClientIp(req)}`,
    message: 'Bạn đã gửi tin nhắn thử Telegram quá 3 lần trong 5 phút.',
  });

  const webhookLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    keyPrefix: 'shield_shopee_wh',
    message: 'Quá nhiều yêu cầu webhook Shopee.',
  });

  async function persistAlertAndNotify(
    user: SafeUser,
    settings: ShieldSettingsRow,
    masterKey: string,
    source: string,
    sourceLabel: string,
    result: ShieldScanResult,
    dedupHours = 0
  ): Promise<{ alertId: number; notifiedTelegram: boolean }> {
    const now = Date.now();
    if (dedupHours > 0 && result.orderSn) {
      const existing = db
        .prepare(
          `SELECT id, notified_telegram FROM shield_scan_alerts
           WHERE user_id = ? AND order_sn = ? AND created_at > ?
           ORDER BY id DESC LIMIT 1`
        )
        .get(user.id, result.orderSn, now - dedupHours * 3600 * 1000) as
        | { id: number; notified_telegram: number }
        | undefined;
      if (existing) {
        return { alertId: existing.id, notifiedTelegram: Boolean(existing.notified_telegram) };
      }
    }

    let notifiedTelegram = false;
    if (
      settings.auto_alert_telegram === 1 &&
      result.riskScore >= settings.alert_threshold &&
      settings.telegram_bot_token_enc &&
      settings.telegram_chat_id
    ) {
      const botToken = decryptSecret(settings.telegram_bot_token_enc, masterKey);
      if (botToken) {
        const tg = await sendTelegramShieldAlert(botToken, settings.telegram_chat_id, {
          shopName: settings.shop_name || user.name,
          sourceLabel,
          result,
        });
        notifiedTelegram = tg.sent;
      }
    }

    const ins = db
      .prepare(
        `INSERT INTO shield_scan_alerts
         (user_id, source, order_sn, buyer_username, recipient_name, phone_masked, address_snippet, cod_amount_vnd, risk_score, risk_level, reasons_json, actions_json, matched_reports, notified_telegram, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        source,
        result.orderSn,
        result.buyerUsername,
        result.recipientName,
        result.phoneMasked,
        result.addressSnippet,
        result.codAmountVnd,
        result.riskScore,
        result.riskLevel,
        JSON.stringify(result.reasons),
        JSON.stringify(result.actions),
        result.matchedReports,
        notifiedTelegram ? 1 : 0,
        now
      );

    const alertId = Number(ins.lastInsertRowid);
    const savedRow = db
      .prepare('SELECT * FROM shield_scan_alerts WHERE id = ?')
      .get(alertId) as unknown as ShieldAlertDbRow | undefined;
    if (savedRow) {
      publishShieldAlert(user.id, formatAlertRow(savedRow));
    }

    return { alertId, notifiedTelegram };
  }

  // CORS Preflight handlers for browser Extension
  router.options('/shield/scan', extensionCors);
  router.options('/shield/scan-batch', extensionCors);
  router.options('/shield/ingest/mobile', extensionCors);
  router.options('/shield/blacklist', extensionCors);

  // ---- Dashboard & Settings ----
  router.get('/shield/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const masterKey = getJwtSecret(db);
    const settings = ensureShieldSettings(db, user, masterKey);
    const since24h = Date.now() - 24 * 60 * 60 * 1000;

    const ownBlacklistRows = db
      .prepare('SELECT * FROM shield_blacklist WHERE reporter_user_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(user.id) as Array<{
      id: number;
      buyer_username: string;
      recipient_name: string;
      phone_enc: string;
      phone_masked: string;
      phone_tail2: string;
      province_slug: string;
      address_note: string;
      category: ShieldCategory;
      severity: string;
      order_sn: string;
      evidence_note: string;
      share_community: number;
      created_at: number;
    }>;

    const blacklist = ownBlacklistRows.map((r) => ({
      id: r.id,
      buyer_username: r.buyer_username,
      recipient_name: r.recipient_name,
      phone: decryptSecret(r.phone_enc, masterKey) || r.phone_masked,
      phone_masked: r.phone_masked,
      address_note: r.address_note,
      category: r.category,
      category_label: CATEGORY_LABELS[r.category] || CATEGORY_LABELS.bom_hang,
      order_sn: r.order_sn,
      evidence_note: r.evidence_note,
      share_community: Boolean(r.share_community),
      created_at: r.created_at,
    }));

    const alertRows = db
      .prepare('SELECT * FROM shield_scan_alerts WHERE user_id = ? ORDER BY id DESC LIMIT 40')
      .all(user.id) as unknown as ShieldAlertDbRow[];

    const usedScansToday = (
      db
        .prepare('SELECT COUNT(*) as c FROM shield_scan_alerts WHERE user_id = ? AND created_at > ?')
        .get(user.id, since24h) as { c: number }
    ).c;

    const highRiskAlertsCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM shield_scan_alerts WHERE user_id = ? AND risk_level = 'high'`
        )
        .get(user.id) as { c: number }
    ).c;

    const communityTrustedCount = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT target_fingerprint) as c FROM shield_blacklist WHERE share_community = 1 AND trusted_vote = 1`
        )
        .get() as { c: number }
    ).c;

    const ownBlacklistCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM shield_blacklist WHERE reporter_user_id = ?')
        .get(user.id) as { c: number }
    ).c;

    const rawTgToken = decryptSecret(settings.telegram_bot_token_enc, masterKey);
    const maskedTg = rawTgToken ? `••••••••${rawTgToken.slice(-4)}` : '';
    const apiOrigin = getApiOrigin(req);

    res.json({
      settings: {
        shop_name: settings.shop_name,
        shopee_shop_id: settings.shopee_shop_id,
        shield_token_preview: settings.shield_token_preview,
        telegram_bot_token_set: Boolean(rawTgToken),
        telegram_bot_token: maskedTg,
        telegram_chat_id: settings.telegram_chat_id,
        alert_threshold: settings.alert_threshold,
        auto_alert_telegram: Boolean(settings.auto_alert_telegram),
        webhook_url: `${apiOrigin}/api/shield/webhooks/shopee/${settings.shield_token_hash.slice(0, 16)}`,
        mobile_ingest_url: `${apiOrigin}/api/shield/ingest/mobile`,
      },
      blacklist,
      alerts: alertRows.map(formatAlertRow),
      latestAlertId: alertRows[0]?.id || 0,
      stats: {
        ownBlacklistCount,
        communityTrustedCount,
        highRiskAlertsCount,
        usedScansToday,
        dailyScanLimit: null,
        blacklistLimit: null,
        isFreeFeature: true,
      },
    });
  });

  router.put('/shield/settings', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const masterKey = getJwtSecret(db);
    const current = ensureShieldSettings(db, user, masterKey);
    const body = req.body as Record<string, unknown>;

    const shopName =
      body.shop_name !== undefined ? asString(body.shop_name, 100) || current.shop_name : current.shop_name;
    const shopeeShopId =
      body.shopee_shop_id !== undefined
        ? asString(body.shopee_shop_id, 40).replace(/[^a-zA-Z0-9_-]/g, '')
        : current.shopee_shop_id;
    const alertThreshold =
      body.alert_threshold !== undefined
        ? Math.max(20, Math.min(95, Math.round(Number(body.alert_threshold) || 50)))
        : current.alert_threshold;
    const autoAlertTelegram =
      body.auto_alert_telegram !== undefined
        ? body.auto_alert_telegram
          ? 1
          : 0
        : current.auto_alert_telegram;

    let nextTgTokenEnc = current.telegram_bot_token_enc;
    if (body.telegram_bot_token !== undefined) {
      const rawTg = asString(body.telegram_bot_token, 120);
      if (!rawTg) {
        nextTgTokenEnc = '';
      } else if (!rawTg.startsWith('••••')) {
        if (!TELEGRAM_TOKEN_RE.test(rawTg)) {
          res.status(400).json({
            error: 'Telegram Bot Token không hợp lệ (định dạng chuẩn từ @BotFather: 123456789:ABC...).',
          });
          return;
        }
        nextTgTokenEnc = encryptSecret(rawTg, masterKey);
      }
    }

    let nextTgChatId = current.telegram_chat_id;
    if (body.telegram_chat_id !== undefined) {
      const rawChat = asString(body.telegram_chat_id, 32);
      if (!rawChat) {
        nextTgChatId = '';
      } else {
        if (!TELEGRAM_CHAT_RE.test(rawChat)) {
          res.status(400).json({
            error: 'Telegram Chat ID không hợp lệ (chỉ gồm chữ số, ví dụ 123456789 hoặc -100...).',
          });
          return;
        }
        nextTgChatId = rawChat;
      }
    }

    db.prepare(
      `UPDATE shield_settings
       SET shop_name = ?, shopee_shop_id = ?, telegram_bot_token_enc = ?, telegram_chat_id = ?,
           alert_threshold = ?, auto_alert_telegram = ?, updated_at = ?
       WHERE user_id = ?`
    ).run(
      shopName,
      shopeeShopId,
      nextTgTokenEnc,
      nextTgChatId,
      alertThreshold,
      autoAlertTelegram,
      Date.now(),
      user.id
    );

    res.json({ ok: true });
  });

  router.post('/shield/token/rotate', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const masterKey = getJwtSecret(db);
    ensureShieldSettings(db, user, masterKey);
    const tok = generateShieldToken();
    db.prepare(
      `UPDATE shield_settings
       SET shield_token_hash = ?, shield_token_enc = ?, shield_token_preview = ?, updated_at = ?
       WHERE user_id = ?`
    ).run(tok.hash, encryptSecret(tok.raw, masterKey), tok.preview, Date.now(), user.id);

    res.json({ shieldToken: tok.raw, preview: tok.preview });
  });

  router.post('/shield/telegram/test', requireAuth, telegramTestLimiter, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const masterKey = getJwtSecret(db);
    const settings = ensureShieldSettings(db, user, masterKey);
    const botToken = decryptSecret(settings.telegram_bot_token_enc, masterKey);
    if (!botToken || !settings.telegram_chat_id) {
      res.status(400).json({
        error: 'Vui lòng nhập và lưu Telegram Bot Token + Chat ID trước khi gửi thử.',
      });
      return;
    }

    const sampleResult: ShieldScanResult = {
      orderSn: '261216TEST9999',
      buyerUsername: 'test_bom_cod',
      recipientName: 'Đơn Kiểm Thử Kết Nối',
      phoneMasked: '098***999',
      addressSnippet: 'Kiểm tra kết nối CashKit Shopee Shield',
      codAmountVnd: 1250000,
      riskScore: 90,
      riskLevel: 'high',
      reasons: ['✅ Kết nối Telegram Bot với CashKit Shopee Shield hoạt động thành công!'],
      actions: ['Từ nay mọi đơn rủi ro từ banhang.shopee.vn hoặc App Shopee Seller Center sẽ báo ngay về điện thoại này.'],
      chatTemplate: '',
      matchedReports: 1,
      matches: [],
    };

    const sent = await sendTelegramShieldAlert(botToken, settings.telegram_chat_id, {
      shopName: settings.shop_name || user.name,
      sourceLabel: 'Kiểm tra kết nối Telegram',
      result: sampleResult,
    });
    if (!sent.sent) {
      res.status(400).json({ error: sent.error || 'Không gửi được tin nhắn tới Telegram.' });
      return;
    }
    res.json({ ok: true });
  });

  // Real-time Server-Sent Events (SSE) push stream (<50ms instant order alerts across entire CashKit App)
  router.get('/shield/alerts/stream', requireAuth, (req: AuthedRequest, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, userId: req.user!.id })}\n\n`);

    const unsubscribe = subscribeShieldAlerts(req.user!.id, (alert) => {
      if (!res.writableEnded) {
        res.write(`event: shield_alert\ndata: ${JSON.stringify(alert)}\n\n`);
      }
    });

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': heartbeat\n\n');
      }
    }, 25_000);
    heartbeat.unref();

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      if (!res.writableEnded) res.end();
    });
  });

  // Live Radar polling fallback endpoint for CashKit Web/PWA app
  router.get('/shield/alerts/poll', requireAuth, (req: AuthedRequest, res) => {
    const sinceId = Math.max(0, Math.floor(Number(req.query.sinceId) || 0));
    const rows = db
      .prepare(
        `SELECT * FROM shield_scan_alerts
         WHERE user_id = ? AND id > ?
         ORDER BY id ASC
         LIMIT 20`
      )
      .all(req.user!.id, sinceId) as unknown as ShieldAlertDbRow[];

    const latestId = rows.length > 0 ? rows[rows.length - 1].id : sinceId;
    res.json({
      alerts: rows.map(formatAlertRow),
      latestAlertId: latestId,
    });
  });

  // ---- Blacklist CRUD (Supports Web UI & Chrome Extension 1-Click Report) ----
  router.post(
    '/shield/blacklist',
    extensionCors,
    requireShieldUser,
    blacklistLimiter,
    (req: ShieldAuthedRequest, res) => {
      const user = req.user!;
      const masterKey = getJwtSecret(db);
      const body = req.body as Record<string, unknown>;

      const buyerUsername = normalizeShopeeUsername(body.buyerUsername ?? body.buyer_username);
      const recipientName = asString(body.recipientName ?? body.recipient_name, 80);
      const nameSlug = normalizeViSlug(recipientName, 80);
      const parsedPhone = parseShopeePhone(body.phone);
      const provinceSlug = normalizeViSlug(body.province ?? body.address_note ?? '', 60);
      const addressNote = asString(body.addressNote ?? body.address_note, 220);
      const orderSn = asString(body.orderSn ?? body.order_sn, 32)
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      const evidenceNote = asString(body.evidenceNote ?? body.evidence_note, 400);
      const rawCat = asString(body.category, 32) as ShieldCategory;
      const category: ShieldCategory = ALLOWED_CATEGORIES.includes(rawCat) ? rawCat : 'bom_hang';
      const shareCommunity = body.shareCommunity === false || body.share_community === false ? 0 : 1;

      const hasUsablePhone = Boolean(parsedPhone.full) || (Boolean(parsedPhone.tail2) && nameSlug.length >= 4);
      if (buyerUsername.length < 3 && !hasUsablePhone) {
        res.status(400).json({
          error:
            'Vui lòng nhập ít nhất Username Shopee (≥3 ký tự) hoặc SĐT đầy đủ (hoặc đuôi ******XX kèm họ tên người nhận).',
        });
        return;
      }

      const phoneHash = parsedPhone.full ? hashPhoneForShield(parsedPhone.full, masterKey) : '';
      const phoneEnc = parsedPhone.full ? encryptSecret(parsedPhone.full, masterKey) : '';
      const targetFingerprint = phoneHash
        ? `p:${phoneHash}`
        : buyerUsername.length >= 3
        ? `u:${buyerUsername}`
        : `tn:${parsedPhone.tail2}:${nameSlug}`;

      const existingSame = db
        .prepare(
          'SELECT id FROM shield_blacklist WHERE reporter_user_id = ? AND target_fingerprint = ?'
        )
        .get(user.id, targetFingerprint) as { id: number } | undefined;

      const severity = category === 'trao_hang' || category === 'hoan_hang_rac' ? 'critical' : 'high';
      const trustedVote = user.isPaid || user.email_verified ? 1 : 0;
      const now = Date.now();

      db.prepare(
        `INSERT INTO shield_blacklist
         (reporter_user_id, buyer_username, recipient_name, name_slug, phone_enc, phone_masked, phone_hash, phone_tail2, phone_tail4, province_slug, address_note, target_fingerprint, category, severity, order_sn, evidence_note, share_community, trusted_vote, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(reporter_user_id, target_fingerprint) DO UPDATE SET
           buyer_username = CASE WHEN excluded.buyer_username != '' THEN excluded.buyer_username ELSE shield_blacklist.buyer_username END,
           recipient_name = CASE WHEN excluded.recipient_name != '' THEN excluded.recipient_name ELSE shield_blacklist.recipient_name END,
           name_slug = CASE WHEN excluded.name_slug != '' THEN excluded.name_slug ELSE shield_blacklist.name_slug END,
           phone_enc = CASE WHEN excluded.phone_enc != '' THEN excluded.phone_enc ELSE shield_blacklist.phone_enc END,
           phone_masked = CASE WHEN excluded.phone_masked != '' THEN excluded.phone_masked ELSE shield_blacklist.phone_masked END,
           phone_hash = CASE WHEN excluded.phone_hash != '' THEN excluded.phone_hash ELSE shield_blacklist.phone_hash END,
           phone_tail2 = CASE WHEN excluded.phone_tail2 != '' THEN excluded.phone_tail2 ELSE shield_blacklist.phone_tail2 END,
           phone_tail4 = CASE WHEN excluded.phone_tail4 != '' THEN excluded.phone_tail4 ELSE shield_blacklist.phone_tail4 END,
           province_slug = CASE WHEN excluded.province_slug != '' THEN excluded.province_slug ELSE shield_blacklist.province_slug END,
           address_note = CASE WHEN excluded.address_note != '' THEN excluded.address_note ELSE shield_blacklist.address_note END,
           category = excluded.category,
           severity = excluded.severity,
           order_sn = CASE WHEN excluded.order_sn != '' THEN excluded.order_sn ELSE shield_blacklist.order_sn END,
           evidence_note = CASE WHEN excluded.evidence_note != '' THEN excluded.evidence_note ELSE shield_blacklist.evidence_note END,
           share_community = excluded.share_community,
           trusted_vote = excluded.trusted_vote`
      ).run(
        user.id,
        buyerUsername,
        recipientName,
        nameSlug,
        phoneEnc,
        parsedPhone.masked,
        phoneHash,
        parsedPhone.tail2,
        parsedPhone.tail4,
        provinceSlug,
        addressNote,
        targetFingerprint,
        category,
        severity,
        orderSn,
        evidenceNote,
        shareCommunity,
        trustedVote,
        now
      );

      const saved = db
        .prepare(
          'SELECT id, buyer_username, recipient_name, phone_masked, category, order_sn, evidence_note, share_community, created_at FROM shield_blacklist WHERE reporter_user_id = ? AND target_fingerprint = ?'
        )
        .get(user.id, targetFingerprint);

      res.status(existingSame ? 200 : 201).json({
        entry: saved,
        updated: Boolean(existingSame),
      });
    }
  );

  router.delete('/shield/blacklist/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID hồ sơ không hợp lệ.' });
      return;
    }
    const info = db
      .prepare('DELETE FROM shield_blacklist WHERE id = ? AND reporter_user_id = ?')
      .run(id, req.user!.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy hồ sơ trong danh sách đen của bạn.' });
      return;
    }
    res.json({ ok: true });
  });

  // ---- Single / Multi-Order Raw Dump Scanner ----
  router.post(
    '/shield/scan',
    extensionCors,
    requireShieldUser,
    scanLimiter,
    async (req: ShieldAuthedRequest, res) => {
      const user = req.user!;
      const masterKey = getJwtSecret(db);
      const settings = ensureShieldSettings(db, user, masterKey);
      const since24h = Date.now() - 24 * 60 * 60 * 1000;

      const usedToday = (
        db
          .prepare('SELECT COUNT(*) as c FROM shield_scan_alerts WHERE user_id = ? AND created_at > ?')
          .get(user.id, since24h) as { c: number }
      ).c;

      const body = req.body as Record<string, unknown>;
      const rawText = asString(body.rawText, 12000);
      let inputs: ShieldScanInput[] = [];

      if (rawText) {
        inputs = parseShopeeTextDump(rawText);
      } else {
        inputs = [
          {
            orderSn: asString(body.orderSn ?? body.order_sn, 32),
            buyerUsername: asString(body.buyerUsername ?? body.buyer_username, 60),
            recipientName: asString(body.recipientName ?? body.recipient_name, 80),
            phone: asString(body.phone, 40),
            province: asString(body.province, 80),
            address: asString(body.address, 220),
            codAmountVnd: Number(body.codAmountVnd ?? body.cod_amount_vnd) || 0,
            rawNote: asString(body.rawNote, 400),
          },
        ];
      }

      if (inputs.length === 0) {
        res.status(400).json({ error: 'Không tìm thấy thông tin đơn hàng để quét.' });
        return;
      }

      const source = req.shieldAuthMode === 'token' ? 'extension_popup' : 'manual';
      const results: ShieldScanResult[] = [];
      for (const item of inputs.slice(0, 25)) {
        const evaluated = evaluateShopeeOrderRisk(db, user.id, masterKey, item);
        await persistAlertAndNotify(
          user,
          settings,
          masterKey,
          source,
          rawText ? 'Quét hàng loạt từ banhang.shopee.vn' : 'Tra cứu thủ công',
          evaluated
        );
        results.push(evaluated);
      }

      res.json({
        results,
        usedScansToday: usedToday + results.length,
        dailyScanLimit: null,
      });
    }
  );

  // ---- Chrome Extension Automatic Batch Scanner for banhang.shopee.vn (100% Free) ----
  router.post(
    '/shield/scan-batch',
    extensionCors,
    requireShieldUser,
    batchLimiter,
    async (req: ShieldAuthedRequest, res) => {
      const user = req.user!;
      const body = req.body as { orders?: unknown; source?: unknown };
      const rawOrders = Array.isArray(body.orders) ? body.orders.slice(0, 25) : [];
      if (rawOrders.length === 0) {
        res.status(400).json({ error: 'Danh sách đơn hàng rỗng.' });
        return;
      }

      const masterKey = getJwtSecret(db);
      const settings = ensureShieldSettings(db, user, masterKey);
      const source = asString(body.source, 32) || 'banhang_extension';
      const results: ShieldScanResult[] = [];

      for (const raw of rawOrders) {
        if (!raw || typeof raw !== 'object') continue;
        const o = raw as Record<string, unknown>;
        const evaluated = evaluateShopeeOrderRisk(db, user.id, masterKey, {
          orderSn: asString(o.orderSn ?? o.order_sn, 32),
          buyerUsername: asString(o.buyerUsername ?? o.buyer_username, 60),
          recipientName: asString(o.recipientName ?? o.recipient_name, 80),
          phone: asString(o.phone, 40),
          province: asString(o.province, 80),
          address: asString(o.address, 220),
          codAmountVnd: Number(o.codAmountVnd ?? o.cod_amount_vnd) || 0,
          rawNote: asString(o.rawNote, 400),
        });
        await persistAlertAndNotify(
          user,
          settings,
          masterKey,
          source,
          'Web Extension banhang.shopee.vn',
          evaluated,
          6
        );
        results.push(evaluated);
      }

      res.json({ ok: true, results });
    }
  );

  // ---- Shopee Seller Center Mobile App Auto-Listener (Android MacroDroid / iOS Shortcut — 100% Free) ----
  router.post(
    '/shield/ingest/mobile',
    extensionCors,
    requireShieldUser,
    batchLimiter,
    async (req: ShieldAuthedRequest, res) => {
      const user = req.user!;
      const body = req.body as Record<string, unknown>;
      const title = asString(body.title, 200);
      const text = asString(body.text ?? body.body ?? body.message, 2000);
      const appPkg = asString(body.app ?? body.appPackage, 80);
      const combined = [title, text].filter(Boolean).join('\n');

      if (!combined) {
        res.status(400).json({ error: 'Thiếu nội dung thông báo từ App Shopee Seller Center.' });
        return;
      }

      const masterKey = getJwtSecret(db);
      const settings = ensureShieldSettings(db, user, masterKey);
      const parsed = parseShopeeTextDump(combined);
      const inputs = parsed.length > 0 ? parsed : [{ rawNote: combined, address: combined.slice(0, 180) }];

      const results: ShieldScanResult[] = [];
      for (const item of inputs.slice(0, 5)) {
        const evaluated = evaluateShopeeOrderRisk(db, user.id, masterKey, item);
        await persistAlertAndNotify(
          user,
          settings,
          masterKey,
          'mobile_app',
          `App Shopee Seller Center${appPkg ? ` (${appPkg})` : ''}`,
          evaluated,
          2
        );
        results.push(evaluated);
      }

      const worst = results.reduce((a, b) => (b.riskScore > a.riskScore ? b : a), results[0]);
      const prefix =
        worst.riskLevel === 'high'
          ? '🔴 CẢNH BÁO BOM/TRÁO'
          : worst.riskLevel === 'medium'
          ? '🟡 CẦN XÁC NHẬN COD'
          : '🟢 ĐƠN AN TOÀN';
      const summaryBanner = `${prefix} (${worst.riskScore}/100)${worst.orderSn ? ` · ${worst.orderSn}` : ''}: ${worst.reasons[0] || ''}`;

      res.json({
        ok: true,
        summaryBanner,
        highestRiskLevel: worst.riskLevel,
        highestRiskScore: worst.riskScore,
        results,
      });
    }
  );

  // ---- Official Shopee Open Platform v2 Push Webhook Receiver ----
  router.post('/shield/webhooks/shopee/:tokenPrefix', webhookLimiter, async (req, res) => {
    const rawHeaderToken =
      asString(req.headers['x-shield-token'], 120) || asString(req.query.token, 120);
    if (!rawHeaderToken || !rawHeaderToken.startsWith('cks_sh_')) {
      res.status(401).json({ error: 'Unauthorized Shopee shield webhook token.' });
      return;
    }
    const tokHash = sha256Hex(rawHeaderToken);
    const prefix = asString(req.params.tokenPrefix, 32);
    if (!prefix || !tokHash.startsWith(prefix)) {
      res.status(401).json({ error: 'Webhook path token mismatch.' });
      return;
    }

    const settings = db
      .prepare('SELECT * FROM shield_settings WHERE shield_token_hash = ?')
      .get(tokHash) as unknown as ShieldSettingsRow | undefined;
    if (!settings) {
      res.status(401).json({ error: 'Unknown shield webhook token.' });
      return;
    }
    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(settings.user_id) as unknown as UserRow | undefined;
    if (!userRow) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    const user = toSafeUser(userRow);
    const body = req.body as Record<string, unknown>;
    const data = (body.data && typeof body.data === 'object' ? body.data : body) as Record<
      string,
      unknown
    >;

    const orderSn = asString(data.ordersn ?? data.order_sn, 32);
    const status = asString(data.status ?? body.code, 40);
    const buyerUsername = asString(data.buyer_username, 60);
    const masterKey = getJwtSecret(db);

    const evaluated = evaluateShopeeOrderRisk(db, user.id, masterKey, {
      orderSn,
      buyerUsername,
      recipientName: asString(data.recipient_name, 80),
      phone: asString(data.phone, 40),
      codAmountVnd: Number(data.cod_amount ?? data.total_amount) || 0,
      rawNote: `Shopee Open API Push (${status || 'order_update'})`,
    });

    await persistAlertAndNotify(
      user,
      settings,
      masterKey,
      'shopee_open_api',
      'Shopee Open Platform Webhook',
      evaluated,
      2
    );

    res.json({ ok: true, orderSn, riskScore: evaluated.riskScore, riskLevel: evaluated.riskLevel });
  });

  // ---- Downloadable Pre-Configured Chrome Extension (.ZIP) for banhang.shopee.vn (100% Free) ----
  router.get('/shield/integrations/chrome-extension.zip', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const masterKey = getJwtSecret(db);
    const settings = ensureShieldSettings(db, user, masterKey);
    const rawToken = decryptSecret(settings.shield_token_enc, masterKey);
    const zipBuf = await buildBanhangShopeeExtensionZip(
      getApiOrigin(req),
      rawToken,
      settings.shop_name || user.name
    );

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="CashKit-Shopee-Shield-Extension.zip"'
    );
    res.send(zipBuf);
  });

  // ---- Downloadable Pre-Configured Android MacroDroid Auto-Listener for Shopee Seller Center App (100% Free) ----
  router.get('/shield/integrations/macrodroid.macro', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const masterKey = getJwtSecret(db);
    const settings = ensureShieldSettings(db, user, masterKey);
    const rawToken = decryptSecret(settings.shield_token_enc, masterKey);
    const content = buildShopeeSellerAppMacro(getApiOrigin(req), rawToken);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="CashKit-Shopee-Seller-Android.macro"'
    );
    res.send(content);
  });

  return router;
}

export async function recordAutoOrderShieldCheck(
  db: DatabaseSync,
  user: SafeUser,
  source: string,
  sourceLabel: string,
  input: ShieldScanInput
): Promise<ShieldScanResult> {
  const masterKey = getJwtSecret(db);
  const settings = ensureShieldSettings(db, user, masterKey);
  const result = evaluateShopeeOrderRisk(db, user.id, masterKey, input);
  const now = Date.now();

  let notifiedTelegram = false;
  if (
    settings.auto_alert_telegram === 1 &&
    result.riskScore >= settings.alert_threshold &&
    settings.telegram_bot_token_enc &&
    settings.telegram_chat_id
  ) {
    const botToken = decryptSecret(settings.telegram_bot_token_enc, masterKey);
    if (botToken) {
      const tg = await sendTelegramShieldAlert(botToken, settings.telegram_chat_id, {
        shopName: settings.shop_name || user.name,
        sourceLabel,
        result,
      });
      notifiedTelegram = tg.sent;
    }
  }

  const ins = db
    .prepare(
      `INSERT INTO shield_scan_alerts
       (user_id, source, order_sn, buyer_username, recipient_name, phone_masked, address_snippet, cod_amount_vnd, risk_score, risk_level, reasons_json, actions_json, matched_reports, notified_telegram, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      user.id,
      source,
      result.orderSn,
      result.buyerUsername,
      result.recipientName,
      result.phoneMasked,
      result.addressSnippet,
      result.codAmountVnd,
      result.riskScore,
      result.riskLevel,
      JSON.stringify(result.reasons),
      JSON.stringify(result.actions),
      result.matchedReports,
      notifiedTelegram ? 1 : 0,
      now
    );

  const savedRow = db
    .prepare('SELECT * FROM shield_scan_alerts WHERE id = ?')
    .get(Number(ins.lastInsertRowid)) as unknown as ShieldAlertDbRow | undefined;
  if (savedRow) {
    publishShieldAlert(user.id, formatAlertRow(savedRow));
  }
  return result;
}
