import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createDatabase, getSetting } from '../server/db.ts';
import { createApp } from '../server/app.ts';

describe('CashKit Studio End-to-End API, Paywall, Webhook & Affiliate Suite', () => {
  const db = createDatabase(':memory:');
  const app = createApp(db);
  let server: Server;
  let baseUrl = '';
  let webhookSecret = '';
  let newUserToken = '';
  let saasOrderCode = '';
  let storeOrderCode = '';

  before(async () => {
    webhookSecret = getSetting(db, 'webhook_secret', '');
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  async function api(
    path: string,
    opts: { method?: string; token?: string; headers?: Record<string, string>; body?: unknown } = {}
  ) {
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      redirect: 'manual',
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text);
    } catch {
      // non-json (e.g. 302 redirect)
    }
    return { status: res.status, headers: res.headers, json, text };
  }

  it('1. Health check, public plans & Bio-Store security (must NOT leak delivery_url)', async () => {
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);

    const plans = await api('/api/plans');
    assert.equal(plans.status, 200);
    assert.equal(plans.json.lifetimeVnd, 499000);
    assert.equal((plans.json.bank as Record<string, unknown>).bin, '970415');
    assert.equal((plans.json.bank as Record<string, unknown>).shortName, 'VietinBank');
    assert.equal((plans.json.bank as Record<string, unknown>).accountNo, '100889091429');
    assert.equal((plans.json.bank as Record<string, unknown>).accountName, 'TRAN THANH CONG');
    assert.equal(plans.json.supportFacebook, 'https://www.facebook.com/thaihoang30');

    const store = await api('/api/public/store/cashkit');
    assert.equal(store.status, 200);
    const products = store.json.products as Array<Record<string, unknown>>;
    assert.ok(products.length >= 3, 'Should have seeded digital products');
    for (const p of products) {
      assert.equal(p.delivery_url, undefined, 'Public store listing MUST NOT expose delivery_url');
      assert.equal(p.delivery_note, undefined, 'Public store listing MUST NOT expose delivery_note');
    }
  });

  it('2. Registers new user with affiliate refCode=CASHKIT attribution', async () => {
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'buyer.test@cashkit.vn',
        password: 'Password123',
        name: 'Người Mua Thử Nghiệm',
        handle: 'buyertest',
        refCode: 'CASHKIT',
      },
    });
    assert.equal(reg.status, 201);
    newUserToken = String(reg.json.token);
    assert.ok(newUserToken.length > 20);
    const user = reg.json.user as Record<string, unknown>;
    assert.equal(user.plan, 'free');
    assert.equal(user.isPaid, false);
    assert.ok(user.referred_by_user_id, 'Should record referrer user id');
  });

  it('3. Enforces Free-tier paywall (402 PLAN_LIMIT_REACHED after 3 invoices & 1 product)', async () => {
    // Create 3 invoices -> all should succeed (201)
    for (let i = 1; i <= 3; i++) {
      const r = await api('/api/invoices', {
        method: 'POST',
        token: newUserToken,
        body: {
          title: `Hóa đơn số ${i}`,
          client_name: `Khách hàng ${i}`,
          items: [{ name: 'Dịch vụ mẫu', qty: 1, unitPrice: 500000 }],
        },
      });
      assert.equal(r.status, 201);
    }

    // 4th invoice MUST hit 402 paywall
    const fourth = await api('/api/invoices', {
      method: 'POST',
      token: newUserToken,
      body: {
        title: 'Hóa đơn thứ 4 vượt giới hạn Free',
        client_name: 'Khách 4',
        items: [{ name: 'Dịch vụ', qty: 1, unitPrice: 100000 }],
      },
    });
    assert.equal(fourth.status, 402);
    assert.equal(fourth.json.code, 'PLAN_LIMIT_REACHED');

    // Store product: 1st succeeds, 2nd hits 402 paywall
    const p1 = await api('/api/store/products', {
      method: 'POST',
      token: newUserToken,
      body: { title: 'Ebook 1', price_vnd: 99000, delivery_url: 'https://example.com/ebook1' },
    });
    assert.equal(p1.status, 201);

    const p2 = await api('/api/store/products', {
      method: 'POST',
      token: newUserToken,
      body: { title: 'Ebook 2', price_vnd: 99000, delivery_url: 'https://example.com/ebook2' },
    });
    assert.equal(p2.status, 402);
    assert.equal(p2.json.code, 'PLAN_LIMIT_REACHED');
  });

  it('4. Validates LAUNCH50 coupon (50% off) & creates VietQR SaaS checkout order', async () => {
    const val = await api('/api/billing/validate-coupon', {
      method: 'POST',
      body: { code: 'LAUNCH50', planTarget: 'lifetime' },
    });
    assert.equal(val.status, 200);
    assert.equal(val.json.discountPct, 50);
    assert.equal(val.json.finalAmountVnd, 249500);

    const checkout = await api('/api/billing/checkout', {
      method: 'POST',
      token: newUserToken,
      body: { planTarget: 'lifetime', couponCode: 'LAUNCH50' },
    });
    assert.equal(checkout.status, 201);
    const order = checkout.json.order as Record<string, unknown>;
    saasOrderCode = String(order.order_code);
    assert.ok(saasOrderCode.startsWith('CKP'));
    assert.equal(order.final_amount_vnd, 249500);
    assert.equal(order.status, 'pending');
    assert.equal(checkout.json.transferMemo, `SEVQR ${saasOrderCode}`);
    assert.ok(String(checkout.json.vietQrUrl).startsWith('https://qr.sepay.vn/img?'));
    assert.ok(String(checkout.json.vietQrUrl).includes('bank=VietinBank'));
    assert.ok(String(checkout.json.vietQrUrl).includes('SEVQR'));

    // Also verify seeded public invoice uses SePay QR + SEVQR transferMemo
    const pubInv = await api('/api/public/invoices/INV-DEMO-01');
    assert.equal(pubInv.status, 200);
    const invObj = pubInv.json.invoice as Record<string, unknown>;
    assert.equal(invObj.transferMemo, 'SEVQR CKIDEMO2026');
    assert.ok(String(invObj.vietQrUrl).startsWith('https://qr.sepay.vn/img?'));
    assert.ok(String(invObj.vietQrUrl).includes('SEVQR'));
  });

  it('5. Rejects bad webhook secret (401), processes SePay webhook idempotently, unlocks plan & credits 35% affiliate commission', async () => {
    // Bad secret -> 401
    const bad = await api('/api/webhooks/bank', {
      method: 'POST',
      headers: { Authorization: 'Apikey wrong-secret' },
      body: { transferType: 'in', transferAmount: 249500, content: `MBVCB ${saasOrderCode}` },
    });
    assert.equal(bad.status, 401);

    // Valid SePay webhook
    const ok = await api('/api/webhooks/bank', {
      method: 'POST',
      headers: { Authorization: `Apikey ${webhookSecret}` },
      body: {
        id: 888001,
        gateway: 'VietinBank',
        transferType: 'in',
        transferAmount: 249500,
        content: `SEVQR ${saasOrderCode} NANG CAP LIFETIME`,
        referenceCode: 'FT2612160001',
      },
    });
    assert.equal(ok.status, 200);
    const matched = ok.json.matched as Array<Record<string, unknown>>;
    assert.equal(matched.length, 1);
    assert.equal(matched[0].status, 'settled');

    // Replay same webhook -> idempotent (already_paid, no double commission)
    const replay = await api('/api/webhooks/bank', {
      method: 'POST',
      headers: { Authorization: `Apikey ${webhookSecret}` },
      body: {
        id: 888001,
        gateway: 'MBBank',
        transferType: 'in',
        transferAmount: 249500,
        content: `MBVCB.99999.${saasOrderCode}`,
      },
    });
    assert.equal(replay.status, 200);
    assert.equal((replay.json.matched as Array<Record<string, unknown>>)[0].status, 'already_paid');

    // User is now lifetime -> 4th invoice succeeds!
    const me = await api('/api/auth/me', { token: newUserToken });
    assert.equal((me.json.user as Record<string, unknown>).plan, 'lifetime');
    assert.equal((me.json.user as Record<string, unknown>).isPaid, true);

    const fourthUnlocked = await api('/api/invoices', {
      method: 'POST',
      token: newUserToken,
      body: {
        title: 'Hóa đơn thứ 4 sau khi lên Lifetime',
        client_name: 'Khách VIP',
        items: [{ name: 'Gói Pro', qty: 1, unitPrice: 2000000 }],
      },
    });
    assert.equal(fourthUnlocked.status, 201);

    // Verify Admin (referrer) received exact 35% of 249500 = 87325 VND
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@cashkit.vn', password: 'Admin@123456' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = String(adminLogin.json.token);

    const aff = await api('/api/affiliate/dashboard', { token: adminToken });
    assert.equal(aff.status, 200);
    const commissions = aff.json.commissions as Array<Record<string, unknown>>;
    const foundComm = commissions.find((c) => c.order_code === saasOrderCode);
    assert.ok(foundComm, 'Referrer should have commission entry for upgraded user');
    assert.equal(foundComm.commission_vnd, Math.round(249500 * 0.35));
    assert.equal(commissions.filter((c) => c.order_code === saasOrderCode).length, 1);
  });

  it('6. Bio-Store digital product checkout hides delivery_url before payment & unlocks after CKS webhook', async () => {
    const store = await api('/api/public/store/cashkit');
    const paidProduct = (store.json.products as Array<{ id: number; price_vnd: number }>).find(
      (p) => p.price_vnd > 0
    );
    assert.ok(paidProduct);

    const checkout = await api('/api/public/store/cashkit/checkout', {
      method: 'POST',
      body: {
        productId: paidProduct.id,
        buyerName: 'Khách Mua Tài Liệu',
        buyerContact: '0911222333',
      },
    });
    assert.equal(checkout.status, 201);
    storeOrderCode = String((checkout.json.order as Record<string, unknown>).order_code);
    assert.ok(storeOrderCode.startsWith('CKS'));
    assert.equal(checkout.json.transferMemo, `SEVQR ${storeOrderCode}`);
    assert.ok(String(checkout.json.vietQrUrl).startsWith('https://qr.sepay.vn/img?'));
    assert.ok(String(checkout.json.vietQrUrl).includes('SEVQR'));
    assert.equal(checkout.json.delivery, null, 'Delivery MUST be null before payment');

    // Poll before payment -> still null & download endpoint MUST return 402
    const beforePay = await api(`/api/public/store-orders/${storeOrderCode}`);
    assert.equal(beforePay.status, 200);
    assert.equal(beforePay.json.delivery, null);
    const blockedDl = await api(`/api/public/store-orders/${storeOrderCode}/download`);
    assert.equal(blockedDl.status, 402);

    // Fire SePay webhook for CKS order
    const wh = await api('/api/webhooks/bank', {
      method: 'POST',
      headers: { Authorization: `Apikey ${webhookSecret}` },
      body: {
        transferType: 'in',
        transferAmount: paidProduct.price_vnd,
        content: `SEVQR ${storeOrderCode}`,
      },
    });
    assert.equal(wh.status, 200);
    assert.equal((wh.json.matched as Array<Record<string, unknown>>)[0].type, 'store_order');

    // Poll after payment -> delivery unlocked & downloadable file streams cleanly!
    const afterPay = await api(`/api/public/store-orders/${storeOrderCode}`);
    assert.equal(afterPay.status, 200);
    const delivery = afterPay.json.delivery as { url: string; note: string };
    assert.ok(delivery && delivery.url.includes(`/api/public/store-orders/${storeOrderCode}/download`));

    const realDl = await api(delivery.url);
    assert.equal(realDl.status, 200);
    assert.ok((realDl.headers.get('content-disposition') || '').includes('attachment; filename="CashKit-'));
    assert.ok(realDl.text.includes('<!doctype html>'));
  });

  it('7. Short link /r/:code redirects 302 and increments click analytics', async () => {
    const beforeLink = db
      .prepare('SELECT clicks_count FROM short_links WHERE code = ?')
      .get('sepay-vietqr') as { clicks_count: number };

    const redir = await api('/r/sepay-vietqr');
    assert.equal(redir.status, 302);
    assert.equal(redir.headers.get('location'), 'https://sepay.vn');

    const afterLink = db
      .prepare('SELECT clicks_count FROM short_links WHERE code = ?')
      .get('sepay-vietqr') as { clicks_count: number };
    assert.equal(afterLink.clicks_count, beforeLink.clicks_count + 1);
  });

  it('8. Copywriter generates 3 structured conversion variants cleanly', async () => {
    const gen = await api('/api/copy/generate', {
      method: 'POST',
      token: newUserToken,
      body: {
        productName: 'Bàn Phím Cơ Không Dây Custom',
        audience: 'Lập trình viên & game thủ',
        benefit: 'Gõ cực êm, pin 60 ngày',
        offer: 'Giảm 30% + Tặng kê tay gỗ',
        framework: 'shopee_seo',
        language: 'vi',
      },
    });
    assert.equal(gen.status, 201);
    const result = gen.json.result as { engine: string; variants: Array<Record<string, unknown>> };
    assert.equal(result.engine, 'builtin');
    assert.equal(result.variants.length, 3);
  });
});
