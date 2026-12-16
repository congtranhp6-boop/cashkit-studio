import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAdmin, type AuthedRequest } from '../auth.ts';
import { getSettingsMap, setSetting } from '../db.ts';
import { asString } from '../security.ts';
import { processBankTransactions, settleSaasOrder } from './billingRoutes.ts';

export function createAdminRouter(db: DatabaseSync): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get('/overview', (_req: AuthedRequest, res) => {
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

    const revTotal = (
      db
        .prepare(`SELECT COALESCE(SUM(final_amount_vnd), 0) as s FROM saas_orders WHERE status = 'paid'`)
        .get() as { s: number }
    ).s;

    const rev30d = (
      db
        .prepare(
          `SELECT COALESCE(SUM(final_amount_vnd), 0) as s FROM saas_orders WHERE status = 'paid' AND paid_at > ?`
        )
        .get(thirtyDaysAgo) as { s: number }
    ).s;

    const storeGmv = (
      db
        .prepare(`SELECT COALESCE(SUM(amount_vnd), 0) as s FROM store_orders WHERE status = 'paid'`)
        .get() as { s: number }
    ).s;

    const userStats = db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN plan = 'free' AND role != 'admin' THEN 1 ELSE 0 END) as freeCount,
          SUM(CASE WHEN plan = 'pro' THEN 1 ELSE 0 END) as proCount,
          SUM(CASE WHEN plan = 'lifetime' OR role = 'admin' THEN 1 ELSE 0 END) as lifetimeCount
         FROM users`
      )
      .get() as { total: number; freeCount: number; proCount: number; lifetimeCount: number };

    const pendingOrdersCount = (
      db.prepare(`SELECT COUNT(*) as c FROM saas_orders WHERE status = 'pending'`).get() as { c: number }
    ).c;

    const totalClicks = (
      db.prepare('SELECT COALESCE(SUM(clicks_count), 0) as c FROM short_links').get() as { c: number }
    ).c;

    const orders = db
      .prepare(
        `SELECT o.*, u.name as user_name, u.email as user_email
         FROM saas_orders o
         LEFT JOIN users u ON u.id = o.user_id
         ORDER BY o.created_at DESC
         LIMIT 50`
      )
      .all();

    const users = db
      .prepare(
        `SELECT id, email, name, handle, role, plan, plan_expires_at, ref_code, referral_clicks, created_at
         FROM users
         ORDER BY created_at DESC
         LIMIT 100`
      )
      .all();

    const coupons = db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all();

    const payouts = db
      .prepare(
        `SELECT p.*, u.name as user_name, u.email as user_email
         FROM affiliate_payouts p
         LEFT JOIN users u ON u.id = p.user_id
         ORDER BY p.created_at DESC
         LIMIT 50`
      )
      .all();

    const rawSettings = getSettingsMap(db);
    const settings = {
      ...rawSettings,
      gemini_api_key_set: Boolean(rawSettings.gemini_api_key?.trim()),
      gemini_api_key: rawSettings.gemini_api_key ? '••••••••' + rawSettings.gemini_api_key.slice(-4) : '',
    };
    delete (settings as Record<string, unknown>).jwt_secret;

    res.json({
      kpis: {
        revTotalVnd: revTotal,
        rev30dVnd: rev30d,
        storeGmvVnd: storeGmv,
        pendingOrdersCount,
        totalClicks,
        ...userStats,
      },
      orders,
      users,
      coupons,
      payouts,
      settings,
      demoMode: process.env.DEMO_MODE !== 'false',
    });
  });

  router.put('/settings', (req, res) => {
    const allowedKeys = [
      'brand_name',
      'bank_bin',
      'bank_account_no',
      'bank_account_name',
      'support_facebook',
      'pro_monthly_vnd',
      'lifetime_vnd',
      'pro_monthly_usd',
      'lifetime_usd',
      'affiliate_commission_pct',
      'webhook_secret',
      'lemonsqueezy_pro_url',
      'lemonsqueezy_lifetime_url',
      'site_announcement',
      'gemini_api_key',
    ];
    const body = req.body as Record<string, unknown>;
    for (const key of allowedKeys) {
      if (body[key] === undefined) continue;
      const val = String(body[key]).trim();
      // Do not overwrite masked gemini key placeholder
      if (key === 'gemini_api_key' && val.startsWith('••••')) continue;
      setSetting(db, key, val);
    }
    res.json({ ok: true });
  });

  router.post('/orders/:id/approve', (req, res) => {
    const id = Number(req.params.id);
    const result = settleSaasOrder(db, id, `ADMIN-MANUAL-${Date.now()}`);
    if (!result.settled && !result.alreadyPaid) {
      res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
      return;
    }
    res.json({ ok: true, ...result });
  });

  router.post('/simulate-webhook', (req, res) => {
    const { orderCode, amount } = req.body as { orderCode?: unknown; amount?: unknown };
    const cleanCode = asString(orderCode, 40).toUpperCase().replace(/^SEVQR\s+/, '');
    if (!cleanCode) {
      res.status(400).json({ error: 'Vui lòng nhập mã đơn hàng (CKP..., CKS... hoặc CKI...).' });
      return;
    }

    let resolvedAmount = Number(amount || 0);
    if (resolvedAmount <= 0) {
      const saas = db
        .prepare('SELECT final_amount_vnd FROM saas_orders WHERE UPPER(order_code) = ?')
        .get(cleanCode) as { final_amount_vnd: number } | undefined;
      const store = db
        .prepare('SELECT amount_vnd FROM store_orders WHERE UPPER(order_code) = ?')
        .get(cleanCode) as { amount_vnd: number } | undefined;
      const inv = db
        .prepare('SELECT total_vnd FROM invoices WHERE UPPER(payment_code) = ?')
        .get(cleanCode) as { total_vnd: number } | undefined;
      resolvedAmount = saas?.final_amount_vnd ?? store?.amount_vnd ?? inv?.total_vnd ?? 0;
    }

    if (resolvedAmount <= 0) {
      res.status(404).json({ error: `Không tìm thấy giao dịch phù hợp với mã ${cleanCode}.` });
      return;
    }

    const matched = processBankTransactions(db, [
      {
        description: `SEVQR ${cleanCode} THANH TOAN`,
        amount: resolvedAmount,
        reference: `SEPAY-SIM-${Date.now()}`,
      },
    ]);
    res.json({ ok: true, simulatedAmount: resolvedAmount, matched });
  });

  router.post('/coupons', (req, res) => {
    const { code, discount_pct, max_uses } = req.body as {
      code?: unknown;
      discount_pct?: unknown;
      max_uses?: unknown;
    };
    const cleanCode = asString(code, 32).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const pct = Math.max(1, Math.min(100, Math.round(Number(discount_pct) || 20)));
    const maxUses = Math.max(1, Math.round(Number(max_uses) || 100));
    if (cleanCode.length < 3) {
      res.status(400).json({ error: 'Mã giảm giá tối thiểu 3 ký tự (A-Z, 0-9).' });
      return;
    }
    try {
      const ins = db
        .prepare(
          `INSERT INTO coupons (code, discount_pct, max_uses, used_count, active, created_at)
           VALUES (?, ?, ?, 0, 1, ?)`
        )
        .run(cleanCode, pct, maxUses, Date.now());
      const coupon = db.prepare('SELECT * FROM coupons WHERE id = ?').get(Number(ins.lastInsertRowid));
      res.status(201).json({ coupon });
    } catch {
      res.status(409).json({ error: 'Mã giảm giá này đã tồn tại.' });
    }
  });

  router.patch('/coupons/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID mã giảm giá không hợp lệ.' });
      return;
    }
    const { active } = req.body as { active?: number | boolean };
    const info = db.prepare('UPDATE coupons SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy mã giảm giá.' });
      return;
    }
    res.json({ ok: true });
  });

  router.put('/users/:id/plan', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID người dùng không hợp lệ.' });
      return;
    }
    const { plan } = req.body as { plan?: 'free' | 'pro' | 'lifetime' };
    if (!plan || !['free', 'pro', 'lifetime'].includes(plan)) {
      res.status(400).json({ error: 'Gói không hợp lệ.' });
      return;
    }
    const expires = plan === 'pro' ? Date.now() + 30 * 24 * 60 * 60 * 1000 : null;
    const info = db
      .prepare('UPDATE users SET plan = ?, plan_expires_at = ? WHERE id = ?')
      .run(plan, expires, id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy người dùng.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/payouts/:id/process', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID yêu cầu rút tiền không hợp lệ.' });
      return;
    }
    const { status, note } = req.body as { status?: 'paid' | 'rejected'; note?: unknown };
    if (!status || !['paid', 'rejected'].includes(status)) {
      res.status(400).json({ error: 'Trạng thái không hợp lệ.' });
      return;
    }
    const info = db
      .prepare('UPDATE affiliate_payouts SET status = ?, note = ?, processed_at = ? WHERE id = ?')
      .run(status, asString(note, 250), Date.now(), id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy yêu cầu rút tiền.' });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
