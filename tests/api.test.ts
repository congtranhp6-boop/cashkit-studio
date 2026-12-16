import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createDatabase, getSetting } from '../server/db.ts';
import { createApp } from '../server/app.ts';

function extractSessionToken(headers: Headers): string {
  const cookieHeader = headers.get('set-cookie') || '';
  const match = cookieHeader.match(/cashkit_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

describe('CashKit Studio End-to-End API, Paywall, Webhook, Affiliate & Security Suite', () => {
  const db = createDatabase(':memory:');
  const app = createApp(db);
  let server: Server;
  let baseUrl = '';
  let webhookSecret = '';
  let newUserToken = '';
  let adminToken = '';
  let userAToken = '';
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
    opts: {
      method?: string;
      token?: string;
      headers?: Record<string, string>;
      body?: unknown;
      rawBody?: string;
    } = {}
  ) {
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined || opts.rawBody !== undefined) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method || 'GET',
      headers,
      body:
        opts.rawBody !== undefined
          ? opts.rawBody
          : opts.body !== undefined
          ? JSON.stringify(opts.body)
          : undefined,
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

  it('2. Registers new user with affiliate refCode=CASHKIT attribution & HttpOnly session cookie (no JSON token leak)', async () => {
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
    assert.equal(reg.json.token, undefined, 'JWT MUST NOT be leaked in JSON body');
    newUserToken = extractSessionToken(reg.headers);
    assert.ok(newUserToken.length > 20, 'Should issue HttpOnly cashkit_session cookie');
    const user = reg.json.user as Record<string, unknown>;
    assert.equal(user.plan, 'free');
    assert.equal(user.isPaid, false);
    assert.ok(user.referred_by_user_id, 'Should record referrer user id');
  });

  it('3. Enforces Free-tier paywall (402 PLAN_LIMIT_REACHED after 3 invoices & 1 product)', async () => {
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
      token: newUserToken,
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

    const pubInv = await api('/api/public/invoices/INV-DEMO-01');
    assert.equal(pubInv.status, 200);
    const invObj = pubInv.json.invoice as Record<string, unknown>;
    assert.equal(invObj.transferMemo, 'SEVQR CKIDEMO2026');
    assert.ok(String(invObj.vietQrUrl).startsWith('https://qr.sepay.vn/img?'));
    assert.ok(String(invObj.vietQrUrl).includes('SEVQR'));
  });

  it('5. Rejects bad webhook secret (401), processes SePay webhook idempotently, unlocks plan & credits 35% affiliate commission', async () => {
    const bad = await api('/api/webhooks/bank', {
      method: 'POST',
      headers: { Authorization: 'Apikey wrong-secret' },
      body: { transferType: 'in', transferAmount: 249500, content: `MBVCB ${saasOrderCode}` },
    });
    assert.equal(bad.status, 401);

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

    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@cashkit.vn', password: 'Admin@123456' },
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.json.token, undefined, 'Login MUST NOT leak JWT in JSON body');
    adminToken = extractSessionToken(adminLogin.headers);
    assert.ok(adminToken.length > 20);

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

    const beforePay = await api(`/api/public/store-orders/${storeOrderCode}`);
    assert.equal(beforePay.status, 200);
    assert.equal(beforePay.json.delivery, null);
    const blockedDl = await api(`/api/public/store-orders/${storeOrderCode}/download`);
    assert.equal(blockedDl.status, 402);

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

  it('9. Security headers & malformed / type-confusion fuzz payloads never return 500', async () => {
    const health = await api('/api/health');
    assert.ok(health.headers.get('content-security-policy')?.includes("default-src 'self'"));
    assert.ok(health.headers.get('strict-transport-security')?.includes('max-age=31536000'));
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

    const badJson = await api('/api/auth/login', { method: 'POST', rawBody: '{broken-json' });
    assert.equal(badJson.status, 400);

    const arrLogin = await api('/api/auth/login', { method: 'POST', body: [1, 2, 3] });
    assert.equal(arrLogin.status, 400);

    const arrReg = await api('/api/auth/register', { method: 'POST', body: [1, 2, 3] });
    assert.equal(arrReg.status, 400);

    const fuzzLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: ['a@b.com'], password: 12345678 },
    });
    assert.equal(fuzzLogin.status, 400);

    const fuzzReg = await api('/api/auth/register', {
      method: 'POST',
      body: { email: { nested: true }, password: ['Pass1234'], name: 9999 },
    });
    assert.equal(fuzzReg.status, 400);

    const longPwLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'nonexistent.fuzz@cashkit.vn', password: 'A'.repeat(500) + '1' },
    });
    assert.equal(longPwLogin.status, 401);

    const longPwReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'longpw@cashkit.vn',
        password: 'A'.repeat(500) + '1',
        name: 'Long Password',
      },
    });
    assert.equal(longPwReg.status, 400);
  });

  it('10. Blocks disposable emails, weak passwords & reserved handle takeover (admin/support)', async () => {
    const mailinator = await api('/api/auth/register', {
      method: 'POST',
      body: { email: 'spam@mailinator.com', password: 'Password123', name: 'Spammer' },
    });
    assert.equal(mailinator.status, 400);

    const shortPw = await api('/api/auth/register', {
      method: 'POST',
      body: { email: 'weak1@cashkit.vn', password: '123456', name: 'Weak One' },
    });
    assert.equal(shortPw.status, 400);

    const lettersOnly = await api('/api/auth/register', {
      method: 'POST',
      body: { email: 'weak2@cashkit.vn', password: 'onlyletters', name: 'Weak Two' },
    });
    assert.equal(lettersOnly.status, 400);

    const reservedReg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'impostor@cashkit.vn',
        password: 'Password123',
        name: 'Fake Admin',
        handle: 'admin',
      },
    });
    assert.equal(reservedReg.status, 400);

    const takeAdmin = await api('/api/store/profile', {
      method: 'PUT',
      token: newUserToken,
      body: { handle: 'admin' },
    });
    assert.equal(takeAdmin.status, 400);

    const takeSupport = await api('/api/store/profile', {
      method: 'PUT',
      token: newUserToken,
      body: { handle: 'support' },
    });
    assert.equal(takeSupport.status, 400);
  });

  it('11. Fixes Store GET routes (200 for normal users), unknown API 404 (not 403), and keeps /api/admin locked (403/200)', async () => {
    for (const path of [
      '/api/store/profile',
      '/api/store/products',
      '/api/store/links',
      '/api/store/orders',
      '/api/store/leads',
    ]) {
      const r = await api(path, { token: newUserToken });
      assert.equal(r.status, 200, `${path} MUST return 200 for authenticated user`);
    }

    const unknown = await api('/api/unknown-route-check', { token: newUserToken });
    assert.equal(unknown.status, 404, 'Unknown /api route MUST return 404, NOT 403');

    const adminDenied = await api('/api/admin/overview', { token: newUserToken });
    assert.equal(adminDenied.status, 403);

    const adminOk = await api('/api/admin/overview', { token: adminToken });
    assert.equal(adminOk.status, 200);
  });

  it('12. Blocks self-referral affiliate farming from the same IP', async () => {
    const regA = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'selfref.a@cashkit.vn',
        password: 'Password123',
        name: 'Self Ref A',
        handle: 'selfrefa',
      },
    });
    assert.equal(regA.status, 201);
    userAToken = extractSessionToken(regA.headers);
    const refCodeA = String((regA.json.user as Record<string, unknown>).ref_code);
    assert.ok(refCodeA.length >= 4);

    const regB = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'selfref.b@cashkit.vn',
        password: 'Password123',
        name: 'Self Ref B',
        handle: 'selfrefb',
        refCode: refCodeA,
      },
    });
    assert.equal(regB.status, 400, 'Self-referral from the same IP MUST be rejected with 400');
  });

  it('13. Enforces single-use coupon per user, idempotent pending checkout, 404 on missing preset delete & invoice manual guard', async () => {
    // newUserToken already paid with LAUNCH50 in Tests 4 & 5 -> cannot reuse LAUNCH50
    const reuseVal = await api('/api/billing/validate-coupon', {
      method: 'POST',
      token: newUserToken,
      body: { code: 'LAUNCH50', planTarget: 'pro' },
    });
    assert.equal(reuseVal.status, 400);

    const reuseCheckout = await api('/api/billing/checkout', {
      method: 'POST',
      token: newUserToken,
      body: { planTarget: 'pro', couponCode: 'LAUNCH50' },
    });
    assert.equal(reuseCheckout.status, 400);

    // Free User A calling checkout twice with LAUNCH50 gets the exact same pending order (idempotent, no unlimited pending orders)
    const co1 = await api('/api/billing/checkout', {
      method: 'POST',
      token: userAToken,
      body: { planTarget: 'lifetime', couponCode: 'LAUNCH50' },
    });
    assert.equal(co1.status, 201);
    const co2 = await api('/api/billing/checkout', {
      method: 'POST',
      token: userAToken,
      body: { planTarget: 'lifetime', couponCode: 'LAUNCH50' },
    });
    assert.equal(co2.status, 200);
    assert.equal(co2.json.reusedPending, true);
    assert.equal(
      (co2.json.order as Record<string, unknown>).order_code,
      (co1.json.order as Record<string, unknown>).order_code
    );

    // Missing studio preset delete -> 404 (not 200)
    const delMissing = await api('/api/studio/presets/999999', {
      method: 'DELETE',
      token: newUserToken,
    });
    assert.equal(delMissing.status, 404);

    // Invoice manual status guard & webhook lock
    const invCreate = await api('/api/invoices', {
      method: 'POST',
      token: newUserToken,
      body: {
        title: 'Hóa đơn kiểm tra trạng thái',
        client_name: 'Khách Kiểm Thử',
        items: [{ name: 'Gói Audit', qty: 1, unitPrice: 300000 }],
      },
    });
    assert.equal(invCreate.status, 201);
    const inv = invCreate.json.invoice as { id: number; payment_code: string };

    const rawPatch = await api(`/api/invoices/${inv.id}/status`, {
      method: 'PATCH',
      token: newUserToken,
      body: { status: 'paid' },
    });
    assert.equal(rawPatch.status, 400, 'Raw PATCH paid on unpaid invoice without confirmManual must fail');

    const manualPatch = await api(`/api/invoices/${inv.id}/status`, {
      method: 'PATCH',
      token: newUserToken,
      body: { status: 'paid', confirmManual: true },
    });
    assert.equal(manualPatch.status, 200);
    assert.equal((manualPatch.json.invoice as Record<string, unknown>).paid_verified, false);
    assert.equal((manualPatch.json.invoice as Record<string, unknown>).paid_source, 'seller_manual');

    // Webhook-verified invoice cannot be tampered with via PATCH
    const inv2Create = await api('/api/invoices', {
      method: 'POST',
      token: newUserToken,
      body: {
        title: 'Hóa đơn Webhook',
        client_name: 'Khách Bank',
        items: [{ name: 'Dịch vụ Bank', qty: 1, unitPrice: 150000 }],
      },
    });
    assert.equal(inv2Create.status, 201);
    const inv2 = inv2Create.json.invoice as { id: number; payment_code: string };

    const invWh = await api('/api/webhooks/bank', {
      method: 'POST',
      headers: { Authorization: `Apikey ${webhookSecret}` },
      body: {
        transferType: 'in',
        transferAmount: 150000,
        content: `SEVQR ${inv2.payment_code}`,
      },
    });
    assert.equal(invWh.status, 200);

    const tamperWebhookInv = await api(`/api/invoices/${inv2.id}/status`, {
      method: 'PATCH',
      token: newUserToken,
      body: { status: 'unpaid' },
    });
    assert.equal(tamperWebhookInv.status, 403);
  });

  it('14. Revokes JWT server-side immediately on POST /api/auth/logout', async () => {
    const login = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'seller@cashkit.vn', password: 'Seller@123456' },
    });
    assert.equal(login.status, 200);
    const sellerToken = extractSessionToken(login.headers);
    assert.ok(sellerToken.length > 20);

    const beforeLogout = await api('/api/invoices', { token: sellerToken });
    assert.equal(beforeLogout.status, 200);

    const logout = await api('/api/auth/logout', { method: 'POST', token: sellerToken });
    assert.equal(logout.status, 200);

    const afterLogout = await api('/api/invoices', { token: sellerToken });
    assert.equal(afterLogout.status, 401, 'Logged-out JWT MUST be rejected server-side');
  });

  it('15. Enforces brute-force login lockout (429 + Retry-After after 5 failed attempts)', async () => {
    for (let i = 1; i <= 5; i++) {
      const attempt = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'seller@cashkit.vn', password: `WrongPass${i}!` },
      });
      assert.equal(attempt.status, 401, `Attempt ${i} should return 401`);
    }

    const sixth = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'seller@cashkit.vn', password: 'Seller@123456' },
    });
    assert.equal(sixth.status, 429, '6th attempt MUST be locked out with 429');
    assert.ok(Number(sixth.headers.get('retry-after')) > 0, 'Should set Retry-After header');
  });
});
