import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';
import { canonicalizeEmail, isDemoMode } from './security.ts';

export function getSetting(db: DatabaseSync, key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function setSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

export function getSettingsMap(db: DatabaseSync): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export function resolveOwnerAdminEmail(db: DatabaseSync): string {
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (envEmail && envEmail.includes('@') && envEmail !== 'admin@cashkit.vn') {
    return envEmail;
  }
  const secretSource =
    process.env.SEPAY_WEBHOOK_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    getSetting(db, 'webhook_secret', '') ||
    getSetting(db, 'jwt_secret', 'cashkit-studio');
  const tag = crypto
    .createHmac('sha256', secretSource)
    .update('cashkit-admin-email-v1')
    .digest('hex')
    .slice(0, 8);
  return `cong.${tag}@cashkit.vn`;
}

export function createDatabase(customPath?: string): DatabaseSync {
  const dbPath = customPath || process.env.DB_PATH || path.join(process.cwd(), 'data', 'ktol.sqlite');
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA synchronous = NORMAL;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      canonical_email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      handle TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'user',
      plan TEXT NOT NULL DEFAULT 'free',
      plan_expires_at INTEGER,
      ref_code TEXT NOT NULL UNIQUE,
      referred_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      referral_clicks INTEGER NOT NULL DEFAULT 0,
      bank_bin TEXT NOT NULL DEFAULT '970415',
      bank_account_no TEXT NOT NULL DEFAULT '',
      bank_account_name TEXT NOT NULL DEFAULT '',
      email_verified INTEGER NOT NULL DEFAULT 0,
      token_version INTEGER NOT NULL DEFAULT 1,
      registered_ip_hash TEXT NOT NULL DEFAULT '',
      registered_subnet_hash TEXT NOT NULL DEFAULT '',
      device_id_hash TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      discount_pct INTEGER NOT NULL,
      max_uses INTEGER NOT NULL DEFAULT 1000,
      used_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      expires_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saas_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_target TEXT NOT NULL,
      base_amount_vnd INTEGER NOT NULL,
      discount_vnd INTEGER NOT NULL DEFAULT 0,
      final_amount_vnd INTEGER NOT NULL,
      coupon_code TEXT,
      payment_method TEXT NOT NULL DEFAULT 'vietqr',
      status TEXT NOT NULL DEFAULT 'pending',
      webhook_ref TEXT,
      paid_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS affiliate_commissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      referrer_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      referred_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      saas_order_id INTEGER NOT NULL UNIQUE REFERENCES saas_orders(id) ON DELETE CASCADE,
      order_amount_vnd INTEGER NOT NULL,
      commission_pct INTEGER NOT NULL,
      commission_vnd INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'approved',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS affiliate_payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_vnd INTEGER NOT NULL,
      bank_bin TEXT NOT NULL,
      bank_account_no TEXT NOT NULL,
      bank_account_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT DEFAULT '',
      processed_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug TEXT NOT NULL UNIQUE,
      payment_code TEXT NOT NULL UNIQUE,
      invoice_number TEXT NOT NULL,
      title TEXT NOT NULL,
      client_name TEXT NOT NULL,
      client_email TEXT NOT NULL DEFAULT '',
      client_phone TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL,
      discount_pct REAL NOT NULL DEFAULT 0,
      tax_pct REAL NOT NULL DEFAULT 0,
      subtotal_vnd INTEGER NOT NULL DEFAULT 0,
      total_vnd INTEGER NOT NULL DEFAULT 0,
      bank_bin TEXT NOT NULL DEFAULT '970415',
      bank_account_no TEXT NOT NULL DEFAULT '',
      bank_account_name TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unpaid',
      payer_note TEXT NOT NULL DEFAULT '',
      paid_source TEXT NOT NULL DEFAULT '',
      paid_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_profiles (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      handle TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      headline TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      avatar_emoji TEXT NOT NULL DEFAULT '🚀',
      theme TEXT NOT NULL DEFAULT 'emerald',
      cta_text TEXT NOT NULL DEFAULT 'Nhận tài liệu miễn phí & ưu đãi mới nhất',
      social_tiktok TEXT NOT NULL DEFAULT '',
      social_facebook TEXT NOT NULL DEFAULT '',
      social_zalo TEXT NOT NULL DEFAULT '',
      social_website TEXT NOT NULL DEFAULT '',
      bank_bin TEXT NOT NULL DEFAULT '970415',
      bank_account_no TEXT NOT NULL DEFAULT '',
      bank_account_name TEXT NOT NULL DEFAULT '',
      views_count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      badge TEXT NOT NULL DEFAULT '',
      cover_emoji TEXT NOT NULL DEFAULT '📦',
      price_vnd INTEGER NOT NULL DEFAULT 0,
      compare_price_vnd INTEGER NOT NULL DEFAULT 0,
      delivery_url TEXT NOT NULL DEFAULT '',
      delivery_note TEXT NOT NULL DEFAULT '',
      sales_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      store_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES store_products(id) ON DELETE CASCADE,
      buyer_name TEXT NOT NULL,
      buyer_contact TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      payer_note TEXT NOT NULL DEFAULT '',
      buyer_ip_hash TEXT NOT NULL DEFAULT '',
      paid_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS short_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      target_url TEXT NOT NULL,
      badge TEXT NOT NULL DEFAULT '',
      price_label TEXT NOT NULL DEFAULT '',
      clicks_count INTEGER NOT NULL DEFAULT 0,
      unique_clicks_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS link_clicks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      link_id INTEGER NOT NULL REFERENCES short_links(id) ON DELETE CASCADE,
      ip_hash TEXT NOT NULL,
      referrer TEXT NOT NULL DEFAULT '',
      device TEXT NOT NULL DEFAULT 'desktop',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      contact TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'bio_store',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS copy_generations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_name TEXT NOT NULL,
      framework TEXT NOT NULL,
      tone TEXT NOT NULL DEFAULT 'high_converting',
      language TEXT NOT NULL DEFAULT 'vi',
      output_json TEXT NOT NULL,
      engine TEXT NOT NULL DEFAULT 'builtin',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS brand_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      config_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shield_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      shield_token_hash TEXT NOT NULL DEFAULT '',
      shield_token_enc TEXT NOT NULL DEFAULT '',
      shield_token_preview TEXT NOT NULL DEFAULT '',
      shop_name TEXT NOT NULL DEFAULT '',
      shopee_shop_id TEXT NOT NULL DEFAULT '',
      telegram_bot_token_enc TEXT NOT NULL DEFAULT '',
      telegram_chat_id TEXT NOT NULL DEFAULT '',
      alert_threshold INTEGER NOT NULL DEFAULT 50,
      auto_alert_telegram INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shield_blacklist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      buyer_username TEXT NOT NULL DEFAULT '',
      recipient_name TEXT NOT NULL DEFAULT '',
      name_slug TEXT NOT NULL DEFAULT '',
      phone_enc TEXT NOT NULL DEFAULT '',
      phone_masked TEXT NOT NULL DEFAULT '',
      phone_hash TEXT NOT NULL DEFAULT '',
      phone_tail2 TEXT NOT NULL DEFAULT '',
      phone_tail4 TEXT NOT NULL DEFAULT '',
      province_slug TEXT NOT NULL DEFAULT '',
      address_note TEXT NOT NULL DEFAULT '',
      target_fingerprint TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'bom_hang',
      severity TEXT NOT NULL DEFAULT 'high',
      order_sn TEXT NOT NULL DEFAULT '',
      evidence_note TEXT NOT NULL DEFAULT '',
      share_community INTEGER NOT NULL DEFAULT 1,
      trusted_vote INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      UNIQUE(reporter_user_id, target_fingerprint)
    );

    CREATE TABLE IF NOT EXISTS shield_scan_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source TEXT NOT NULL DEFAULT 'manual',
      order_sn TEXT NOT NULL DEFAULT '',
      buyer_username TEXT NOT NULL DEFAULT '',
      recipient_name TEXT NOT NULL DEFAULT '',
      phone_masked TEXT NOT NULL DEFAULT '',
      address_snippet TEXT NOT NULL DEFAULT '',
      cod_amount_vnd INTEGER NOT NULL DEFAULT 0,
      risk_score INTEGER NOT NULL DEFAULT 0,
      risk_level TEXT NOT NULL DEFAULT 'low',
      reasons_json TEXT NOT NULL DEFAULT '[]',
      actions_json TEXT NOT NULL DEFAULT '[]',
      matched_reports INTEGER NOT NULL DEFAULT 0,
      notified_telegram INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_saas_orders_user ON saas_orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_saas_orders_code ON saas_orders(order_code);
    CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id);
    CREATE INDEX IF NOT EXISTS idx_store_products_user ON store_products(user_id);
    CREATE INDEX IF NOT EXISTS idx_store_orders_store ON store_orders(store_user_id);
    CREATE INDEX IF NOT EXISTS idx_short_links_user ON short_links(user_id);
    CREATE INDEX IF NOT EXISTS idx_link_clicks_link ON link_clicks(link_id, ip_hash);
    CREATE INDEX IF NOT EXISTS idx_copy_gen_user ON copy_generations(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at);
    CREATE INDEX IF NOT EXISTS idx_shield_bl_phone_hash ON shield_blacklist(phone_hash);
    CREATE INDEX IF NOT EXISTS idx_shield_bl_username ON shield_blacklist(buyer_username);
    CREATE INDEX IF NOT EXISTS idx_shield_bl_tail_name ON shield_blacklist(phone_tail2, name_slug);
    CREATE INDEX IF NOT EXISTS idx_shield_alerts_user ON shield_scan_alerts(user_id, id);
    CREATE INDEX IF NOT EXISTS idx_shield_settings_tok ON shield_settings(shield_token_hash);
  `);

  runMigrations(db);
  seedInitialData(db);
  return db;
}

function runMigrations(db: DatabaseSync): void {
  const userCols = new Set(
    (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!userCols.has('canonical_email')) {
    db.exec("ALTER TABLE users ADD COLUMN canonical_email TEXT NOT NULL DEFAULT '';");
  }
  if (!userCols.has('email_verified')) {
    db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;');
  }
  if (!userCols.has('token_version')) {
    db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
  }
  if (!userCols.has('registered_ip_hash')) {
    db.exec("ALTER TABLE users ADD COLUMN registered_ip_hash TEXT NOT NULL DEFAULT '';");
  }
  if (!userCols.has('registered_subnet_hash')) {
    db.exec("ALTER TABLE users ADD COLUMN registered_subnet_hash TEXT NOT NULL DEFAULT '';");
  }
  if (!userCols.has('device_id_hash')) {
    db.exec("ALTER TABLE users ADD COLUMN device_id_hash TEXT NOT NULL DEFAULT '';");
  }

  // Backfill canonical_email for existing rows
  const missingCanonical = db
    .prepare("SELECT id, email FROM users WHERE canonical_email = ''")
    .all() as Array<{ id: number; email: string }>;
  for (const row of missingCanonical) {
    db.prepare('UPDATE users SET canonical_email = ? WHERE id = ?').run(
      canonicalizeEmail(row.email),
      row.id
    );
  }

  const invoiceCols = new Set(
    (db.prepare('PRAGMA table_info(invoices)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!invoiceCols.has('paid_source')) {
    db.exec("ALTER TABLE invoices ADD COLUMN paid_source TEXT NOT NULL DEFAULT '';");
  }

  // Deduplicate any legacy colliding invoice_number values before enforcing UNIQUE index
  const allInv = db
    .prepare('SELECT id, invoice_number FROM invoices ORDER BY id ASC')
    .all() as Array<{ id: number; invoice_number: string }>;
  const seenNumbers = new Set<string>();
  for (const inv of allInv) {
    const upper = inv.invoice_number.toUpperCase();
    if (seenNumbers.has(upper)) {
      const uniqueNum = `${inv.invoice_number}-${inv.id}`;
      db.prepare('UPDATE invoices SET invoice_number = ? WHERE id = ?').run(uniqueNum, inv.id);
      seenNumbers.add(uniqueNum.toUpperCase());
    } else {
      seenNumbers.add(upper);
    }
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_number_unique ON invoices(invoice_number);');

  const storeOrderCols = new Set(
    (db.prepare('PRAGMA table_info(store_orders)').all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  if (!storeOrderCols.has('buyer_ip_hash')) {
    db.exec("ALTER TABLE store_orders ADD COLUMN buyer_ip_hash TEXT NOT NULL DEFAULT '';");
  }
}

function seedInitialData(db: DatabaseSync): void {
  const defaultSettings: Record<string, string> = {
    brand_name: 'CashKit Studio',
    bank_bin: '970415',
    bank_account_no: '100889091429',
    bank_account_name: 'TRAN THANH CONG',
    support_facebook: 'https://www.facebook.com/thaihoang30',
    pro_monthly_vnd: '99000',
    lifetime_vnd: '499000',
    pro_monthly_usd: '9',
    lifetime_usd: '39',
    affiliate_commission_pct: '35',
    webhook_secret: process.env.SEPAY_WEBHOOK_SECRET || `ck_wh_${crypto.randomBytes(12).toString('hex')}`,
    lemonsqueezy_pro_url: '',
    lemonsqueezy_lifetime_url: '',
    gemini_api_key: process.env.GEMINI_API_KEY || '',
    site_announcement: 'Ưu đãi Ra Mắt: Nhập mã LAUNCH50 giảm ngay 50% gói Founder Lifetime!',
  };

  for (const [k, v] of Object.entries(defaultSettings)) {
    db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, v);
  }

  // Migrate legacy MB Bank 786898989 rows to VietinBank 100889091429 if present
  const existingAcc = getSetting(db, 'bank_account_no', '');
  if (existingAcc === '786898989') {
    setSetting(db, 'bank_bin', '970415');
    setSetting(db, 'bank_account_no', '100889091429');
    setSetting(db, 'bank_account_name', 'TRAN THANH CONG');
    db.prepare(
      `UPDATE users SET bank_bin = '970415', bank_account_no = '100889091429', bank_account_name = 'TRAN THANH CONG' WHERE bank_account_no = '786898989'`
    ).run();
    db.prepare(
      `UPDATE store_profiles SET bank_bin = '970415', bank_account_no = '100889091429', bank_account_name = 'TRAN THANH CONG' WHERE bank_account_no = '786898989'`
    ).run();
    db.prepare(
      `UPDATE invoices SET bank_bin = '970415', bank_account_no = '100889091429', bank_account_name = 'TRAN THANH CONG' WHERE bank_account_no = '786898989'`
    ).run();
  }

  // Purge disposable test spam accounts & expired revoked tokens
  db.prepare(
    `DELETE FROM users
     WHERE role != 'admin'
       AND (
         LOWER(email) LIKE '%@mailinator.com'
         OR LOWER(email) LIKE '%@yopmail.com'
         OR LOWER(email) LIKE '%@guerrillamail.com'
         OR LOWER(email) LIKE '%@sharklasers.com'
       )`
  ).run();
  db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(Date.now());

  // Production hygiene: eliminate demo seller account, fake seeded demo records & unsafe non-https seller URLs
  if (!isDemoMode()) {
    db.prepare(
      `DELETE FROM users
       WHERE role != 'admin'
         AND (
           LOWER(email) IN ('seller@cashkit.vn', 'admin@cashkit.vn')
           OR LOWER(handle) = 'minhshop'
         )`
    ).run();
    db.prepare(`DELETE FROM invoices WHERE slug IN ('INV-DEMO-01', 'INV-MINH-01', 'INV-MINH-02')`).run();
    db.prepare(`DELETE FROM saas_orders WHERE order_code = 'CKPSEED001'`).run();
    db.prepare(
      `DELETE FROM store_leads WHERE contact IN ('0934 555 888 (Zalo)', 'thuha.ecom@gmail.com')`
    ).run();
    db.prepare(
      `UPDATE store_products
       SET delivery_url = '', active = 0
       WHERE user_id IN (SELECT id FROM users WHERE role != 'admin')
         AND delivery_url != ''
         AND LOWER(delivery_url) NOT LIKE 'https://%'`
    ).run();
  }

  const ownerAdminEmail = resolveOwnerAdminEmail(db);
  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;

  if (userCount > 0) {
    const adminRow = db
      .prepare(`SELECT id, email, token_version FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`)
      .get() as { id: number; email: string; token_version: number } | undefined;

    if (adminRow) {
      if (adminRow.email.toLowerCase() !== ownerAdminEmail) {
        db.prepare(
          `UPDATE users
           SET email = ?, canonical_email = ?, email_verified = 1, token_version = COALESCE(token_version, 1) + 1
           WHERE id = ?`
        ).run(ownerAdminEmail, canonicalizeEmail(ownerAdminEmail), adminRow.id);
      } else {
        db.prepare(`UPDATE users SET canonical_email = ?, email_verified = 1 WHERE id = ?`).run(
          canonicalizeEmail(ownerAdminEmail),
          adminRow.id
        );
      }
      if (envAdminPassword && envAdminPassword.length >= 8 && envAdminPassword.length <= 128) {
        db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(
          hashPassword(envAdminPassword),
          adminRow.id
        );
      }
    }
    return;
  }

  // Fresh database bootstrap — NEVER fallback to a static default password!
  const now = Date.now();
  const initialAdminPw =
    envAdminPassword && envAdminPassword.length >= 8 && envAdminPassword.length <= 128
      ? envAdminPassword
      : `${crypto.randomBytes(18).toString('base64url')}9aA!`;

  const adminHash = hashPassword(initialAdminPw);

  const adminInsert = db
    .prepare(
      `INSERT INTO users
       (email, canonical_email, password_hash, name, handle, role, plan, ref_code, referral_clicks, bank_bin, bank_account_no, bank_account_name, email_verified, token_version, created_at)
       VALUES (?, ?, ?, ?, ?, 'admin', 'lifetime', 'CASHKIT', 0, '970415', '100889091429', 'TRAN THANH CONG', 1, 1, ?)`
    )
    .run(ownerAdminEmail, canonicalizeEmail(ownerAdminEmail), adminHash, 'Trần Thành Công', 'cashkit', now);
  const adminId = Number(adminInsert.lastInsertRowid);

  // Launch Coupons
  db.prepare(
    `INSERT INTO coupons (code, discount_pct, max_uses, used_count, active, created_at)
     VALUES ('LAUNCH50', 50, 500, 0, 1, ?), ('KTOL30', 30, 1000, 0, 1, ?)`
  ).run(now, now);

  // Flagship Owner Bio-Store (/u/cashkit)
  db.prepare(
    `INSERT INTO store_profiles
     (user_id, handle, display_name, headline, bio, avatar_emoji, theme, cta_text, social_tiktok, social_facebook, social_zalo, social_website, bank_bin, bank_account_no, bank_account_name, views_count, updated_at)
     VALUES (?, 'cashkit', 'CashKit Studio — Trần Thành Công', 'Tài Nguyên MMO, Shopee & AI Thực Chiến',
     'Tổng hợp bộ công cụ, Prompt AI và bảng tính lợi nhuận giúp anh em bán hàng Shopee/TikTok & kiếm tiền sản phẩm số tự động 24/7. Cần hỗ trợ cứ nhắn trực tiếp Facebook bên dưới!',
     '⚡', 'emerald', 'Nhận miễn phí Checklist 30 Ngày Xây Hệ Thống Bán Sản Phẩm Số',
     '', 'https://www.facebook.com/thaihoang30', '', '',
     '970415', '100889091429', 'TRAN THANH CONG', 0, ?)`
  ).run(adminId, now);

  // Flagship Digital Products (Real Downloadable Packages Served Securely After Payment!)
  db.prepare(
    `INSERT INTO store_products
     (user_id, title, subtitle, description, badge, cover_emoji, price_vnd, compare_price_vnd, delivery_url, delivery_note, sales_count, active, sort_order, created_at)
     VALUES
     (?, 'Bộ Kho Prompt AI & Kịch Bản TikTok Triệu View 2026', 'Tối ưu chuyển đổi Shopee Video, Facebook Ads & Chốt đơn Zalo',
      'File ứng dụng offline mở trực tiếp trên điện thoại/máy tính: tìm kiếm nhanh + 1-click Copy các mẫu Hook 3 giây, Kịch bản quay TikTok, Prompt SEO Shopee và Kịch bản xử lý từ chối chốt đơn.',
      'BEST SELLER', '🔥', 149000, 399000,
      'internal://prompts-masterbook',
      'Cảm ơn bạn đã ủng hộ! Bấm nút bên trên để tải ngay file kho Prompt & Kịch bản (mở trực tiếp bằng trình duyệt Chrome/Safari trên máy tính hoặc điện thoại, dùng offline trọn đời).',
      0, 1, 1, ?),
     (?, 'Bảng Tính Giá Vốn, Phí Sàn & Lợi Nhuận Shopee/TikTok + Xuất Excel', 'Tự động tính phí cố định, phí thanh toán, hoàn đơn & ROAS hòa vốn',
      'Không còn bán ngàn đơn vẫn lỗ! Nhập giá nhập & giá bán -> công cụ tự tính lợi nhuận ròng, giá bán tối thiểu để lãi 25%, ngưỡng chạy Ads tối đa và xuất file báo cáo Excel (.CSV) trong 1 click.',
      'TIẾT KIỆM 10H/TUẦN', '📊', 99000, 249000,
      'internal://shopee-profit-toolkit',
      'Bấm nút tải về máy rồi mở trực tiếp bằng trình duyệt để sử dụng offline vĩnh viễn và xuất bảng Excel (.CSV) cho từng mã hàng của shop bạn.',
      0, 1, 2, ?),
     (?, 'Checklist 30 Ngày Xây Hệ Thống Bán Sản Phẩm Số (Miễn Phí)', 'Quà tặng cộng đồng — tải ngay không cần chuyển khoản',
      'Lộ trình thực hành 30 ngày chi tiết từ chọn ngách, tạo sản phẩm số đầu tiên đến kéo khách tự nhiên và thu tiền tự động qua VietQR.',
      'MIỄN PHÍ 0Đ', '🎁', 0, 199000,
      'internal://checklist-30-ngay-mmo',
      'Tặng bạn bộ Checklist 30 ngày tương tác (tự lưu tiến độ khi bạn tích từng bước). Chúc bạn sớm ra đơn đầu tiên!',
      0, 1, 3, ?)`
  ).run(adminId, now, adminId, now, adminId, now);

  // Flagship Tracked Affiliate Links
  db.prepare(
    `INSERT INTO short_links
     (user_id, code, title, target_url, badge, price_label, clicks_count, unique_clicks_count, active, sort_order, created_at)
     VALUES
     (?, 'den-livestream-pro', 'Đèn Softbox Livestream 150W Chuẩn Studio (Shopee Mall)', 'https://shopee.vn/search?keyword=den+softbox+livestream+150w', 'DEAL -40%', '890.000đ', 0, 0, 1, 1, ?),
     (?, 'mic-thu-am-kol', 'Micro Cài Áo Không Dây Lọc Ồn AI Cho TikToker', 'https://shopee.vn/search?keyword=micro+khong+day+cai+ao', 'HOT AFFILIATE', '450.000đ', 0, 0, 1, 2, ?),
     (?, 'sepay-vietqr', 'Đăng Ký SePay — Nhận Biến Động Số Dư VietQR Tự Động Miễn Phí', 'https://sepay.vn', 'KHUYÊN DÙNG', 'Free Tier', 0, 0, 1, 3, ?)`
  ).run(adminId, now, adminId, now, adminId, now);
}
