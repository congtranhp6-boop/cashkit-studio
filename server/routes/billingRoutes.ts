import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  isPaidPlan,
  requireAuth,
  timingSafeStringEqual,
  toSafeUser,
  type AuthedRequest,
  type UserRow,
} from '../auth.ts';
import { getSetting, getSettingsMap } from '../db.ts';
import { asString, createRateLimiter, getClientIp, isDemoMode } from '../security.ts';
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

export function validateCouponCode(
  db: DatabaseSync,
  rawCode: unknown,
  userId?: number
): {
  valid: boolean;
  coupon?: CouponRow;
  error?: string;
} {
  const code = asString(rawCode, 40).toUpperCase();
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
  if (userId) {
    const alreadyUsed = db
      .prepare(
        `SELECT id FROM saas_orders
         WHERE user_id = ? AND UPPER(coupon_code) = ? AND status = 'paid'
         LIMIT 1`
      )
      .get(userId, code);
    if (alreadyUsed) {
      return { valid: false, error: 'Mỗi tài khoản chỉ được sử dụng mã giảm giá này 1 lần.' };
    }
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
    if (order.status === 'cancelled') {
      db.exec('ROLLBACK');
      return { settled: false, alreadyPaid: false };
    }

    if (order.coupon_code) {
      const upperCoupon = order.coupon_code.toUpperCase();
      const priorRedemption = db
        .prepare(
          `SELECT id FROM saas_orders
           WHERE user_id = ? AND UPPER(coupon_code) = ? AND status = 'paid' AND id != ?
           LIMIT 1`
        )
        .get(order.user_id, upperCoupon, order.id);
      if (priorRedemption) {
        db.exec('ROLLBACK');
        return { settled: false, alreadyPaid: false };
      }
      const couponUpdate = db
        .prepare(
          'UPDATE coupons SET used_count = used_count + 1 WHERE UPPER(code) = ? AND active = 1 AND used_count < max_uses'
        )
        .run(upperCoupon);
      if (couponUpdate.changes === 0) {
        db.exec('ROLLBACK');
        return { settled: false, alreadyPaid: false };
      }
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

      if (order.final_amount_vnd > 0) {
        db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
      }

      // Idempotent 35% (configurable) affiliate commission with anti-self-referral & partner eligibility guards
      if (user.referred_by_user_id && user.referred_by_user_id !== user.id && order.final_amount_vnd > 0) {
        const referrer = db
          .prepare(
            `SELECT id, role, plan, plan_expires_at, email_verified, canonical_email,
                    registered_ip_hash, registered_subnet_hash, device_id_hash, bank_account_no
             FROM users WHERE id = ?`
          )
          .get(user.referred_by_user_id) as
          | {
              id: number;
              role: 'user' | 'admin';
              plan: 'free' | 'pro' | 'lifetime';
              plan_expires_at: number | null;
              email_verified: number;
              canonical_email: string;
              registered_ip_hash: string;
              registered_subnet_hash: string;
              device_id_hash: string;
              bank_account_no: string;
            }
          | undefined;

        const eligiblePartner = Boolean(
          referrer && (isPaidPlan(referrer) || referrer.email_verified === 1)
        );
        const sameCanonical =
          Boolean(referrer?.canonical_email) &&
          Boolean(user.canonical_email) &&
          referrer!.canonical_email === user.canonical_email;
        const sameIp =
          Boolean(referrer?.registered_ip_hash) &&
          Boolean(user.registered_ip_hash) &&
          referrer!.registered_ip_hash === user.registered_ip_hash;
        const sameSubnet =
          Boolean(referrer?.registered_subnet_hash) &&
          Boolean(user.registered_subnet_hash) &&
          referrer!.registered_subnet_hash === user.registered_subnet_hash;
        const sameDevice =
          Boolean(referrer?.device_id_hash) &&
          Boolean(user.device_id_hash) &&
          referrer!.device_id_hash === user.device_id_hash;
        const sameBank =
          Boolean(referrer?.bank_account_no?.trim()) &&
          Boolean(user.bank_account_no?.trim()) &&
          referrer!.bank_account_no.trim() === user.bank_account_no.trim();

        if (eligiblePartner && !sameCanonical && !sameIp && !sameSubnet && !sameDevice && !sameBank) {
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
          db.prepare(
            `UPDATE invoices SET status = 'paid', paid_source = 'webhook', paid_at = ? WHERE id = ?`
          ).run(Date.now(), inv.id);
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

  const couponLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 12,
    keyPrefix: 'bill_coupon',
    keyFn: (req) => {
      const uid = (req as AuthedRequest).user?.id;
      return uid ? `u:${uid}` : `ip:${getClientIp(req)}`;
    },
    message: 'Bạn kiểm tra mã giảm giá quá nhiều lần, vui lòng thử lại sau ít phút.',
  });

  const checkoutLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 10,
    keyPrefix: 'bill_checkout',
    keyFn: (req) => {
      const uid = (req as AuthedRequest).user?.id;
      return uid ? `u:${uid}` : `ip:${getClientIp(req)}`;
    },
    message: 'Bạn tạo đơn nâng cấp quá nhanh, vui lòng thử lại sau ít phút.',
  });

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
      demoMode: isDemoMode(),
    });
  });

  router.post('/billing/validate-coupon', couponLimiter, (req: AuthedRequest, res) => {
    const { code, planTarget } = req.body as { code?: unknown; planTarget?: unknown };
    const result = validateCouponCode(db, code, req.user?.id);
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

  router.post('/billing/checkout', requireAuth, checkoutLimiter, (req: AuthedRequest, res) => {
    const body = req.body as { planTarget?: unknown; couponCode?: unknown };
    if (
      body.planTarget !== undefined &&
      body.planTarget !== 'pro' &&
      body.planTarget !== 'lifetime'
    ) {
      res.status(400).json({ error: 'Gói nâng cấp không hợp lệ.' });
      return;
    }
    const target: 'pro' | 'lifetime' = body.planTarget === 'pro' ? 'pro' : 'lifetime';

    if (req.user!.plan === 'lifetime' && target === 'lifetime') {
      res.status(400).json({ error: 'Tài khoản của bạn đã sở hữu gói Founder Lifetime vĩnh viễn.' });
      return;
    }

    const s = getSettingsMap(db);
    const baseAmount =
      target === 'pro'
        ? Number(s.pro_monthly_vnd || 99000)
        : Number(s.lifetime_vnd || 499000);

    let discountVnd = 0;
    let appliedCoupon: string | null = null;
    const rawCoupon = asString(body.couponCode, 40);
    if (rawCoupon) {
      const check = validateCouponCode(db, rawCoupon, req.user!.id);
      if (!check.valid || !check.coupon) {
        res.status(400).json({ error: check.error });
        return;
      }
      discountVnd = Math.round((baseAmount * check.coupon.discount_pct) / 100);
      appliedCoupon = check.coupon.code;
    }

    const finalAmount = Math.max(0, baseAmount - discountVnd);
    const now = Date.now();
    const bank = getBankByBin(s.bank_bin || '970415');

    const formatCheckoutResponse = (orderRow: SaasOrderRow, reusedPending = false) => {
      const transferMemo = formatTransferMemoForBank(bank.bin, orderRow.order_code);
      const vietQrUrl = buildVietQrUrl({
        bankBin: bank.bin,
        accountNo: s.bank_account_no || '100889091429',
        accountName: s.bank_account_name || 'TRAN THANH CONG',
        amount: orderRow.final_amount_vnd,
        memo: transferMemo,
      });
      return {
        order: orderRow,
        transferMemo,
        vietQrUrl,
        reusedPending,
        bank: {
          bin: bank.bin,
          shortName: bank.shortName,
          name: bank.name,
          accountNo: s.bank_account_no || '100889091429',
          accountName: s.bank_account_name || 'TRAN THANH CONG',
        },
      };
    };

    // Idempotent reuse of an unexpired matching pending order (prevents unlimited pending coupon orders)
    const existingPending = db
      .prepare(
        `SELECT * FROM saas_orders
         WHERE user_id = ?
           AND status = 'pending'
           AND plan_target = ?
           AND UPPER(COALESCE(coupon_code, '')) = UPPER(?)
           AND created_at > ?
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(req.user!.id, target, appliedCoupon || '', now - 15 * 60 * 1000) as unknown as
      | SaasOrderRow
      | undefined;

    if (existingPending && existingPending.final_amount_vnd === finalAmount) {
      res.status(200).json(formatCheckoutResponse(existingPending, true));
      return;
    }

    let orderCode = generateCode('CKP', 7);
    while (db.prepare('SELECT id FROM saas_orders WHERE order_code = ?').get(orderCode)) {
      orderCode = generateCode('CKP', 7);
    }

    let orderId = 0;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE saas_orders SET status = 'cancelled' WHERE user_id = ? AND status = 'pending'`
      ).run(req.user!.id);

      const ins = db
        .prepare(
          `INSERT INTO saas_orders
           (order_code, user_id, plan_target, base_amount_vnd, discount_vnd, final_amount_vnd, coupon_code, payment_method, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'vietqr', 'pending', ?)`
        )
        .run(orderCode, req.user!.id, target, baseAmount, discountVnd, finalAmount, appliedCoupon, now);
      orderId = Number(ins.lastInsertRowid);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    // Free 100% coupon -> immediate activation
    if (finalAmount === 0) {
      settleSaasOrder(db, orderId, 'COUPON_100');
    }

    const order = db
      .prepare('SELECT * FROM saas_orders WHERE id = ?')
      .get(orderId) as unknown as SaasOrderRow;

    res.status(201).json(formatCheckoutResponse(order, false));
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

  // Safe local/demo simulator for instant checkout preview (disabled unless DEMO_MODE=true)
  router.post('/billing/demo-pay/:orderCode', requireAuth, (req: AuthedRequest, res) => {
    if (!isDemoMode()) {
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
