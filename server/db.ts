import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.ts';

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
      token_version INTEGER NOT NULL DEFAULT 1,
      registered_ip_hash TEXT NOT NULL DEFAULT '',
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

    CREATE INDEX IF NOT EXISTS idx_saas_orders_user ON saas_orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_saas_orders_code ON saas_orders(order_code);
    CREATE INDEX IF NOT EXISTS idx_invoices_user ON invoices(user_id);
    CREATE INDEX IF NOT EXISTS idx_store_products_user ON store_products(user_id);
    CREATE INDEX IF NOT EXISTS idx_store_orders_store ON store_orders(store_user_id);
    CREATE INDEX IF NOT EXISTS idx_short_links_user ON short_links(user_id);
    CREATE INDEX IF NOT EXISTS idx_link_clicks_link ON link_clicks(link_id, ip_hash);
    CREATE INDEX IF NOT EXISTS idx_copy_gen_user ON copy_generations(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at);
  `);

  runMigrations(db);
  seedInitialData(db);
  return db;
}

function runMigrations(db: DatabaseSync): void {
  const userCols = new Set(
    (db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!userCols.has('token_version')) {
    db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
  }
  if (!userCols.has('registered_ip_hash')) {
    db.exec("ALTER TABLE users ADD COLUMN registered_ip_hash TEXT NOT NULL DEFAULT '';");
  }

  const invoiceCols = new Set(
    (db.prepare('PRAGMA table_info(invoices)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!invoiceCols.has('paid_source')) {
    db.exec("ALTER TABLE invoices ADD COLUMN paid_source TEXT NOT NULL DEFAULT '';");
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
    db.prepare(`UPDATE users SET bank_bin = '970415', bank_account_no = '100889091429', bank_account_name = 'TRAN THANH CONG' WHERE bank_account_no = '786898989'`).run();
    db.prepare(`UPDATE store_profiles SET bank_bin = '970415', bank_account_no = '100889091429', bank_account_name = 'TRAN THANH CONG' WHERE bank_account_no = '786898989'`).run();
    db.prepare(`UPDATE invoices SET bank_bin = '970415', bank_account_no = '100889091429', bank_account_name = 'TRAN THANH CONG' WHERE bank_account_no = '786898989'`).run();
  }

  // Purge disposable test spam accounts (cascades via foreign_keys = ON) & prune expired revoked tokens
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

  // Always sync Admin password from ADMIN_PASSWORD env var if provided (secure for public GitHub repos)
  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (userCount > 0) {
    if (envAdminPassword && envAdminPassword.length >= 8 && envAdminPassword.length <= 128) {
      db.prepare(`UPDATE users SET password_hash = ? WHERE email = 'admin@cashkit.vn'`).run(
        hashPassword(envAdminPassword)
      );
    }
    return;
  }

  const now = Date.now();
  const adminHash = hashPassword(envAdminPassword || 'Admin@123456');
  const sellerHash = hashPassword('Seller@123456');

  const adminInsert = db
    .prepare(
      `INSERT INTO users (email, password_hash, name, handle, role, plan, ref_code, referral_clicks, bank_bin, bank_account_no, bank_account_name, created_at)
       VALUES (?, ?, ?, ?, 'admin', 'lifetime', 'CASHKIT', 148, '970415', '100889091429', 'TRAN THANH CONG', ?)`
    )
    .run('admin@cashkit.vn', adminHash, 'Trần Thành Công', 'cashkit', now - 14 * 86400000);
  const adminId = Number(adminInsert.lastInsertRowid);

  const sellerInsert = db
    .prepare(
      `INSERT INTO users (email, password_hash, name, handle, role, plan, ref_code, referred_by_user_id, referral_clicks, bank_bin, bank_account_no, bank_account_name, created_at)
       VALUES (?, ?, ?, ?, 'user', 'free', 'MINHSHOP', ?, 24, '970436', '1029384756', 'TRAN GIA MINH', ?)`
    )
    .run('seller@cashkit.vn', sellerHash, 'Minh Seller Demo', 'minhshop', adminId, now - 5 * 86400000);
  const sellerId = Number(sellerInsert.lastInsertRowid);

  // Launch Coupons
  db.prepare(
    `INSERT INTO coupons (code, discount_pct, max_uses, used_count, active, created_at)
     VALUES ('LAUNCH50', 50, 500, 18, 1, ?), ('KTOL30', 30, 1000, 7, 1, ?)`
  ).run(now, now);

  // Flagship Owner Bio-Store (/u/cashkit)
  db.prepare(
    `INSERT INTO store_profiles
     (user_id, handle, display_name, headline, bio, avatar_emoji, theme, cta_text, social_tiktok, social_facebook, social_zalo, social_website, bank_bin, bank_account_no, bank_account_name, views_count, updated_at)
     VALUES (?, 'cashkit', 'CashKit Studio — Trần Thành Công', 'Tài Nguyên MMO, Shopee & AI Thực Chiến',
     'Tổng hợp bộ công cụ, Prompt AI và bảng tính lợi nhuận giúp anh em bán hàng Shopee/TikTok & kiếm tiền sản phẩm số tự động 24/7. Cần hỗ trợ cứ nhắn trực tiếp Facebook bên dưới!',
     '⚡', 'emerald', 'Nhận miễn phí Checklist 30 Ngày Xây Hệ Thống Bán Sản Phẩm Số',
     '', 'https://www.facebook.com/thaihoang30', '', '',
     '970415', '100889091429', 'TRAN THANH CONG', 1284, ?)`
  ).run(adminId, now);

  // Seller Demo Bio-Store (/u/minhshop)
  db.prepare(
    `INSERT INTO store_profiles
     (user_id, handle, display_name, headline, bio, avatar_emoji, theme, cta_text, bank_bin, bank_account_no, bank_account_name, views_count, updated_at)
     VALUES (?, 'minhshop', 'Minh Gear & Decor', 'Deal Công Nghệ & Setup Góc Làm Việc',
     'Săn deal chính hãng Shopee Mall & bộ preset màu ảnh cho creator.',
     '🎧', 'midnight', 'Nhận mã giảm giá bí mật hàng tuần qua Zalo',
     '970436', '1029384756', 'TRAN GIA MINH', 312, ?)`
  ).run(sellerId, now);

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
      47, 1, 1, ?),
     (?, 'Bảng Tính Giá Vốn, Phí Sàn & Lợi Nhuận Shopee/TikTok + Xuất Excel', 'Tự động tính phí cố định, phí thanh toán, hoàn đơn & ROAS hòa vốn',
      'Không còn bán ngàn đơn vẫn lỗ! Nhập giá nhập & giá bán -> công cụ tự tính lợi nhuận ròng, giá bán tối thiểu để lãi 25%, ngưỡng chạy Ads tối đa và xuất file báo cáo Excel (.CSV) trong 1 click.',
      'TIẾT KIỆM 10H/TUẦN', '📊', 99000, 249000,
      'internal://shopee-profit-toolkit',
      'Bấm nút tải về máy rồi mở trực tiếp bằng trình duyệt để sử dụng offline vĩnh viễn và xuất bảng Excel (.CSV) cho từng mã hàng của shop bạn.',
      63, 1, 2, ?),
     (?, 'Checklist 30 Ngày Xây Hệ Thống Bán Sản Phẩm Số (Miễn Phí)', 'Quà tặng cộng đồng — tải ngay không cần chuyển khoản',
      'Lộ trình thực hành 30 ngày chi tiết từ chọn ngách, tạo sản phẩm số đầu tiên đến kéo khách tự nhiên và thu tiền tự động qua VietQR.',
      'MIỄN PHÍ 0Đ', '🎁', 0, 199000,
      'internal://checklist-30-ngay-mmo',
      'Tặng bạn bộ Checklist 30 ngày tương tác (tự lưu tiến độ khi bạn tích từng bước). Chúc bạn sớm ra đơn đầu tiên!',
      215, 1, 3, ?)`
  ).run(adminId, now, adminId, now, adminId, now);

  // Flagship Tracked Affiliate Links
  db.prepare(
    `INSERT INTO short_links
     (user_id, code, title, target_url, badge, price_label, clicks_count, unique_clicks_count, active, sort_order, created_at)
     VALUES
     (?, 'den-livestream-pro', 'Đèn Softbox Livestream 150W Chuẩn Studio (Shopee Mall)', 'https://shopee.vn/search?keyword=den+softbox+livestream+150w', 'DEAL -40%', '890.000đ', 384, 291, 1, 1, ?),
     (?, 'mic-thu-am-kol', 'Micro Cài Áo Không Dây Lọc Ồn AI Cho TikToker', 'https://shopee.vn/search?keyword=micro+khong+day+cai+ao', 'HOT AFFILIATE', '450.000đ', 219, 178, 1, 2, ?),
     (?, 'sepay-vietqr', 'Đăng Ký SePay — Nhận Biến Động Số Dư VietQR Tự Động Miễn Phí', 'https://sepay.vn', 'KHUYÊN DÙNG', 'Free Tier', 512, 405, 1, 3, ?)`
  ).run(adminId, now, adminId, now, adminId, now);

  // Seller Demo 1 Digital Product (at Free limit of 1 product to demonstrate paywall on 2nd!)
  db.prepare(
    `INSERT INTO store_products
     (user_id, title, subtitle, description, badge, cover_emoji, price_vnd, compare_price_vnd, delivery_url, delivery_note, sales_count, active, sort_order, created_at)
     VALUES
     (?, 'Bộ 30 Preset Lightroom Chụp Ảnh Sản Phẩm Sáng Đẹp', 'Kéo sáng trong trẻo trong 1 click trên điện thoại',
      'Dành cho chủ shop tự chụp ảnh sản phẩm tại nhà bằng iPhone/Android.',
      'MỚI', '📸', 79000, 199000,
      'https://drive.google.com/drive/folders/demo-minhshop-presets',
      'Tải toàn bộ file .DNG và xem video hướng dẫn import trong thư mục.',
      12, 1, 1, ?)`
  ).run(sellerId, now);

  // Sample Public Invoice (/pay/INV-DEMO-01)
  const demoItems = JSON.stringify([
    { name: 'Thiết kế Bộ Ảnh Sản Phẩm Shopee Chuẩn SEO (20 ảnh)', qty: 1, unitPrice: 1200000 },
    { name: 'Thiết lập Gian Hàng Bio-Store + Gắn VietQR Tự Động', qty: 1, unitPrice: 800000 },
    { name: 'Gói 10 Kịch Bản TikTok Shop Chuyển Đổi Cao', qty: 1, unitPrice: 500000 },
  ]);
  db.prepare(
    `INSERT INTO invoices
     (user_id, slug, payment_code, invoice_number, title, client_name, client_email, client_phone, items_json, discount_pct, tax_pct, subtotal_vnd, total_vnd, bank_bin, bank_account_no, bank_account_name, notes, due_date, status, created_at)
     VALUES
     (?, 'INV-DEMO-01', 'CKIDEMO2026', 'HD-2026-001', 'Báo Giá Gói Tăng Trưởng Gian Hàng Shopee & TikTok',
      'Công Ty TNHH Thương Mại An Phát', 'anphat.store@gmail.com', '0912 345 678',
      ?, 10, 0, 2500000, 2250000, '970415', '100889091429', 'TRAN THANH CONG',
      'Vui lòng quét mã VietQR hoặc giữ nguyên nội dung chuyển khoản SEVQR CKIDEMO2026 để hệ thống xác nhận tự động trong 30 giây.',
      '2026-12-30', 'unpaid', ?)`
  ).run(adminId, demoItems, now - 86400000);

  // 2 Sample Invoices for Free Seller (so creating a 3rd succeeds and 4th hits paywall cleanly)
  const sellerItems1 = JSON.stringify([
    { name: 'Quay & Dựng 5 Video Review TikTok', qty: 1, unitPrice: 1500000 },
  ]);
  const sellerItems2 = JSON.stringify([
    { name: 'Chụp Bộ Lookbook 15 Ảnh Sản Phẩm', qty: 1, unitPrice: 950000 },
  ]);
  db.prepare(
    `INSERT INTO invoices
     (user_id, slug, payment_code, invoice_number, title, client_name, client_email, client_phone, items_json, discount_pct, tax_pct, subtotal_vnd, total_vnd, bank_bin, bank_account_no, bank_account_name, notes, due_date, status, paid_at, created_at)
     VALUES
     (?, 'INV-MINH-01', 'CKIMINH001', 'BG-001', 'Dịch Vụ Quay Video TikTok Shop',
      'Shop Thời Trang Luna', 'luna@shop.vn', '0909 111 222', ?, 0, 0, 1500000, 1500000,
      '970436', '1029384756', 'TRAN GIA MINH', 'Thanh toán đợt 1 (100%).', '2026-12-25', 'paid', ?, ?),
     (?, 'INV-MINH-02', 'CKIMINH002', 'BG-002', 'Gói Chụp Ảnh Sản Phẩm Mới',
      'Mỹ Phẩm Hera Beauty', 'hera@beauty.vn', '0908 333 444', ?, 0, 0, 950000, 950000,
      '970436', '1029384756', 'TRAN GIA MINH', 'Chuyển khoản trước khi giao ảnh gốc 4K.', '2026-12-28', 'unpaid', NULL, ?)`
  ).run(sellerId, sellerItems1, now - 2 * 86400000, now - 3 * 86400000, sellerId, sellerItems2, now - 86400000);

  // Sample Leads & Paid Historical Orders so Admin Dashboard starts rich and realistic
  db.prepare(
    `INSERT INTO store_leads (store_user_id, name, contact, note, source, created_at)
     VALUES
     (?, 'Lê Hoàng Nam', '0934 555 888 (Zalo)', 'Quan tâm gói Lifetime và file tính giá vốn Shopee', 'bio_store', ?),
     (?, 'Phạm Thu Hà', 'thuha.ecom@gmail.com', 'Muốn đăng ký làm Affiliate giới thiệu cho nhóm 5k seller', 'bio_store', ?)`
  ).run(adminId, now - 3600000 * 5, adminId, now - 3600000 * 18);

  // Seed one historical paid SaaS order + commission so Admin & Affiliate stats look authentic
  const histOrder = db
    .prepare(
      `INSERT INTO saas_orders (order_code, user_id, plan_target, base_amount_vnd, discount_vnd, final_amount_vnd, coupon_code, payment_method, status, webhook_ref, paid_at, created_at)
       VALUES ('CKPSEED001', ?, 'lifetime', 499000, 249500, 249500, 'LAUNCH50', 'vietqr', 'paid', 'SEPAY-INIT-001', ?, ?)`
    )
    .run(adminId, now - 4 * 86400000, now - 4 * 86400000);
  void histOrder;
}
