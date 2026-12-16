import crypto from 'node:crypto';
import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  getJwtSecret,
  isPaidPlan,
  requireAuth,
  toSafeUser,
  type AuthedRequest,
  type SafeUser,
  type UserRow,
} from '../auth.ts';
import { getSettingsMap } from '../db.ts';
import {
  asString,
  createRateLimiter,
  getClientIp,
  hashClientIp,
  isDemoMode,
  isReservedHandle,
  shouldCountUniqueView,
  validateContactInfo,
  validateSafeExternalUrl,
} from '../security.ts';
import { buildVietQrUrl, formatTransferMemoForBank, generateCode, getBankByBin } from '../vietqr.ts';
import { getDigitalProductFile } from '../digitalProducts.ts';
import { settleStoreOrder } from './billingRoutes.ts';
import { recordAutoOrderShieldCheck } from './shieldRoutes.ts';

function resolveDeliveryUrl(orderCode: string, rawUrl: string): string {
  if (rawUrl.trim().toLowerCase().startsWith('internal://')) {
    return `/api/public/store-orders/${encodeURIComponent(orderCode)}/download`;
  }
  return rawUrl;
}

const FREE_PRODUCT_LIMIT = 1;
const FREE_LINK_LIMIT = 3;

interface StoreProfileRow {
  user_id: number;
  handle: string;
  display_name: string;
  headline: string;
  bio: string;
  avatar_emoji: string;
  theme: string;
  cta_text: string;
  social_tiktok: string;
  social_facebook: string;
  social_zalo: string;
  social_website: string;
  bank_bin: string;
  bank_account_no: string;
  bank_account_name: string;
  views_count: number;
  updated_at: number;
}

interface StoreProductRow {
  id: number;
  user_id: number;
  title: string;
  subtitle: string;
  description: string;
  badge: string;
  cover_emoji: string;
  price_vnd: number;
  compare_price_vnd: number;
  delivery_url: string;
  delivery_note: string;
  sales_count: number;
  active: number;
  sort_order: number;
  created_at: number;
}

interface StoreOrderRow {
  id: number;
  order_code: string;
  store_user_id: number;
  product_id: number;
  buyer_name: string;
  buyer_contact: string;
  amount_vnd: number;
  status: 'pending' | 'paid';
  payer_note: string;
  buyer_ip_hash?: string;
  paid_at: number | null;
  created_at: number;
}

interface ShortLinkRow {
  id: number;
  user_id: number;
  code: string;
  title: string;
  target_url: string;
  badge: string;
  price_label: string;
  clicks_count: number;
  unique_clicks_count: number;
  active: number;
  sort_order: number;
  created_at: number;
}

function toPublicStoreOrder(order: StoreOrderRow) {
  return {
    order_code: order.order_code,
    amount_vnd: order.amount_vnd,
    status: order.status,
    paid_at: order.paid_at,
    created_at: order.created_at,
  };
}

function sanitizeSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

function ensureStoreProfile(db: DatabaseSync, user: SafeUser): StoreProfileRow {
  let profile = db
    .prepare('SELECT * FROM store_profiles WHERE user_id = ?')
    .get(user.id) as unknown as StoreProfileRow | undefined;

  if (!profile) {
    const now = Date.now();
    db.prepare(
      `INSERT INTO store_profiles (user_id, handle, display_name, updated_at) VALUES (?, ?, ?, ?)`
    ).run(user.id, user.handle, user.name, now);
    profile = db
      .prepare('SELECT * FROM store_profiles WHERE user_id = ?')
      .get(user.id) as unknown as StoreProfileRow;
  }
  return profile;
}

export function createStoreRouter(db: DatabaseSync): Router {
  const router = Router();

  const leadIpLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 3,
    keyPrefix: 'pub_lead_ip',
    message: 'Bạn đã gửi thông tin quá nhiều lần, vui lòng thử lại sau ít phút.',
  });

  const leadStoreLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 15,
    keyPrefix: 'pub_lead_store',
    keyFn: (req) => String(req.params.handle || '').trim().toLowerCase(),
    message: 'Gian hàng đang nhận nhiều đăng ký cùng lúc, vui lòng thử lại sau ít phút.',
  });

  const storeCheckoutIpLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 5,
    keyPrefix: 'pub_store_co_ip',
    message: 'Bạn tạo đơn hàng quá nhanh, vui lòng thử lại sau ít phút.',
  });

  const storeCheckoutStoreLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 20,
    keyPrefix: 'pub_store_co_store',
    keyFn: (req) => String(req.params.handle || '').trim().toLowerCase(),
    message: 'Gian hàng đang xử lý nhiều đơn hàng, vui lòng thử lại sau ít phút.',
  });

  const storeNotifyIpLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 5,
    keyPrefix: 'pub_store_ntf_ip',
    message: 'Bạn gửi thông báo quá nhiều lần, vui lòng đợi ít phút.',
  });

  const storeNotifyOrderLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 3,
    keyPrefix: 'pub_store_ntf_ord',
    keyFn: (req) => String(req.params.orderCode || '').trim().toUpperCase(),
    message: 'Đơn hàng này đã nhận quá nhiều yêu cầu thông báo, vui lòng đợi ít phút.',
  });

  // ---- Authenticated Seller Store Management ----
  router.get('/store/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const profile = ensureStoreProfile(db, req.user!);

    const products = db
      .prepare('SELECT * FROM store_products WHERE user_id = ? ORDER BY sort_order ASC, created_at DESC')
      .all(uid) as unknown as StoreProductRow[];

    const links = db
      .prepare('SELECT * FROM short_links WHERE user_id = ? ORDER BY sort_order ASC, created_at DESC')
      .all(uid) as unknown as ShortLinkRow[];

    const orders = db
      .prepare(
        `SELECT o.*, p.title as product_title
         FROM store_orders o
         LEFT JOIN store_products p ON p.id = o.product_id
         WHERE o.store_user_id = ?
         ORDER BY o.created_at DESC
         LIMIT 50`
      )
      .all(uid);

    const leads = db
      .prepare('SELECT * FROM store_leads WHERE store_user_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(uid);

    res.json({
      profile,
      products,
      links,
      orders,
      leads,
      limits: {
        products: req.user!.isPaid ? null : FREE_PRODUCT_LIMIT,
        links: req.user!.isPaid ? null : FREE_LINK_LIMIT,
      },
    });
  });

  router.get('/store/profile', requireAuth, (req: AuthedRequest, res) => {
    const profile = ensureStoreProfile(db, req.user!);
    res.json({ profile });
  });

  router.get('/store/products', requireAuth, (req: AuthedRequest, res) => {
    const products = db
      .prepare('SELECT * FROM store_products WHERE user_id = ? ORDER BY sort_order ASC, created_at DESC')
      .all(req.user!.id) as unknown as StoreProductRow[];
    res.json({
      products,
      limit: req.user!.isPaid ? null : FREE_PRODUCT_LIMIT,
    });
  });

  router.get('/store/links', requireAuth, (req: AuthedRequest, res) => {
    const links = db
      .prepare('SELECT * FROM short_links WHERE user_id = ? ORDER BY sort_order ASC, created_at DESC')
      .all(req.user!.id) as unknown as ShortLinkRow[];
    res.json({
      links,
      limit: req.user!.isPaid ? null : FREE_LINK_LIMIT,
    });
  });

  router.get('/store/orders', requireAuth, (req: AuthedRequest, res) => {
    const orders = db
      .prepare(
        `SELECT o.*, p.title as product_title
         FROM store_orders o
         LEFT JOIN store_products p ON p.id = o.product_id
         WHERE o.store_user_id = ?
         ORDER BY o.created_at DESC
         LIMIT 50`
      )
      .all(req.user!.id);
    res.json({ orders });
  });

  router.get('/store/leads', requireAuth, (req: AuthedRequest, res) => {
    const leads = db
      .prepare('SELECT * FROM store_leads WHERE store_user_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(req.user!.id);
    res.json({ leads });
  });

  router.put('/store/profile', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const b = req.body as Record<string, unknown>;
    const current = ensureStoreProfile(db, req.user!);

    let nextHandle = current.handle;
    const rawHandle = asString(b.handle, 32);
    if (rawHandle && rawHandle.toLowerCase() !== current.handle) {
      const clean = sanitizeSlug(rawHandle).replace(/-/g, '').slice(0, 20);
      if (clean.length < 3) {
        res.status(400).json({ error: 'Đường dẫn gian hàng phải ít nhất 3 ký tự (a-z, 0-9).' });
        return;
      }
      if (req.user!.role !== 'admin' && isReservedHandle(clean)) {
        res.status(400).json({
          error: 'Đường dẫn gian hàng này thuộc danh sách hệ thống bảo lưu, vui lòng chọn tên khác.',
        });
        return;
      }
      const conflictProfile = db
        .prepare('SELECT user_id FROM store_profiles WHERE handle = ? AND user_id != ?')
        .get(clean, uid);
      const conflictUser = db
        .prepare('SELECT id FROM users WHERE handle = ? AND id != ?')
        .get(clean, uid);
      if (conflictProfile || conflictUser) {
        res.status(409).json({ error: 'Đường dẫn này đã có người dùng.' });
        return;
      }
      nextHandle = clean;
    }

    const pick = (key: string, fallback: string, maxLen = 300) =>
      b[key] !== undefined ? asString(b[key], maxLen) : fallback;

    const socialTiktok = pick('social_tiktok', current.social_tiktok, 200);
    const socialFacebook = pick('social_facebook', current.social_facebook, 200);
    const socialWebsite = pick('social_website', current.social_website, 200);
    const socialZalo = pick('social_zalo', current.social_zalo, 200);

    for (const [label, val] of [
      ['TikTok', socialTiktok],
      ['Facebook', socialFacebook],
      ['Website', socialWebsite],
    ] as const) {
      if (val) {
        const check = validateSafeExternalUrl(val, { httpsOnly: true });
        if (!check.ok) {
          res.status(400).json({ error: `Liên kết ${label} không hợp lệ (bắt buộc bắt đầu bằng https://).` });
          return;
        }
      }
    }

    if (socialZalo) {
      const isPhone = /^\+?[0-9\s.-]{8,16}$/.test(socialZalo);
      if (!isPhone) {
        const zaloUrl = validateSafeExternalUrl(socialZalo, { httpsOnly: true });
        if (!zaloUrl.ok) {
          res.status(400).json({
            error: 'Zalo liên hệ phải là số điện thoại hoặc đường dẫn https://zalo.me/... hợp lệ.',
          });
          return;
        }
      }
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      if (nextHandle !== current.handle) {
        db.prepare('UPDATE users SET handle = ? WHERE id = ?').run(nextHandle, uid);
      }
      db.prepare(
        `UPDATE store_profiles SET
         handle = ?, display_name = ?, headline = ?, bio = ?, avatar_emoji = ?, theme = ?,
         cta_text = ?, social_tiktok = ?, social_facebook = ?, social_zalo = ?, social_website = ?,
         bank_bin = ?, bank_account_no = ?, bank_account_name = ?, updated_at = ?
         WHERE user_id = ?`
      ).run(
        nextHandle,
        pick('display_name', current.display_name, 100) || current.display_name,
        pick('headline', current.headline, 180),
        pick('bio', current.bio, 600),
        pick('avatar_emoji', current.avatar_emoji, 12) || '🚀',
        pick('theme', current.theme, 32) || 'emerald',
        pick('cta_text', current.cta_text, 200),
        socialTiktok,
        socialFacebook,
        socialZalo,
        socialWebsite,
        pick('bank_bin', current.bank_bin, 16) || '970415',
        pick('bank_account_no', current.bank_account_no, 32),
        pick('bank_account_name', current.bank_account_name, 80).toUpperCase(),
        Date.now(),
        uid
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Đường dẫn này đã có người dùng.' });
        return;
      }
      throw err;
    }

    const updated = db.prepare('SELECT * FROM store_profiles WHERE user_id = ?').get(uid);
    res.json({ profile: updated });
  });

  router.post('/store/products', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    if (!req.user!.isPaid) {
      const count = (
        db.prepare('SELECT COUNT(*) as c FROM store_products WHERE user_id = ?').get(uid) as { c: number }
      ).c;
      if (count >= FREE_PRODUCT_LIMIT) {
        res.status(402).json({
          code: 'PLAN_LIMIT_REACHED',
          error: `Gói Miễn Phí chỉ cho phép bán tối đa ${FREE_PRODUCT_LIMIT} sản phẩm số. Nâng cấp Pro/Lifetime để bán không giới hạn!`,
        });
        return;
      }
    }

    const b = req.body as Record<string, unknown>;
    const title = asString(b.title, 140);
    if (!title) {
      res.status(400).json({ error: 'Vui lòng nhập tên sản phẩm số.' });
      return;
    }

    const rawDeliveryUrl = asString(b.delivery_url, 500);
    let safeDeliveryUrl = '';
    if (rawDeliveryUrl) {
      if (rawDeliveryUrl.toLowerCase().startsWith('internal://')) {
        if (req.user!.role !== 'admin' || !getDigitalProductFile(rawDeliveryUrl)) {
          res.status(400).json({ error: 'Đường dẫn tài nguyên nội bộ không hợp lệ.' });
          return;
        }
        safeDeliveryUrl = rawDeliveryUrl;
      } else {
        const urlCheck = validateSafeExternalUrl(rawDeliveryUrl, { httpsOnly: true });
        if (!urlCheck.ok) {
          res.status(400).json({
            error: 'Đường dẫn file sản phẩm (delivery_url) bắt buộc phải là đường dẫn https:// hợp lệ.',
          });
          return;
        }
        safeDeliveryUrl = urlCheck.url;
      }
    }

    const priceVnd = Math.max(0, Math.round(Number(b.price_vnd) || 0));
    const compareVnd = Math.max(0, Math.round(Number(b.compare_price_vnd) || 0));

    const ins = db
      .prepare(
        `INSERT INTO store_products
         (user_id, title, subtitle, description, badge, cover_emoji, price_vnd, compare_price_vnd, delivery_url, delivery_note, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        uid,
        title,
        asString(b.subtitle, 200),
        asString(b.description, 1000),
        asString(b.badge, 40),
        asString(b.cover_emoji, 12) || '📦',
        priceVnd,
        compareVnd,
        safeDeliveryUrl,
        asString(b.delivery_note, 500),
        Date.now()
      );
    const product = db.prepare('SELECT * FROM store_products WHERE id = ?').get(Number(ins.lastInsertRowid));
    res.status(201).json({ product });
  });

  router.delete('/store/products/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const info = db
      .prepare('DELETE FROM store_products WHERE id = ? AND user_id = ?')
      .run(id, req.user!.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy sản phẩm.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/store/links', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    if (!req.user!.isPaid) {
      const count = (
        db.prepare('SELECT COUNT(*) as c FROM short_links WHERE user_id = ?').get(uid) as { c: number }
      ).c;
      if (count >= FREE_LINK_LIMIT) {
        res.status(402).json({
          code: 'PLAN_LIMIT_REACHED',
          error: `Gói Miễn Phí hỗ trợ tối đa ${FREE_LINK_LIMIT} link Affiliate rút gọn. Nâng cấp Pro/Lifetime để tạo không giới hạn!`,
        });
        return;
      }
    }

    const b = req.body as Record<string, unknown>;
    const title = asString(b.title, 140);
    const urlCheck = validateSafeExternalUrl(b.target_url, { httpsOnly: false, allowEmpty: false });
    if (!title || !urlCheck.ok) {
      res.status(400).json({
        error:
          urlCheck.error ||
          'Vui lòng nhập tiêu đề và đường dẫn hợp lệ (bắt đầu bằng http:// hoặc https://).',
      });
      return;
    }

    let code = sanitizeSlug(asString(b.code, 40) || title);
    if (!code || code.length < 3) {
      code = generateCode('go-', 5).toLowerCase();
    }
    while (db.prepare('SELECT id FROM short_links WHERE code = ?').get(code)) {
      code = `${code.slice(0, 22)}-${Math.floor(10 + Math.random() * 89)}`;
    }

    const ins = db
      .prepare(
        `INSERT INTO short_links (user_id, code, title, target_url, badge, price_label, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        uid,
        code,
        title,
        urlCheck.url,
        asString(b.badge, 40),
        asString(b.price_label, 40),
        Date.now()
      );
    const link = db.prepare('SELECT * FROM short_links WHERE id = ?').get(Number(ins.lastInsertRowid));
    res.status(201).json({ link });
  });

  router.delete('/store/links/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const info = db
      .prepare('DELETE FROM short_links WHERE id = ? AND user_id = ?')
      .run(id, req.user!.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy liên kết.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/store/orders/:id/approve', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const order = db
      .prepare('SELECT * FROM store_orders WHERE id = ? AND store_user_id = ?')
      .get(id, req.user!.id) as unknown as StoreOrderRow | undefined;
    if (!order) {
      res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
      return;
    }
    settleStoreOrder(db, order.id);
    const updated = db.prepare('SELECT * FROM store_orders WHERE id = ?').get(order.id);
    res.json({ ok: true, order: updated });
  });

  // ---- Public Bio-Storefront & Digital Checkout ----
  router.get('/public/store/:handle', (req, res) => {
    const handle = (req.params.handle || '').trim().toLowerCase();
    const profile = db
      .prepare('SELECT * FROM store_profiles WHERE LOWER(handle) = ?')
      .get(handle) as unknown as StoreProfileRow | undefined;

    if (!profile) {
      res.status(404).json({ error: 'Không tìm thấy gian hàng này.' });
      return;
    }

    const ipHash = hashClientIp(req, getJwtSecret(db));
    let viewsCount = profile.views_count;
    if (shouldCountUniqueView(profile.user_id, ipHash)) {
      db.prepare('UPDATE store_profiles SET views_count = views_count + 1 WHERE user_id = ?').run(
        profile.user_id
      );
      viewsCount = profile.views_count + 1;
    }

    const owner = db
      .prepare('SELECT id, role, plan, plan_expires_at, ref_code FROM users WHERE id = ?')
      .get(profile.user_id) as unknown as Pick<UserRow, 'id' | 'role' | 'plan' | 'plan_expires_at' | 'ref_code'>;

    // CRITICAL SECURITY: NEVER expose delivery_url or delivery_note in public product listing!
    const products = db
      .prepare(
        `SELECT id, title, subtitle, description, badge, cover_emoji, price_vnd, compare_price_vnd, sales_count
         FROM store_products
         WHERE user_id = ? AND active = 1
         ORDER BY sort_order ASC, created_at DESC`
      )
      .all(profile.user_id);

    const links = db
      .prepare(
        `SELECT id, code, title, badge, price_label, clicks_count
         FROM short_links
         WHERE user_id = ? AND active = 1
         ORDER BY sort_order ASC, created_at DESC`
      )
      .all(profile.user_id);

    res.json({
      profile: {
        handle: profile.handle,
        display_name: profile.display_name,
        headline: profile.headline,
        bio: profile.bio,
        avatar_emoji: profile.avatar_emoji,
        theme: profile.theme,
        cta_text: profile.cta_text,
        social_tiktok: profile.social_tiktok,
        social_facebook: profile.social_facebook,
        social_zalo: profile.social_zalo,
        social_website: profile.social_website,
        views_count: viewsCount,
      },
      products,
      links,
      ownerRefCode: owner?.ref_code || '',
      showBranding: owner ? !isPaidPlan(owner) : true,
      demoMode: isDemoMode(),
    });
  });

  router.post('/public/store/:handle/lead', leadIpLimiter, leadStoreLimiter, (req, res) => {
    const handle = (req.params.handle || '').trim().toLowerCase();
    const profile = db
      .prepare('SELECT user_id FROM store_profiles WHERE LOWER(handle) = ?')
      .get(handle) as { user_id: number } | undefined;
    if (!profile) {
      res.status(404).json({ error: 'Gian hàng không tồn tại.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (asString(body.website, 100).length > 0) {
      res.status(400).json({ error: 'Yêu cầu không hợp lệ.' });
      return;
    }
    const cleanName = asString(body.name, 120);
    const contactCheck = validateContactInfo(body.contact);
    const cleanNote = asString(body.note, 300);
    if (cleanName.length < 2 || !contactCheck.ok) {
      res.status(400).json({
        error: contactCheck.error || 'Vui lòng nhập họ tên và số Zalo hoặc Email hợp lệ.',
      });
      return;
    }

    const now = Date.now();
    const duplicate = db
      .prepare(
        `SELECT id FROM store_leads
         WHERE store_user_id = ? AND LOWER(contact) = LOWER(?) AND created_at > ?
         LIMIT 1`
      )
      .get(profile.user_id, contactCheck.contact, now - 24 * 60 * 60 * 1000);
    if (duplicate) {
      res.status(409).json({ error: 'Thông tin liên hệ của bạn đã được ghi nhận trước đó.' });
      return;
    }

    db.prepare(
      `INSERT INTO store_leads (store_user_id, name, contact, note, source, created_at)
       VALUES (?, ?, ?, ?, 'bio_store', ?)`
    ).run(profile.user_id, cleanName, contactCheck.contact, cleanNote, now);

    res.status(201).json({ ok: true });
  });

  router.post(
    '/public/store/:handle/checkout',
    storeCheckoutIpLimiter,
    storeCheckoutStoreLimiter,
    (req, res) => {
      const handle = (req.params.handle || '').trim().toLowerCase();
      const profile = db
        .prepare('SELECT * FROM store_profiles WHERE LOWER(handle) = ?')
        .get(handle) as unknown as StoreProfileRow | undefined;
      if (!profile) {
        res.status(404).json({ error: 'Gian hàng không tồn tại.' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const productId = Number(body.productId);
      const cleanBuyerName = asString(body.buyerName, 120);
      const contactCheck = validateContactInfo(body.buyerContact);
      const product = db
        .prepare('SELECT * FROM store_products WHERE id = ? AND user_id = ? AND active = 1')
        .get(productId, profile.user_id) as unknown as StoreProductRow | undefined;

      if (!product) {
        res.status(404).json({ error: 'Sản phẩm không tồn tại.' });
        return;
      }
      if (cleanBuyerName.length < 2 || !contactCheck.ok) {
        res.status(400).json({
          error: contactCheck.error || 'Vui lòng nhập họ tên và Zalo/Email hợp lệ để nhận sản phẩm.',
        });
        return;
      }

      const cleanBuyerContact = contactCheck.contact;
      const now = Date.now();
      const isFree = product.price_vnd <= 0;
      const buyerIpHash = hashClientIp(req, getJwtSecret(db));

      const settings = getSettingsMap(db);
      const bankBin = profile.bank_bin || settings.bank_bin || '970415';
      const bankAccountNo = profile.bank_account_no || settings.bank_account_no || '100889091429';
      const bankAccountName = profile.bank_account_name || settings.bank_account_name || 'TRAN THANH CONG';
      const bank = getBankByBin(bankBin);

      const buildCheckoutResponse = (orderRow: StoreOrderRow, reusedPending = false) => {
        const transferMemo = formatTransferMemoForBank(bankBin, orderRow.order_code);
        const vietQrUrl = buildVietQrUrl({
          bankBin,
          accountNo: bankAccountNo,
          accountName: bankAccountName,
          amount: orderRow.amount_vnd,
          memo: transferMemo,
        });
        return {
          order: toPublicStoreOrder(orderRow),
          reusedPending,
          transferMemo,
          product: {
            id: product.id,
            title: product.title,
            cover_emoji: product.cover_emoji,
            price_vnd: product.price_vnd,
          },
          bank: {
            bin: bank.bin,
            shortName: bank.shortName,
            name: bank.name,
            accountNo: bankAccountNo,
            accountName: bankAccountName,
          },
          vietQrUrl,
          delivery:
            orderRow.status === 'paid'
              ? {
                  url: resolveDeliveryUrl(orderRow.order_code, product.delivery_url),
                  note: product.delivery_note,
                }
              : null,
        };
      };

      // Deduplicate recent order for same product from same contact or same client IP (prevents DB spam)
      const existingOrder = db
        .prepare(
          `SELECT * FROM store_orders
           WHERE store_user_id = ?
             AND product_id = ?
             AND status = ?
             AND created_at > ?
             AND (LOWER(buyer_contact) = LOWER(?) OR (buyer_ip_hash != '' AND buyer_ip_hash = ?))
           ORDER BY created_at DESC
           LIMIT 1`
        )
        .get(
          profile.user_id,
          product.id,
          isFree ? 'paid' : 'pending',
          now - 30 * 60 * 1000,
          cleanBuyerContact,
          buyerIpHash
        ) as unknown as StoreOrderRow | undefined;

      if (existingOrder) {
        res.status(200).json(buildCheckoutResponse(existingOrder, true));
        return;
      }

      // Cap total unpaid pending store orders per IP within 30 minutes
      if (!isFree) {
        const pendingFromIp = (
          db
            .prepare(
              `SELECT COUNT(*) as c FROM store_orders
               WHERE buyer_ip_hash = ? AND status = 'pending' AND created_at > ?`
            )
            .get(buyerIpHash, now - 30 * 60 * 1000) as { c: number }
        ).c;
        if (pendingFromIp >= 3) {
          res.status(429).json({
            error:
              'Bạn đang có quá nhiều đơn hàng chờ thanh toán. Vui lòng hoàn tất đơn cũ hoặc thử lại sau 30 phút.',
          });
          return;
        }
      }

      let orderCode = generateCode('CKS', 7);
      while (db.prepare('SELECT id FROM store_orders WHERE order_code = ?').get(orderCode)) {
        orderCode = generateCode('CKS', 7);
      }

      const ins = db
        .prepare(
          `INSERT INTO store_orders
           (order_code, store_user_id, product_id, buyer_name, buyer_contact, amount_vnd, status, buyer_ip_hash, paid_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderCode,
          profile.user_id,
          product.id,
          cleanBuyerName,
          cleanBuyerContact,
          product.price_vnd,
          isFree ? 'paid' : 'pending',
          buyerIpHash,
          isFree ? now : null,
          now
        );

      if (isFree) {
        db.prepare('UPDATE store_products SET sales_count = sales_count + 1 WHERE id = ?').run(
          product.id
        );
      }

      // Store lead only once per (store, contact) per 24h
      const existingLead = db
        .prepare(
          `SELECT id FROM store_leads
           WHERE store_user_id = ? AND LOWER(contact) = LOWER(?) AND created_at > ?
           LIMIT 1`
        )
        .get(profile.user_id, cleanBuyerContact, now - 24 * 60 * 60 * 1000);
      if (!existingLead) {
        db.prepare(
          `INSERT INTO store_leads (store_user_id, name, contact, note, source, created_at)
           VALUES (?, ?, ?, ?, 'checkout', ?)`
        ).run(
          profile.user_id,
          cleanBuyerName,
          cleanBuyerContact,
          `Đặt mua: ${product.title} (${orderCode})`,
          now
        );
      }

      const order = db
        .prepare('SELECT * FROM store_orders WHERE id = ?')
        .get(Number(ins.lastInsertRowid)) as unknown as StoreOrderRow;

      // Auto-trigger real-time Shield fraud check & SSE/Telegram alert for store owner when new order arrives
      const storeOwnerRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(profile.user_id) as unknown as UserRow | undefined;
      if (storeOwnerRow) {
        void recordAutoOrderShieldCheck(
          db,
          toSafeUser(storeOwnerRow),
          'bio_store_order',
          `Đơn hàng mới Bio-Store (${product.title})`,
          {
            orderSn: orderCode,
            recipientName: cleanBuyerName,
            phone: cleanBuyerContact,
            codAmountVnd: product.price_vnd,
            rawNote: `Đặt mua: ${product.title}`,
          }
        ).catch(() => {});
      }

      res.status(201).json(buildCheckoutResponse(order, false));
    }
  );

  router.get('/public/store-orders/:orderCode', (req, res) => {
    const code = (req.params.orderCode || '').toUpperCase();
    const order = db
      .prepare('SELECT * FROM store_orders WHERE UPPER(order_code) = ?')
      .get(code) as unknown as StoreOrderRow | undefined;
    if (!order) {
      res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
      return;
    }
    const product = db
      .prepare('SELECT * FROM store_products WHERE id = ?')
      .get(order.product_id) as unknown as StoreProductRow;
    const profile = db
      .prepare('SELECT * FROM store_profiles WHERE user_id = ?')
      .get(order.store_user_id) as unknown as StoreProfileRow;
    const settings = getSettingsMap(db);
    const bankBin = profile?.bank_bin || settings.bank_bin || '970415';
    const bankAccountNo = profile?.bank_account_no || settings.bank_account_no || '100889091429';
    const bankAccountName = profile?.bank_account_name || settings.bank_account_name || 'TRAN THANH CONG';

    const transferMemo = formatTransferMemoForBank(bankBin, order.order_code);
    res.json({
      order: toPublicStoreOrder(order),
      transferMemo,
      product: {
        id: product.id,
        title: product.title,
        cover_emoji: product.cover_emoji,
        price_vnd: product.price_vnd,
      },
      vietQrUrl: buildVietQrUrl({
        bankBin,
        accountNo: bankAccountNo,
        accountName: bankAccountName,
        amount: order.amount_vnd,
        memo: transferMemo,
      }),
      delivery:
        order.status === 'paid'
          ? {
              url: resolveDeliveryUrl(order.order_code, product.delivery_url),
              note: product.delivery_note,
            }
          : null,
    });
  });

  // Secure Paid Digital Product File Download Endpoint
  router.get('/public/store-orders/:orderCode/download', (req, res) => {
    const code = (req.params.orderCode || '').toUpperCase();
    const order = db
      .prepare('SELECT * FROM store_orders WHERE UPPER(order_code) = ?')
      .get(code) as unknown as StoreOrderRow | undefined;
    if (!order) {
      res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
      return;
    }
    if (order.status !== 'paid') {
      res.status(402).json({ error: 'Đơn hàng chưa hoàn tất thanh toán VietQR.' });
      return;
    }
    const product = db
      .prepare('SELECT delivery_url FROM store_products WHERE id = ?')
      .get(order.product_id) as { delivery_url: string } | undefined;
    if (!product || !product.delivery_url) {
      res.status(404).json({ error: 'Không tìm thấy file sản phẩm.' });
      return;
    }
    if (product.delivery_url.trim().toLowerCase().startsWith('internal://')) {
      const file = getDigitalProductFile(product.delivery_url);
      if (!file) {
        res.status(404).json({ error: 'Gói tài nguyên số không tồn tại.' });
        return;
      }
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"
      );
      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.send(file.content);
      return;
    }
    // Defense-in-depth: strictly enforce https:// before issuing 302 redirect (blocks javascript:, data:, etc.)
    const safeRedirect = validateSafeExternalUrl(product.delivery_url, { httpsOnly: true });
    if (!safeRedirect.ok) {
      res.status(400).json({ error: 'Đường dẫn tải file không an toàn và đã bị chặn.' });
      return;
    }
    res.redirect(302, safeRedirect.url);
  });

  router.post(
    '/public/store-orders/:orderCode/notify',
    storeNotifyIpLimiter,
    storeNotifyOrderLimiter,
    (req, res) => {
      const code = (req.params.orderCode || '').toUpperCase();
      const { payerNote } = req.body as { payerNote?: unknown };
      const order = db
        .prepare('SELECT * FROM store_orders WHERE UPPER(order_code) = ?')
        .get(code) as unknown as StoreOrderRow | undefined;
      if (!order) {
        res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
        return;
      }
      if (order.status === 'paid' || order.payer_note.trim().length > 0) {
        res.status(409).json({
          error: 'Đơn hàng này đã ghi nhận thông báo chuyển khoản trước đó.',
        });
        return;
      }
      db.prepare('UPDATE store_orders SET payer_note = ? WHERE id = ?').run(
        asString(payerNote, 200) || 'Đã chuyển khoản',
        order.id
      );
      res.json({ ok: true });
    }
  );

  router.post('/public/store-orders/:orderCode/demo-pay', (req, res) => {
    if (!isDemoMode()) {
      res.status(403).json({ error: 'Demo mode disabled.' });
      return;
    }
    const code = (req.params.orderCode || '').toUpperCase();
    const order = db
      .prepare('SELECT * FROM store_orders WHERE UPPER(order_code) = ?')
      .get(code) as unknown as StoreOrderRow | undefined;
    if (!order) {
      res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
      return;
    }
    settleStoreOrder(db, order.id);
    const product = db
      .prepare('SELECT delivery_url, delivery_note FROM store_products WHERE id = ?')
      .get(order.product_id) as { delivery_url: string; delivery_note: string };
    res.json({
      ok: true,
      status: 'paid',
      delivery: {
        url: resolveDeliveryUrl(order.order_code, product.delivery_url),
        note: product.delivery_note,
      },
    });
  });

  return router;
}

export function createRedirectHandler(db: DatabaseSync) {
  return (req: import('express').Request, res: import('express').Response) => {
    const code = (req.params.code || '').trim().toLowerCase();
    const link = db
      .prepare('SELECT * FROM short_links WHERE LOWER(code) = ? AND active = 1')
      .get(code) as unknown as ShortLinkRow | undefined;

    if (!link) {
      res.status(404).send('Link không tồn tại hoặc đã bị tắt.');
      return;
    }

    const safeTarget = validateSafeExternalUrl(link.target_url, { httpsOnly: false });
    if (!safeTarget.ok) {
      res.status(400).send('Liên kết đích không hợp lệ.');
      return;
    }

    const daySalt = new Date().toISOString().slice(0, 10);
    const rawIp = getClientIp(req);
    const ipHash = crypto.createHash('sha256').update(`${rawIp}:${daySalt}`).digest('hex').slice(0, 24);
    const ua = String(req.headers['user-agent'] || '');
    const device = /mobile|android|iphone|ipad/i.test(ua) ? 'mobile' : 'desktop';
    const referrer = String(req.headers.referer || '').slice(0, 200);

    const existingToday = db
      .prepare('SELECT id FROM link_clicks WHERE link_id = ? AND ip_hash = ? LIMIT 1')
      .get(link.id, ipHash);

    db.prepare(
      'INSERT INTO link_clicks (link_id, ip_hash, referrer, device, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(link.id, ipHash, referrer, device, Date.now());

    if (existingToday) {
      db.prepare('UPDATE short_links SET clicks_count = clicks_count + 1 WHERE id = ?').run(link.id);
    } else {
      db.prepare(
        'UPDATE short_links SET clicks_count = clicks_count + 1, unique_clicks_count = unique_clicks_count + 1 WHERE id = ?'
      ).run(link.id);
    }

    res.redirect(302, safeTarget.url);
  };
}
