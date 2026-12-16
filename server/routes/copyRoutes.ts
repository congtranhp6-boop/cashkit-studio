import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth, type AuthedRequest } from '../auth.ts';
import { getSetting } from '../db.ts';
import { generateMarketingCopy, type CopyFramework } from '../copyEngine.ts';

const FREE_DAILY_COPY_LIMIT = 5;

export function createCopyAndStudioRouter(db: DatabaseSync): Router {
  const router = Router();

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

  router.post('/copy/generate', requireAuth, async (req: AuthedRequest, res) => {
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

    const body = req.body as {
      productName?: string;
      audience?: string;
      benefit?: string;
      offer?: string;
      framework?: CopyFramework;
      language?: 'vi' | 'en';
    };

    const productName = (body.productName || '').trim();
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
      audience: body.audience || '',
      benefit: body.benefit || '',
      offer: body.offer || '',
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
    const { name, config } = req.body as { name?: string; config?: Record<string, unknown> };
    if (!name?.trim() || !config) {
      res.status(400).json({ error: 'Vui lòng đặt tên preset.' });
      return;
    }
    const ins = db
      .prepare('INSERT INTO brand_presets (user_id, name, config_json, created_at) VALUES (?, ?, ?, ?)')
      .run(req.user!.id, name.trim().slice(0, 60), JSON.stringify(config), Date.now());
    res.status(201).json({ id: Number(ins.lastInsertRowid), name: name.trim(), config });
  });

  router.delete('/studio/presets/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    db.prepare('DELETE FROM brand_presets WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    res.json({ ok: true });
  });

  return router;
}
