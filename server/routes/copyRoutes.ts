import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import JSZip from 'jszip';
import { requireAuth, type AuthedRequest } from '../auth.ts';
import { getSetting } from '../db.ts';
import { asString, createRateLimiter, getClientIp, inspectImageBuffer } from '../security.ts';
import { generateMarketingCopy, type CopyFramework } from '../copyEngine.ts';

const FREE_DAILY_COPY_LIMIT = 5;
const FREE_STUDIO_BATCH_LIMIT = 3;
const MAX_STUDIO_BATCH_FILES = 30;
const MAX_SINGLE_IMAGE_BYTES = 4 * 1024 * 1024;

export function createCopyAndStudioRouter(db: DatabaseSync): Router {
  const router = Router();

  const studioZipLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 6,
    keyPrefix: 'studio_zip',
    keyFn: (req) => {
      const uid = (req as AuthedRequest).user?.id;
      return uid ? `u:${uid}` : `ip:${getClientIp(req)}`;
    },
    message: 'Bạn xuất file ZIP quá nhanh. Vui lòng đợi vài phút rồi thử lại.',
  });

  const copyLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 10,
    keyPrefix: 'copy_gen',
    keyFn: (req) => {
      const uid = (req as AuthedRequest).user?.id;
      return uid ? `u:${uid}` : `ip:${getClientIp(req)}`;
    },
    message: 'Bạn tạo nội dung quá nhanh. Vui lòng đợi vài phút rồi thử lại.',
  });

  // ---- Dashboard Overview Stats ----
  router.get('/dashboard/overview', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const profile = db
      .prepare('SELECT handle, views_count FROM store_profiles WHERE user_id = ?')
      .get(uid) as { handle: string; views_count: number } | undefined;

    const linksAgg = db
      .prepare(
        'SELECT COUNT(*) as totalLinks, COALESCE(SUM(clicks_count), 0) as totalClicks FROM short_links WHERE user_id = ?'
      )
      .get(uid) as { totalLinks: number; totalClicks: number };

    const storeSalesAgg = db
      .prepare(
        `SELECT COUNT(*) as paidOrders, COALESCE(SUM(amount_vnd), 0) as totalGmv
         FROM store_orders WHERE store_user_id = ? AND status = 'paid'`
      )
      .get(uid) as { paidOrders: number; totalGmv: number };

    const invAgg = db
      .prepare(
        `SELECT
          COUNT(*) as totalInvoices,
          COALESCE(SUM(CASE WHEN status = 'paid' THEN total_vnd ELSE 0 END), 0) as paidVnd,
          COALESCE(SUM(CASE WHEN status != 'paid' THEN total_vnd ELSE 0 END), 0) as unpaidVnd
         FROM invoices WHERE user_id = ?`
      )
      .get(uid) as { totalInvoices: number; paidVnd: number; unpaidVnd: number };

    const leadsCount = (
      db.prepare('SELECT COUNT(*) as c FROM store_leads WHERE store_user_id = ?').get(uid) as { c: number }
    ).c;

    const affAgg = db
      .prepare(
        'SELECT COALESCE(SUM(commission_vnd), 0) as earnedVnd FROM affiliate_commissions WHERE referrer_user_id = ?'
      )
      .get(uid) as { earnedVnd: number };

    const productCount = (
      db.prepare('SELECT COUNT(*) as c FROM store_products WHERE user_id = ?').get(uid) as { c: number }
    ).c;

    res.json({
      handle: profile?.handle || req.user!.handle,
      storeViews: profile?.views_count || 0,
      totalLinks: linksAgg.totalLinks,
      totalClicks: linksAgg.totalClicks,
      productCount,
      storePaidOrders: storeSalesAgg.paidOrders,
      storeGmvVnd: storeSalesAgg.totalGmv,
      totalInvoices: invAgg.totalInvoices,
      invoicePaidVnd: invAgg.paidVnd,
      invoiceUnpaidVnd: invAgg.unpaidVnd,
      leadsCount,
      affiliateEarnedVnd: affAgg.earnedVnd,
    });
  });

  // ---- Marketing Copywriter ----
  router.get('/copy/history', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const usedToday = (
      db
        .prepare('SELECT COUNT(*) as c FROM copy_generations WHERE user_id = ? AND created_at > ?')
        .get(uid, since) as { c: number }
    ).c;

    const rows = db
      .prepare('SELECT * FROM copy_generations WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(uid) as Array<{
      id: number;
      product_name: string;
      framework: string;
      tone: string;
      language: string;
      output_json: string;
      engine: string;
      created_at: number;
    }>;

    const history = rows.map((r) => ({
      ...r,
      output: JSON.parse(r.output_json),
    }));

    const hasGemini = Boolean(
      process.env.GEMINI_API_KEY?.trim() || getSetting(db, 'gemini_api_key', '').trim()
    );

    res.json({
      history,
      usedToday,
      dailyLimit: req.user!.isPaid ? null : FREE_DAILY_COPY_LIMIT,
      geminiEnabled: hasGemini,
    });
  });

  router.post('/copy/generate', requireAuth, copyLimiter, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const usedToday = (
      db
        .prepare('SELECT COUNT(*) as c FROM copy_generations WHERE user_id = ? AND created_at > ?')
        .get(uid, since) as { c: number }
    ).c;

    if (!req.user!.isPaid && usedToday >= FREE_DAILY_COPY_LIMIT) {
      res.status(402).json({
        code: 'PLAN_LIMIT_REACHED',
        error: `Bạn đã dùng hết ${FREE_DAILY_COPY_LIMIT} lượt viết content hôm nay (Gói Miễn Phí). Nâng cấp Pro/Lifetime để tạo không giới hạn!`,
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const productName = asString(body.productName, 120);
    if (!productName) {
      res.status(400).json({ error: 'Vui lòng nhập tên sản phẩm hoặc dịch vụ.' });
      return;
    }

    const allowedFrameworks: CopyFramework[] = [
      'shopee_seo',
      'tiktok_script',
      'facebook_ads',
      'closing_dm',
    ];
    const framework: CopyFramework = allowedFrameworks.includes(body.framework as CopyFramework)
      ? (body.framework as CopyFramework)
      : 'shopee_seo';
    const language: 'vi' | 'en' = body.language === 'en' ? 'en' : 'vi';

    const geminiApiKey =
      process.env.GEMINI_API_KEY?.trim() || getSetting(db, 'gemini_api_key', '').trim();

    const result = await generateMarketingCopy({
      productName,
      audience: asString(body.audience, 160),
      benefit: asString(body.benefit, 240),
      offer: asString(body.offer, 160),
      framework,
      language,
      geminiApiKey,
    });

    const now = Date.now();
    const ins = db
      .prepare(
        `INSERT INTO copy_generations (user_id, product_name, framework, tone, language, output_json, engine, created_at)
         VALUES (?, ?, ?, 'high_converting', ?, ?, ?, ?)`
      )
      .run(uid, productName, framework, language, JSON.stringify(result), result.engine, now);

    res.status(201).json({
      id: Number(ins.lastInsertRowid),
      result,
      usedToday: usedToday + 1,
      dailyLimit: req.user!.isPaid ? null : FREE_DAILY_COPY_LIMIT,
    });
  });

  // ---- Photo Studio Server-Side Pro Gate & Batch ZIP Export ----
  router.get('/studio/pro-access', requireAuth, (req: AuthedRequest, res) => {
    if (!req.user!.isPaid) {
      res.status(402).json({
        code: 'PLAN_LIMIT_REACHED',
        error: 'Xuất ảnh siêu nét 2K Ultra & nén ZIP hàng loạt trên 3 ảnh dành cho gói Pro / Lifetime!',
      });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/studio/batch-zip', requireAuth, studioZipLimiter, async (req: AuthedRequest, res) => {
    const body = req.body as { files?: unknown };
    const rawFiles = Array.isArray(body.files) ? body.files : [];
    if (rawFiles.length === 0 || rawFiles.length > MAX_STUDIO_BATCH_FILES) {
      res.status(400).json({
        error: `Số lượng ảnh xuất phải từ 1 đến ${MAX_STUDIO_BATCH_FILES} ảnh mỗi lượt.`,
      });
      return;
    }

    if (!req.user!.isPaid && rawFiles.length > FREE_STUDIO_BATCH_LIMIT) {
      res.status(402).json({
        code: 'PLAN_LIMIT_REACHED',
        error: `Gói Miễn Phí chỉ xuất tối đa ${FREE_STUDIO_BATCH_LIMIT} ảnh/lượt. Nâng cấp Pro/Lifetime để xuất hàng loạt 30+ ảnh!`,
      });
      return;
    }

    const zip = new JSZip();
    const seenNames = new Set<string>();

    for (let i = 0; i < rawFiles.length; i++) {
      const item = rawFiles[i] as { name?: unknown; dataBase64?: unknown };
      if (!item || typeof item !== 'object' || typeof item.dataBase64 !== 'string') {
        res.status(400).json({ error: 'Dữ liệu ảnh gửi lên không hợp lệ.' });
        return;
      }

      const b64 = item.dataBase64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').trim();
      if (!b64 || b64.length > 6_000_000) {
        res.status(400).json({ error: 'Kích thước ảnh vượt quá giới hạn cho phép (4MB/ảnh).' });
        return;
      }

      const buf = Buffer.from(b64, 'base64');
      if (buf.length < 24 || buf.length > MAX_SINGLE_IMAGE_BYTES) {
        res.status(400).json({ error: 'Kích thước file ảnh không hợp lệ.' });
        return;
      }

      const meta = inspectImageBuffer(buf);
      if (!meta.valid || !meta.width || !meta.height) {
        res.status(400).json({ error: 'Định dạng file ảnh không hợp lệ (chỉ hỗ trợ PNG, JPEG, WebP).' });
        return;
      }

      if (
        !req.user!.isPaid &&
        (Math.min(meta.width, meta.height) > 1080 || Math.max(meta.width, meta.height) > 1920)
      ) {
        res.status(402).json({
          code: 'PLAN_LIMIT_REACHED',
          error: 'Xuất ảnh độ phân giải siêu nét 2K Ultra dành cho tài khoản Pro & Lifetime!',
        });
        return;
      }

      const ext = meta.mime === 'image/png' ? 'png' : meta.mime === 'image/jpeg' ? 'jpg' : 'webp';
      const rawName = asString(item.name, 80)
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-zA-Z0-9._-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
      let fileName = `${String(i + 1).padStart(2, '0')}-${rawName || 'photo'}-cashkit.${ext}`;
      while (seenNames.has(fileName)) {
        fileName = `${String(i + 1).padStart(2, '0')}-${rawName || 'photo'}-${Date.now()}.${ext}`;
      }
      seenNames.add(fileName);
      zip.file(fileName, buf, { compression: 'STORE' });
    }

    const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="cashkit-batch-${rawFiles.length}-anh.zip"`
    );
    res.send(zipBuf);
  });

  // ---- Photo Studio Saved Brand Presets (Pro/Lifetime Feature) ----
  router.get('/studio/presets', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM brand_presets WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user!.id) as Array<{ id: number; name: string; config_json: string; created_at: number }>;
    res.json({
      presets: rows.map((r) => ({
        id: r.id,
        name: r.name,
        config: JSON.parse(r.config_json),
        created_at: r.created_at,
      })),
    });
  });

  router.post('/studio/presets', requireAuth, (req: AuthedRequest, res) => {
    if (!req.user!.isPaid) {
      res.status(402).json({
        code: 'PLAN_LIMIT_REACHED',
        error: 'Tính năng lưu Bộ Nhận Diện Thương Hiệu (Brand Preset) dành cho gói Pro / Lifetime!',
      });
      return;
    }
    const body = req.body as { name?: unknown; config?: unknown };
    const cleanName = asString(body.name, 60);
    if (
      !cleanName ||
      !body.config ||
      typeof body.config !== 'object' ||
      Array.isArray(body.config)
    ) {
      res.status(400).json({ error: 'Vui lòng đặt tên preset và cấu hình hợp lệ.' });
      return;
    }
    const serialized = JSON.stringify(body.config);
    if (serialized.length > 16384) {
      res.status(400).json({ error: 'Cấu hình preset quá lớn (tối đa 16KB).' });
      return;
    }
    const ins = db
      .prepare('INSERT INTO brand_presets (user_id, name, config_json, created_at) VALUES (?, ?, ?, ?)')
      .run(req.user!.id, cleanName, serialized, Date.now());
    res.status(201).json({ id: Number(ins.lastInsertRowid), name: cleanName, config: body.config });
  });

  router.delete('/studio/presets/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID preset không hợp lệ.' });
      return;
    }
    const info = db
      .prepare('DELETE FROM brand_presets WHERE id = ? AND user_id = ?')
      .run(id, req.user!.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy preset.' });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
