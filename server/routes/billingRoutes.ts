import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  requireAuth,
  timingSafeStringEqual,
  toSafeUser,
  type AuthedRequest,
  type UserRow,
} from '../auth.ts';
import { getSetting, getSettingsMap } from '../db.ts';
import { buildVietQrUrl, formatTransferMemoForBank, generateCode, getBankByBin } from '../vietqr.ts';

interface CouponRow {
  id: number;
  code: string;
  discount_pct: number;
  max_uses: number;
  used_count: number;
  active: number;
  expires_at: number | null;
}

interface SaasOrderRow {
  id: number;
  order_code: string;
  user_id: number;
  plan_target: 'pro' | 'lifetime';
  base_amount_vnd: number;
  discount_vnd: number;
  final_amount_vnd: number;
  coupon_code: string | null;
  payment_method: string;
  status: 'pending' | 'paid' | 'cancelled';
  webhook_ref: string | null;
  paid_at: number | null;
  created_at: number;
}

interface StoreOrderRow {
  id: number;
  order_code: string;
  store_user_id: number;
  product_id: number;
  amount_vnd: number;
  status: 'pending' | 'paid';
}

interface InvoiceRowMin {
  id: number;
  payment_code: string;
  total_vnd: number;
  status: string;
}

export function validateCouponCode(db: DatabaseSync, rawCode: string | undefined): {
  valid: boolean;
  coupon?: CouponRow;
  error?: string;
} {
  const code = (rawCode || '').trim().toUpperCase();
  if (!code) return { valid: false, error: 'Vui lòng nhập mã giảm giá.' };
  const coupon = db
    .prepare('SELECT * FROM coupons WHERE UPPER(code) = ?')
    .get(code) as unknown as CouponRow | undefined;
  if (!coupon || coupon.active !== 1) {
    return { valid: false, error: 'Mã giảm giá không tồn tại hoặc đã ngừng áp dụng.' };
  }
  if (coupon.expires_at && coupon.expires_at < Date.now()) {
    return { valid: false, error: 'Mã giảm giá đã hết hạn.' };
  }
  if (coupon.used_count >= coupon.max_uses) {
    return { valid: false, error: 'Mã giảm giá đã hết lượt sử dụng.' };
  }
  return { valid: true, coupon };
}

export function settleSaasOrder(
  db: DatabaseSync,
  orderId: number,
  webhookRef = 'MANUAL'
): { settled: boolean; alreadyPaid: boolean; order?: SaasOrderRow; commissionVnd?: number } {
  db.exec('BEGIN IMMEDIATE');
  try {
    const order = db
      .prepare('SELECT * FROM saas_orders WHERE id = ?')
      .get(orderId) as unknown as SaasOrderRow | undefined;
    if (!order) {
      db.exec('ROLLBACK');
      return { settled: false, alreadyPaid: false };
    }
    if (order.status === 'paid') {
      db.exec('COMMIT');
      return { settled: false, alreadyPaid: true, order };
    }

    const now = Date.now();
    db.prepare(
      `UPDATE saas_orders SET status = 'paid', webhook_ref = ?, paid_at = ? WHERE id = ?`
    ).run(webhookRef, now, order.id);

    const user = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(order.user_id) as unknown as UserRow | undefined;

    let commissionVnd = 0;
    if (user) {
      if (order.plan_target === 'lifetime') {
        db.prepare(`UPDATE users SET plan = 'lifetime', plan_expires_at = NULL WHERE id = ?`).run(
          user.id
        );
      } else {
        const baseExp =
          user.plan === 'pro' && user.plan_expires_at && user.plan_expires_at > now
            ? user.plan_expires_at
            : now;
        const nextExp = baseExp + 30 * 24 * 60 * 60 * 1000;
        const nextPlan = user.plan === 'lifetime' ? 'lifetime' : 'pro';
        db.prepare(`UPDATE users SET plan = ?, plan_expires_at = ? WHERE id = ?`).run(
          nextPlan,
          nextPlan === 'lifetime' ? null : nextExp,
          user.id
        );
      }

      if (order.coupon_code) {
        db.prepare(
          'UPDATE coupons SET used_count = used_count + 1 WHERE UPPER(code) = ?'
        ).run(order.coupon_code.toUpperCase());
      }

      // Idempotent 35% (configurable) affiliate commission
      if (user.referred_by_user_id && user.referred_by_user_id !== user.id && order.final_amount_vnd > 0) {
        const pct = Math.max(
          0,
          Math.min(80, Number(getSetting(db, 'affiliate_commission_pct', '35')) || 35)
        );
        commissionVnd = Math.round((order.final_amount_vnd * pct) / 100);
        db.prepare(
          `INSERT OR IGNORE INTO affiliate_commissions
           (referrer_user_id, referred_user_id, saas_order_id, order_amount_vnd, commission_pct, commission_vnd, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'approved', ?)`
        ).run(
          user.referred_by_user_id,
          user.id,
          order.id,
          order.final_amount_vnd,
          pct,
          commissionVnd,
          now
        );
      }
    }

    const updated = db
      .prepare('SELECT * FROM saas_orders WHERE id = ?')
      .get(order.id) as unknown as SaasOrderRow;
    db.exec('COMMIT');
    return { settled: true, alreadyPaid: false, order: updated, commissionVnd };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function settleStoreOrder(
  db: DatabaseSync,
  orderId: number
): { settled: boolean; alreadyPaid: boolean } {
  db.exec('BEGIN IMMEDIATE');
  try {
    const order = db
      .prepare('SELECT * FROM store_orders WHERE id = ?')
      .get(orderId) as unknown as StoreOrderRow | undefined;
    if (!order) {
      db.exec('ROLLBACK');
      return { settled: false, alreadyPaid: false };
    }
    if (order.status === 'paid') {
      db.exec('COMMIT');
      return { settled: false, alreadyPaid: true };
    }
    const now = Date.now();
    db.prepare(`UPDATE store_orders SET status = 'paid', paid_at = ? WHERE id = ?`).run(
      now,
      order.id
    );
    db.prepare('UPDATE store_products SET sales_count = sales_count + 1 WHERE id = ?').run(
      order.product_id
    );
    db.exec('COMMIT');
    return { settled: true, alreadyPaid: false };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export interface NormalizedBankTx {
  description: string;
  amount: number;
  reference: string;
}

export function processBankTransactions(
  db: DatabaseSync,
  txs: NormalizedBankTx[]
): Array<{ type: string; code: string; status: string; amount: number }> {
  const matched: Array<{ type: string; code: string; status: string; amount: number }> = [];

  for (const tx of txs) {
    const desc = (tx.description || '').toUpperCase();
    const amount = Number(tx.amount || 0);
    const ref = tx.reference || `WH-${Date.now()}`;

    // 1. SaaS Upgrade Order (CKP...)
    const saasMatch = desc.match(/CKP[A-Z0-9]{5,14}/);
    if (saasMatch) {
      const code = saasMatch[0];
      const order = db
        .prepare('SELECT * FROM saas_orders WHERE UPPER(order_code) = ?')
        .get(code) as unknown as SaasOrderRow | undefined;
      if (order && amount >= order.final_amount_vnd) {
        const res = settleSaasOrder(db, order.id, ref);
        matched.push({
          type: 'saas_order',
          code,
          status: res.alreadyPaid ? 'already_paid' : 'settled',
          amount,
        });
      }
    }

    // 2. Bio-Store Digital Product Order (CKS...)
    const storeMatch = desc.match(/CKS[A-Z0-9]{5,14}/);
    if (storeMatch) {
      const code = storeMatch[0];
      const order = db
        .prepare('SELECT * FROM store_orders WHERE UPPER(order_code) = ?')
        .get(code) as unknown as StoreOrderRow | undefined;
      if (order && amount >= order.amount_vnd) {
        const res = settleStoreOrder(db, order.id);
        matched.push({
          type: 'store_order',
          code,
          status: res.alreadyPaid ? 'already_paid' : 'settled',
          amount,
        });
      }
    }

    // 3. Smart Invoice Payment (CKI...)
    const invMatch = desc.match(/CKI[A-Z0-9]{5,14}/);
    if (invMatch) {
      const code = invMatch[0];
      const inv = db
        .prepare('SELECT id, payment_code, total_vnd, status FROM invoices WHERE UPPER(payment_code) = ?')
        .get(code) as unknown as InvoiceRowMin | undefined;
      if (inv && amount >= inv.total_vnd) {
        if (inv.status !== 'paid') {
          db.prepare(`UPDATE invoices SET status = 'paid', paid_at = ? WHERE id = ?`).run(
            Date.now(),
            inv.id
          );
          matched.push({ type: 'invoice', code, status: 'settled', amount });
        } else {
          matched.push({ type: 'invoice', code, status: 'already_paid', amount });
        }
      }
    }
  }

  return matched;
}

export function createBillingRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/plans', (_req, res) => {
    const s = getSettingsMap(db);
    const bank = getBankByBin(s.bank_bin || '970415');
    res.json({
      brandName: s.brand_name || 'CashKit Studio',
      announcement: s.site_announcement || '',
      supportFacebook: s.support_facebook || 'https://www.facebook.com/thaihoang30',
      proMonthlyVnd: Number(s.pro_monthly_vnd || 99000),
      lifetimeVnd: Number(s.lifetime_vnd || 499000),
      proMonthlyUsd: Number(s.pro_monthly_usd || 9),
      lifetimeUsd: Number(s.lifetime_usd || 39),
      affiliateCommissionPct: Number(s.affiliate_commission_pct || 35),
      lemonsqueezyProUrl: s.lemonsqueezy_pro_url || '',
      lemonsqueezyLifetimeUrl: s.lemonsqueezy_lifetime_url || '',
      bank: {
        bin: bank.bin,
        shortName: bank.shortName,
        name: bank.name,
        accountNo: s.bank_account_no || '',
        accountName: s.bank_account_name || '',
      },
      demoMode: process.env.DEMO_MODE !== 'false',
    });
  });

  router.post('/billing/validate-coupon', (req, res) => {
    const { code, planTarget } = req.body as { code?: string; planTarget?: 'pro' | 'lifetime' };
    const result = validateCouponCode(db, code);
    if (!result.valid || !result.coupon) {
      res.status(400).json({ error: result.error });
      return;
    }
    const baseAmount =
      planTarget === 'pro'
        ? Number(getSetting(db, 'pro_monthly_vnd', '99000'))
        : Number(getSetting(db, 'lifetime_vnd', '499000'));
    const discountVnd = Math.round((baseAmount * result.coupon.discount_pct) / 100);
    const finalAmountVnd = Math.max(0, baseAmount - discountVnd);

    res.json({
      code: result.coupon.code,
      discountPct: result.coupon.discount_pct,
      baseAmountVnd: baseAmount,
      discountVnd,
      finalAmountVnd,
    });
  });

  router.post('/billing/checkout', requireAuth, (req: AuthedRequest, res) => {
    const { planTarget, couponCode } = req.body as {
      planTarget?: 'pro' | 'lifetime';
      couponCode?: string;
    };
    const target: 'pro' | 'lifetime' = planTarget === 'pro' ? 'pro' : 'lifetime';
    const s = getSettingsMap(db);
    const baseAmount =
      target === 'pro'
        ? Number(s.pro_monthly_vnd || 99000)
        : Number(s.lifetime_vnd || 499000);

    let discountVnd = 0;
    let appliedCoupon: string | null = null;
    if (couponCode && couponCode.trim()) {
      const check = validateCouponCode(db, couponCode);
      if (!check.valid || !check.coupon) {
        res.status(400).json({ error: check.error });
        return;
      }
      discountVnd = Math.round((baseAmount * check.coupon.discount_pct) / 100);
      appliedCoupon = check.coupon.code;
    }

    const finalAmount = Math.max(0, baseAmount - discountVnd);
    let orderCode = generateCode('CKP', 7);
    while (db.prepare('SELECT id FROM saas_orders WHERE order_code = ?').get(orderCode)) {
      orderCode = generateCode('CKP', 7);
    }

    const now = Date.now();
    const ins = db
      .prepare(
        `INSERT INTO saas_orders
         (order_code, user_id, plan_target, base_amount_vnd, discount_vnd, final_amount_vnd, coupon_code, payment_method, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'vietqr', 'pending', ?)`
      )
      .run(orderCode, req.user!.id, target, baseAmount, discountVnd, finalAmount, appliedCoupon, now);
    const orderId = Number(ins.lastInsertRowid);

    // Free 100% coupon -> immediate activation
    if (finalAmount === 0) {
      settleSaasOrder(db, orderId, 'COUPON_100');
    }

    const order = db
      .prepare('SELECT * FROM saas_orders WHERE id = ?')
      .get(orderId) as unknown as SaasOrderRow;
    const bank = getBankByBin(s.bank_bin || '970415');
    const transferMemo = formatTransferMemoForBank(bank.bin, order.order_code);
    const vietQrUrl = buildVietQrUrl({
      bankBin: bank.bin,
      accountNo: s.bank_account_no || '100889091429',
      accountName: s.bank_account_name || 'TRAN THANH CONG',
      amount: order.final_amount_vnd,
      memo: transferMemo,
    });

    res.status(201).json({
      order,
      transferMemo,
      vietQrUrl,
      bank: {
        bin: bank.bin,
        shortName: bank.shortName,
        name: bank.name,
        accountNo: s.bank_account_no || '100889091429',
        accountName: s.bank_account_name || 'TRAN THANH CONG',
      },
    });
  });

  router.get('/billing/orders/:orderCode', requireAuth, (req: AuthedRequest, res) => {
    const code = (req.params.orderCode || '').toUpperCase();
    const order = db
      .prepare('SELECT * FROM saas_orders WHERE UPPER(order_code) = ? AND user_id = ?')
      .get(code, req.user!.id) as unknown as SaasOrderRow | undefined;
    if (!order) {
      res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
      return;
    }
    const freshUser = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(req.user!.id) as unknown as UserRow;
    res.json({ order, user: toSafeUser(freshUser) });
  });

  // Safe local/demo simulator for instant checkout preview (disabled when DEMO_MODE=false)
  router.post('/billing/demo-pay/:orderCode', requireAuth, (req: AuthedRequest, res) => {
    if (process.env.DEMO_MODE === 'false') {
      res.status(403).json({ error: 'Demo payment simulation is disabled in production.' });
      return;
    }
    const code = (req.params.orderCode || '').toUpperCase();
    const order = db
      .prepare('SELECT * FROM saas_orders WHERE UPPER(order_code) = ? AND user_id = ?')
      .get(code, req.user!.id) as unknown as SaasOrderRow | undefined;
    if (!order) {
      res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
      return;
    }
    const result = settleSaasOrder(db, order.id, `DEMO-SIM-${Date.now()}`);
    const freshUser = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(req.user!.id) as unknown as UserRow;
    res.json({
      ok: true,
      order: result.order,
      user: toSafeUser(freshUser),
      commissionVnd: result.commissionVnd || 0,
    });
  });

  // Production SePay & Casso Bank Transfer Webhook Receiver
  router.post('/webhooks/bank', (req, res) => {
    const configuredSecret =
      process.env.SEPAY_WEBHOOK_SECRET?.trim() || getSetting(db, 'webhook_secret', '');

    const authHeader = String(req.headers.authorization || '').trim();
    let incomingSecret = '';
    if (authHeader.toLowerCase().startsWith('apikey ')) {
      incomingSecret = authHeader.slice(7).trim();
    } else if (authHeader.toLowerCase().startsWith('bearer ')) {
      incomingSecret = authHeader.slice(7).trim();
    } else if (req.headers['x-webhook-secret']) {
      incomingSecret = String(req.headers['x-webhook-secret']).trim();
    } else if (req.headers['secure-token']) {
      incomingSecret = String(req.headers['secure-token']).trim();
    }

    if (!configuredSecret || !incomingSecret || !timingSafeStringEqual(incomingSecret, configuredSecret)) {
      res.status(401).json({ error: 'Unauthorized webhook secret' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const txs: NormalizedBankTx[] = [];

    // Casso format: { error: 0, data: [{ description, amount, id, tid }] }
    if (Array.isArray(body.data)) {
      for (const item of body.data as Array<Record<string, unknown>>) {
        const amount = Number(item.amount || 0);
        if (amount > 0) {
          txs.push({
            description: String(item.description || item.content || ''),
            amount,
            reference: String(item.tid || item.id || `CASSO-${Date.now()}`),
          });
        }
      }
    } else {
      // SePay format: { content, transferAmount, transferType: 'in', referenceCode, id }
      const transferType = String(body.transferType || 'in').toLowerCase();
      const amount = Number(body.transferAmount ?? body.amount ?? 0);
      if (transferType === 'in' && amount > 0) {
        txs.push({
          description: String(body.content || body.description || ''),
          amount,
          reference: String(body.referenceCode || body.id || `SEPAY-${Date.now()}`),
        });
      }
    }

    const matched = processBankTransactions(db, txs);
    res.json({ ok: true, processed: txs.length, matched });
  });

  return router;
}
