import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth, type AuthedRequest } from '../auth.ts';
import { getSetting } from '../db.ts';
import { asString, createRateLimiter } from '../security.ts';

const MIN_PAYOUT_VND = 200000;

export function createAffiliateRouter(db: DatabaseSync): Router {
  const router = Router();

  const refClickLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 15,
    keyPrefix: 'pub_ref_click',
    message: 'Quá nhiều yêu cầu ghi nhận lượt click, vui lòng thử lại sau.',
  });

  // Public click attribution when a visitor opens /?ref=CODE
  router.post('/public/ref-click', refClickLimiter, (req, res) => {
    const { refCode } = req.body as { refCode?: unknown };
    const clean = asString(refCode, 24).toUpperCase();
    if (!clean) {
      res.json({ ok: false });
      return;
    }
    const info = db
      .prepare('UPDATE users SET referral_clicks = referral_clicks + 1 WHERE UPPER(ref_code) = ?')
      .run(clean);
    res.json({ ok: info.changes > 0 });
  });

  router.get('/affiliate/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const commissionPct = Number(getSetting(db, 'affiliate_commission_pct', '35')) || 35;

    const referredCount = (
      db.prepare('SELECT COUNT(*) as c FROM users WHERE referred_by_user_id = ?').get(uid) as {
        c: number;
      }
    ).c;

    const commRows = db
      .prepare(
        `SELECT c.*, u.name as referred_name, u.email as referred_email, o.order_code, o.plan_target
         FROM affiliate_commissions c
         LEFT JOIN users u ON u.id = c.referred_user_id
         LEFT JOIN saas_orders o ON o.id = c.saas_order_id
         WHERE c.referrer_user_id = ?
         ORDER BY c.created_at DESC`
      )
      .all(uid) as Array<{
      id: number;
      commission_vnd: number;
      order_amount_vnd: number;
      commission_pct: number;
      referred_name: string;
      referred_email: string;
      order_code: string;
      plan_target: string;
      status: string;
      created_at: number;
    }>;

    const payouts = db
      .prepare('SELECT * FROM affiliate_payouts WHERE user_id = ? ORDER BY created_at DESC')
      .all(uid) as Array<{
      id: number;
      amount_vnd: number;
      bank_bin: string;
      bank_account_no: string;
      bank_account_name: string;
      status: 'pending' | 'paid' | 'rejected';
      note: string;
      processed_at: number | null;
      created_at: number;
    }>;

    const totalEarnedVnd = commRows.reduce((s, r) => s + r.commission_vnd, 0);
    const paidOutVnd = payouts
      .filter((p) => p.status === 'paid')
      .reduce((s, p) => s + p.amount_vnd, 0);
    const pendingPayoutVnd = payouts
      .filter((p) => p.status === 'pending')
      .reduce((s, p) => s + p.amount_vnd, 0);
    const availableBalanceVnd = Math.max(0, totalEarnedVnd - paidOutVnd - pendingPayoutVnd);

    res.json({
      refCode: req.user!.ref_code,
      commissionPct,
      minPayoutVnd: MIN_PAYOUT_VND,
      clicks: req.user!.referral_clicks,
      referredUsers: referredCount,
      paidConversions: commRows.length,
      totalEarnedVnd,
      paidOutVnd,
      pendingPayoutVnd,
      availableBalanceVnd,
      commissions: commRows,
      payouts,
    });
  });

  router.post('/affiliate/payouts', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const { amount_vnd, bank_bin, bank_account_no, bank_account_name } = req.body as {
      amount_vnd?: number;
      bank_bin?: string;
      bank_account_no?: string;
      bank_account_name?: string;
    };

    const totalEarned = (
      db
        .prepare(
          'SELECT COALESCE(SUM(commission_vnd), 0) as s FROM affiliate_commissions WHERE referrer_user_id = ?'
        )
        .get(uid) as { s: number }
    ).s;

    const lockedPayouts = (
      db
        .prepare(
          `SELECT COALESCE(SUM(amount_vnd), 0) as s FROM affiliate_payouts
           WHERE user_id = ? AND status IN ('pending', 'paid')`
        )
        .get(uid) as { s: number }
    ).s;

    const available = Math.max(0, totalEarned - lockedPayouts);
    const amount = Math.round(Number(amount_vnd) || available);

    if (amount < MIN_PAYOUT_VND) {
      res
        .status(400)
        .json({ error: `Số dư rút tối thiểu là ${MIN_PAYOUT_VND.toLocaleString('vi-VN')}đ.` });
      return;
    }
    if (amount > available) {
      res.status(400).json({ error: 'Số tiền yêu cầu vượt quá số dư khả dụng.' });
      return;
    }
    const cleanAcc = asString(bank_account_no, 32) || req.user!.bank_account_no || '';
    const cleanName = (asString(bank_account_name, 80) || req.user!.bank_account_name || '').toUpperCase();
    const cleanBin = asString(bank_bin, 16) || req.user!.bank_bin || '970415';

    if (!cleanAcc || !cleanName) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ số tài khoản và tên chủ tài khoản nhận tiền.' });
      return;
    }

    const ins = db
      .prepare(
        `INSERT INTO affiliate_payouts (user_id, amount_vnd, bank_bin, bank_account_no, bank_account_name, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(uid, amount, cleanBin, cleanAcc, cleanName, Date.now());

    const payout = db.prepare('SELECT * FROM affiliate_payouts WHERE id = ?').get(Number(ins.lastInsertRowid));
    res.status(201).json({ payout });
  });

  return router;
}
