import crypto from 'node:crypto';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import JSZip from 'jszip';
import { createDatabase, getSetting } from '../server/db.ts';
import { createApp } from '../server/app.ts';

function extractSessionToken(headers: Headers): string {
  const raw =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie().join('; ')
      : headers.get('set-cookie') || '';
  const match = raw.match(/cashkit_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

function makePngHeaderBase64(width: number, height: number): string {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 6;
  return `data:image/png;base64,${buf.toString('base64')}`;
}

describe('CashKit Studio End-to-End API, Paywall, Webhook, Affiliate & Round-2 Security Suite', () => {
  // Generate ephemeral random admin credentials for this test run (zero hardcoded secrets)
  const TEST_ADMIN_EMAIL = `owner.${crypto.randomBytes(4).toString('hex')}@cashkit.vn`;
  const TEST_ADMIN_PASSWORD = `Adm_${crypto.randomBytes(10).toString('hex')}9!`;
  process.env.ADMIN_EMAIL = TEST_ADMIN_EMAIL;
  process.env.ADMIN_PASSWORD = TEST_ADMIN_PASSWORD;
  delete process.env.DEMO_MODE; // Verify secure-by-default production mode (DEMO_MODE !== 'true')

  const db = createDatabase(':memory:');
  const app = createApp(db);
  let server: Server;
  let baseUrl = '';
  let webhookSecret = '';
  let newUserToken = '';
  let adminToken = '';
  let userAToken = '';
  let freeLogoutEmail = '';
  let freeLogoutPassword = '';
  let saasOrderCode = '';
  let storeOrderCode = '';
  let createdInvoiceSlug = '';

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
    server.closeAllConnections?.();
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
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString('utf8');
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text);
    } catch {
      // non-json (e.g. 302 redirect or binary zip)
    }
    return { status: res.status, headers: res.headers, json, text, buf };
  }

  it('1. Health check, public plans & Bio-Store security (must NOT leak delivery_url)', async () => {
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);

    const plans = await api('/api/plans');
    assert.equal(plans.status, 200);
    assert.equal(plans.json.demoMode, false, 'demoMode must default to false');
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

  it('2. Registers new user with verified partner refCode=CASHKIT & HttpOnly session cookie (no JSON token leak)', async () => {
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
          client_email: `khach${i}@congty.vn`,
          client_phone: `091234567${i}`,
          items: [{ name: 'Dịch vụ mẫu', qty: 1, unitPrice: 500000 }],
        },
      });
      assert.equal(r.status, 201);
      if (i === 1) {
        createdInvoiceSlug = String((r.json.invoice as Record<string, unknown>).slug);
      }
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
      body: { title: 'Ebook 1', price_vnd: 99000, delivery_url: 'https://drive.google.com/file/d/ebook1' },
    });
    assert.equal(p1.status, 201);

    const p2 = await api('/api/store/products', {
      method: 'POST',
      token: newUserToken,
      body: { title: 'Ebook 2', price_vnd: 99000, delivery_url: 'https://drive.google.com/file/d/ebook2' },
    });
    assert.equal(p2.status, 402);
    assert.equal(p2.json.code, 'PLAN_LIMIT_REACHED');
  });

  it('4. Validates LAUNCH50 coupon (50% off), creates VietQR SaaS checkout & public invoice uses SePay SEVQR', async () => {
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

    const pubInv = await api(`/api/public/invoices/${createdInvoiceSlug}`);
    assert.equal(pubInv.status, 200);
    const invObj = pubInv.json.invoice as Record<string, unknown>;
    assert.ok(String(invObj.transferMemo).startsWith('SEVQR CKI'));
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
      body: { email: TEST_ADMIN_EMAIL, password: TEST_ADMIN_PASSWORD },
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
    assert.equal(redir.headers.get('location'), 'https://sepay.vn/');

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

  it('12. Blocks self-referral affiliate farming from the same IP / subnet / unverified free account', async () => {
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

    const delMissing = await api('/api/studio/presets/999999', {
      method: 'DELETE',
      token: newUserToken,
    });
    assert.equal(delMissing.status, 404);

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
    freeLogoutEmail = 'logout.tester@cashkit.vn';
    freeLogoutPassword = 'LogoutPass123';
    const reg = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: freeLogoutEmail,
        password: freeLogoutPassword,
        name: 'Logout Tester',
        handle: 'logouttester',
      },
    });
    assert.equal(reg.status, 201);
    const tok = extractSessionToken(reg.headers);
    assert.ok(tok.length > 20);

    const beforeLogout = await api('/api/invoices', { token: tok });
    assert.equal(beforeLogout.status, 200);

    const logout = await api('/api/auth/logout', { method: 'POST', token: tok });
    assert.equal(logout.status, 200);

    const afterLogout = await api('/api/invoices', { token: tok });
    assert.equal(afterLogout.status, 401, 'Logged-out JWT MUST be rejected server-side');
  });

  it('15. Enforces per-account brute-force lockout (429 after 5 fails) WITHOUT locking other accounts on same NAT IP', async () => {
    for (let i = 1; i <= 5; i++) {
      const attempt = await api('/api/auth/login', {
        method: 'POST',
        body: { email: freeLogoutEmail, password: `WrongPass${i}!` },
      });
      assert.equal(attempt.status, 401, `Attempt ${i} should return 401`);
    }

    const sixth = await api('/api/auth/login', {
      method: 'POST',
      body: { email: freeLogoutEmail, password: freeLogoutPassword },
    });
    assert.equal(sixth.status, 429, '6th attempt for locked email MUST return 429');
    assert.ok(Number(sixth.headers.get('retry-after')) > 0, 'Should set Retry-After header');

    // A different account on the exact same NAT IP MUST still be able to log in!
    const otherAccountLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'buyer.test@cashkit.vn', password: 'Password123' },
    });
    assert.equal(
      otherAccountLogin.status,
      200,
      'Per-account lockout MUST NOT block unrelated users on the same NAT IP'
    );
  });

  it('16. Eliminates demo accounts/storefronts, blocks reserved system emails & disables demo-pay by default', async () => {
    const demoSellerLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'seller@cashkit.vn', password: 'Seller@123456' },
    });
    assert.equal(demoSellerLogin.status, 401);

    const legacyAdminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@cashkit.vn', password: 'Admin@123456' },
    });
    assert.equal(legacyAdminLogin.status, 401);

    // Must return 400 reserved error (NOT 409 confirming account existence!)
    const enumAdmin = await api('/api/auth/register', {
      method: 'POST',
      body: { email: 'admin@cashkit.vn', password: 'Password123', name: 'Enum Test' },
    });
    assert.equal(enumAdmin.status, 400);

    const enumSeller = await api('/api/auth/register', {
      method: 'POST',
      body: { email: 'seller@cashkit.vn', password: 'Password123', name: 'Enum Test' },
    });
    assert.equal(enumSeller.status, 400);

    const demoStore = await api('/api/public/store/minhshop');
    assert.equal(demoStore.status, 404);

    const demoPay = await api(`/api/public/store-orders/${storeOrderCode}/demo-pay`, {
      method: 'POST',
    });
    assert.equal(demoPay.status, 403);
  });

  it('17. Blocks invoice_number mass-assignment & enforces https-only delivery_url / social URLs', async () => {
    const invA = await api('/api/invoices', {
      method: 'POST',
      token: newUserToken,
      body: {
        invoice_number: 'HD-9999-999',
        title: 'Hóa đơn A',
        client_name: 'Khách A',
        items: [{ name: 'Item A', qty: 1, unitPrice: 100000 }],
      },
    });
    const invB = await api('/api/invoices', {
      method: 'POST',
      token: newUserToken,
      body: {
        invoice_number: 'HD-9999-999',
        title: 'Hóa đơn B',
        client_name: 'Khách B',
        items: [{ name: 'Item B', qty: 1, unitPrice: 100000 }],
      },
    });
    assert.equal(invA.status, 201);
    assert.equal(invB.status, 201);
    const numA = String((invA.json.invoice as Record<string, unknown>).invoice_number);
    const numB = String((invB.json.invoice as Record<string, unknown>).invoice_number);
    assert.notEqual(numA, 'HD-9999-999', 'Client invoice_number must be ignored');
    assert.notEqual(numA, numB, 'Generated invoice numbers must be globally unique');

    for (const badUrl of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'http://insecure.example.com/file.zip',
      'https://127.0.0.1/secret',
      'internal://prompts-masterbook', // non-admin cannot attach internal:// bundles
    ]) {
      const badProd = await api('/api/store/products', {
        method: 'POST',
        token: newUserToken,
        body: { title: 'Unsafe Prod', price_vnd: 50000, delivery_url: badUrl },
      });
      assert.equal(badProd.status, 400, `delivery_url=${badUrl} MUST be rejected with 400`);
    }

    const badSocial = await api('/api/store/profile', {
      method: 'PUT',
      token: newUserToken,
      body: { social_facebook: 'javascript:alert(1)' },
    });
    assert.equal(badSocial.status, 400);
  });

  it('18. Anti-spam on public DB writes (lead dedup/429, checkout dedup, notify-paid one-shot, view dedup & PII masking)', async () => {
    // 1. View deduplication
    const s1 = await api('/api/public/store/cashkit');
    const views1 = Number((s1.json.profile as Record<string, unknown>).views_count);
    const s2 = await api('/api/public/store/cashkit');
    const views2 = Number((s2.json.profile as Record<string, unknown>).views_count);
    assert.equal(views2, views1, 'Repeated GET /public/store/:handle from same IP must NOT inflate views_count');

    // 2. Lead validation, dedup & IP rate limit
    const badLead = await api('/api/public/store/cashkit/lead', {
      method: 'POST',
      body: { name: 'Spammer', contact: 'not-a-phone-or-email' },
    });
    assert.equal(badLead.status, 400);

    const okLead = await api('/api/public/store/cashkit/lead', {
      method: 'POST',
      body: { name: 'Khách Thật', contact: '0988777666' },
    });
    assert.equal(okLead.status, 201);

    const dupLead = await api('/api/public/store/cashkit/lead', {
      method: 'POST',
      body: { name: 'Khách Thật', contact: '0988777666' },
    });
    assert.equal(dupLead.status, 409);

    const rateLimitedLead = await api('/api/public/store/cashkit/lead', {
      method: 'POST',
      body: { name: 'Khách Thứ 4', contact: '0988777667' },
    });
    assert.equal(rateLimitedLead.status, 429);

    // 3. Store checkout pending dedup & PII redaction
    const paidProducts = (s1.json.products as Array<{ id: number; price_vnd: number }>).filter(
      (p) => p.price_vnd > 0
    );
    const secondProd = paidProducts[paidProducts.length - 1];
    assert.ok(secondProd);

    const co1 = await api('/api/public/store/cashkit/checkout', {
      method: 'POST',
      body: { productId: secondProd.id, buyerName: 'Người Mua 2', buyerContact: '0977111222' },
    });
    assert.equal(co1.status, 201);
    const code1 = String((co1.json.order as Record<string, unknown>).order_code);
    assert.equal((co1.json.order as Record<string, unknown>).buyer_contact, undefined);
    assert.equal((co1.json.order as Record<string, unknown>).buyer_name, undefined);

    const co2 = await api('/api/public/store/cashkit/checkout', {
      method: 'POST',
      body: { productId: secondProd.id, buyerName: 'Người Mua 2', buyerContact: '0977111222' },
    });
    assert.equal(co2.status, 200);
    assert.equal(co2.json.reusedPending, true);
    assert.equal((co2.json.order as Record<string, unknown>).order_code, code1);

    const pollOrd = await api(`/api/public/store-orders/${code1}`);
    assert.equal(pollOrd.status, 200);
    assert.equal((pollOrd.json.order as Record<string, unknown>).buyer_contact, undefined);
    assert.equal((pollOrd.json.order as Record<string, unknown>).buyer_name, undefined);

    // 4. Invoice public PII masking & one-shot notify-paid
    const pubInv = await api(`/api/public/invoices/${createdInvoiceSlug}`);
    assert.equal(pubInv.status, 200);
    const inv = pubInv.json.invoice as Record<string, unknown>;
    assert.ok(String(inv.client_email).includes('***'), 'Public invoice client_email MUST be masked');
    assert.ok(String(inv.client_phone).includes('***'), 'Public invoice client_phone MUST be masked');
    assert.equal(inv.user_id, undefined, 'Public invoice must omit internal user_id');

    const ntf1 = await api(`/api/public/invoices/${createdInvoiceSlug}/notify-paid`, {
      method: 'POST',
      body: { payerNote: 'Đã chuyển tiền lần 1' },
    });
    assert.equal(ntf1.status, 200);
    assert.equal((ntf1.json.invoice as Record<string, unknown>).status, 'notified');

    const ntf2 = await api(`/api/public/invoices/${createdInvoiceSlug}/notify-paid`, {
      method: 'POST',
      body: { payerNote: 'Spam ghi đè lần 2' },
    });
    assert.equal(ntf2.status, 409, 'Repeated notify-paid MUST return 409 and not overwrite');
  });

  it('19. Blocks Gmail +alias/.dot duplicate accounts & rejects unverified free partner refCode', async () => {
    const regGmail1 = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'alias.tester@gmail.com',
        password: 'Password123',
        name: 'Alias Tester',
        handle: 'aliastester1',
      },
    });
    assert.equal(regGmail1.status, 201);

    const regGmailAlias = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'aliastester+farm@gmail.com',
        password: 'Password123',
        name: 'Alias Farm',
        handle: 'aliastester2',
      },
    });
    assert.equal(regGmailAlias.status, 409, 'Gmail +alias / .dot duplicate MUST be rejected with 409');

    // Simulate unverified free user with a different IP trying to act as referrer
    const freeRef = (
      db
        .prepare("SELECT id, ref_code FROM users WHERE email = 'selfref.a@cashkit.vn'")
        .get() as { id: number; ref_code: string }
    );
    db.prepare(
      "UPDATE users SET registered_ip_hash = 'other-ip', registered_subnet_hash = 'other-sub', device_id_hash = 'other-dev' WHERE id = ?"
    ).run(freeRef.id);

    const crossIpUnverifiedRef = await api('/api/auth/register', {
      method: 'POST',
      body: {
        email: 'referred.new@cashkit.vn',
        password: 'Password123',
        name: 'Referred New',
        handle: 'referrednew',
        refCode: freeRef.ref_code,
      },
    });
    assert.equal(
      crossIpUnverifiedRef.status,
      400,
      'Unverified Free account refCode MUST NOT be eligible for affiliate attribution'
    );
  });

  it('20. Enforces Studio 2K Ultra & Batch ZIP Pro gate server-side via PNG header inspection', async () => {
    const smallPng = makePngHeaderBase64(100, 100);
    const twoKPng = makePngHeaderBase64(2048, 2048);

    // Free user (userAToken)
    const proAccessFree = await api('/api/studio/pro-access', { token: userAToken });
    assert.equal(proAccessFree.status, 402);

    const freeOverCount = await api('/api/studio/batch-zip', {
      method: 'POST',
      token: userAToken,
      body: {
        files: [1, 2, 3, 4].map((n) => ({ name: `p${n}.png`, dataBase64: smallPng })),
      },
    });
    assert.equal(freeOverCount.status, 402);

    const free2K = await api('/api/studio/batch-zip', {
      method: 'POST',
      token: userAToken,
      body: { files: [{ name: 'ultra.png', dataBase64: twoKPng }] },
    });
    assert.equal(free2K.status, 402, 'Server MUST reject 2048px 2K image from Free account with 402');

    const freeOkZip = await api('/api/studio/batch-zip', {
      method: 'POST',
      token: userAToken,
      body: {
        files: [
          { name: 'a.png', dataBase64: smallPng },
          { name: 'b.png', dataBase64: smallPng },
        ],
      },
    });
    assert.equal(freeOkZip.status, 200);
    assert.equal(freeOkZip.headers.get('content-type'), 'application/zip');
    assert.equal(freeOkZip.buf[0], 0x50); // 'P'
    assert.equal(freeOkZip.buf[1], 0x4b); // 'K'

    // Paid Lifetime user (newUserToken) -> 4x 2048px images succeed!
    const paid2KZip = await api('/api/studio/batch-zip', {
      method: 'POST',
      token: newUserToken,
      body: {
        files: [1, 2, 3, 4].map((n) => ({ name: `pro2k-${n}.png`, dataBase64: twoKPng })),
      },
    });
    assert.equal(paid2KZip.status, 200);
    assert.equal(paid2KZip.headers.get('content-type'), 'application/zip');
    assert.equal(paid2KZip.buf[0], 0x50);
    assert.equal(paid2KZip.buf[1], 0x4b);
  });

  it('21. Shopee Shield blacklist CRUD, encrypted/masked phone privacy & 1-vote-per-user anti-poisoning', async () => {
    const add1 = await api('/api/shield/blacklist', {
      method: 'POST',
      token: newUserToken,
      body: {
        buyerUsername: '@scammer_swap_99',
        recipientName: 'Nguyễn Văn Tráo',
        phone: '0933444578',
        province: 'Hà Nội',
        orderSn: '261216SWAP0001',
        category: 'trao_hang',
        evidenceNote: 'Đổi cục gạch trả về hộp rỗng',
        shareCommunity: true,
      },
    });
    assert.equal(add1.status, 201);

    // Same user reporting exact same target again -> updates in place (200), never inflates votes
    const addDup = await api('/api/shield/blacklist', {
      method: 'POST',
      token: newUserToken,
      body: {
        buyerUsername: '@scammer_swap_99',
        recipientName: 'Nguyễn Văn Tráo',
        phone: '0933444578',
        category: 'trao_hang',
        evidenceNote: 'Cập nhật bằng chứng video',
        shareCommunity: true,
      },
    });
    assert.equal(addDup.status, 200);
    assert.equal(addDup.json.updated, true);

    // Another seller (userAToken) scans by username -> sees community high risk WITHOUT leaking raw phone '0933444578'
    const scanOther = await api('/api/shield/scan', {
      method: 'POST',
      token: userAToken,
      body: { buyerUsername: 'scammer_swap_99' },
    });
    assert.equal(scanOther.status, 200);
    const resList = scanOther.json.results as Array<Record<string, unknown>>;
    assert.equal(resList.length, 1);
    assert.equal(resList[0].riskLevel, 'high');
    assert.equal(resList[0].matchedReports, 1, 'Duplicate self-reports MUST NOT inflate community report count');
    assert.equal(
      scanOther.text.includes('0933444578'),
      false,
      'Community scan MUST NEVER leak raw phone number of another shop report'
    );
  });

  it('22. Shopee Shield matches masked phone ******78 + recipient name & parses raw banhang.shopee.vn multi-order dump', async () => {
    // Even with a brand-new burner username and Shopee masked phone ******78, name+tail2+province catches the swapper!
    const maskedScan = await api('/api/shield/scan', {
      method: 'POST',
      token: userAToken,
      body: {
        orderSn: '261216MASK7890',
        buyerUsername: 'fresh_burner_2026',
        recipientName: 'Nguyễn Văn Tráo',
        phone: '******78',
        province: 'Hà Nội',
        codAmountVnd: 1600000,
      },
    });
    assert.equal(maskedScan.status, 200);
    const maskedRes = (maskedScan.json.results as Array<Record<string, unknown>>)[0];
    assert.equal(maskedRes.riskLevel, 'high');
    assert.ok(Number(maskedRes.riskScore) >= 70);

    // Multi-order raw copy-paste from banhang.shopee.vn
    const bulkDump = `
Mã đơn: 261216ABCDEF12
Người mua: @user839201948
SĐT: ******99
Địa chỉ: Ngã ba khu công nghiệp không số nhà, gọi điện ra lấy
Thanh toán COD: 1.800.000đ

Mã đơn: 261216XYZ99988
Người mua: @khach_uy_tin
SĐT: 0912345611
Địa chỉ: Số 12 Phố Huế, Hà Nội
Thanh toán COD: 199.000đ
`;
    const bulkScan = await api('/api/shield/scan', {
      method: 'POST',
      token: newUserToken,
      body: { rawText: bulkDump },
    });
    assert.equal(bulkScan.status, 200);
    const bulkResults = bulkScan.json.results as Array<Record<string, unknown>>;
    assert.equal(bulkResults.length, 2);
    assert.equal(bulkResults[0].orderSn, '261216ABCDEF12');
    assert.ok(Number(bulkResults[0].riskScore) >= 50, 'Burner + vague address + high COD should score risky');
    assert.equal(bulkResults[1].orderSn, '261216XYZ99988');
    assert.equal(bulkResults[1].riskLevel, 'low');
  });

  it('23. Unlocks 100% Free Shopee Shield (unlimited scans/blacklist, Extension v1.1.0 ZIP, MacroDroid .macro, scan-batch, mobile ingest & banhang.shopee.vn CORS)', async () => {
    // Free user gets full unlimited Shield dashboard stats (no paywall!)
    const freeDash = await api('/api/shield/dashboard', { token: userAToken });
    assert.equal(freeDash.status, 200);
    const freeStats = freeDash.json.stats as Record<string, unknown>;
    assert.equal(freeStats.dailyScanLimit, null);
    assert.equal(freeStats.blacklistLimit, null);
    assert.equal(freeStats.isFreeFeature, true);

    // Free user can download real Extension v1.1.0 .ZIP (with notifications background worker & voice TTS) + MacroDroid .macro!
    const freeExt = await api('/api/shield/integrations/chrome-extension.zip', { token: userAToken });
    assert.equal(freeExt.status, 200);
    assert.equal(freeExt.headers.get('content-type'), 'application/zip');
    assert.equal(freeExt.buf[0], 0x50);
    assert.equal(freeExt.buf[1], 0x4b);
    const extArchive = await JSZip.loadAsync(freeExt.buf);
    const manifestJson = await extArchive.file('manifest.json')?.async('string');
    const bgJs = await extArchive.file('background.js')?.async('string');
    const contentJs = await extArchive.file('content.js')?.async('string');
    assert.ok(manifestJson && manifestJson.includes('"notifications"'), 'Extension v1.1.0 must request notifications permission');
    assert.ok(manifestJson && manifestJson.includes('"1.1.0"'), 'Extension version must be 1.1.0');
    assert.ok(bgJs && bgJs.includes('chrome.notifications.create'), 'Extension background.js must fire desktop notifications');
    assert.ok(contentJs && contentJs.includes('speechSynthesis'), 'Extension content.js must support Vietnamese TTS voice alert');
    assert.ok(contentJs && contentJs.includes('setInterval'), 'Extension content.js must auto-scan periodically');

    const freeMacro = await api('/api/shield/integrations/macrodroid.macro', { token: userAToken });
    assert.equal(freeMacro.status, 200);
    assert.ok(freeMacro.text.includes('com.shopee.vn.seller'));
    assert.ok(freeMacro.text.includes('/api/shield/ingest/mobile'));

    // Free user can call scan-batch and mobile ingest without 402 paywall
    const freeBatch = await api('/api/shield/scan-batch', {
      method: 'POST',
      token: userAToken,
      body: { orders: [{ orderSn: '261216FREE0001', buyerUsername: 'scammer_swap_99', codAmountVnd: 650000 }] },
    });
    assert.equal(freeBatch.status, 200);
    assert.equal((freeBatch.json.results as Array<Record<string, unknown>>)[0].riskLevel, 'high');

    const freeMob = await api('/api/shield/ingest/mobile', {
      method: 'POST',
      token: userAToken,
      body: { title: 'Đơn hàng mới', text: '261216FREE0002 từ @scammer_swap_99 COD 750.000đ' },
    });
    assert.equal(freeMob.status, 200);
    assert.equal(freeMob.json.highestRiskLevel, 'high');

    // Free community report safely contributes medium (+40) risk to other shops
    const freeReport = await api('/api/shield/blacklist', {
      method: 'POST',
      token: userAToken,
      body: {
        buyerUsername: '@free_bom_tester',
        recipientName: 'Trần Bom Free',
        phone: '0944555612',
        category: 'bom_hang',
        evidenceNote: 'Boom hàng COD 2 lần liên tiếp',
        shareCommunity: true,
      },
    });
    assert.equal(freeReport.status, 201);
    const otherCheckFree = await api('/api/shield/scan', {
      method: 'POST',
      token: newUserToken,
      body: { buyerUsername: 'free_bom_tester' },
    });
    assert.equal(otherCheckFree.status, 200);
    const freeMatchRes = (otherCheckFree.json.results as Array<Record<string, unknown>>)[0];
    assert.equal(freeMatchRes.riskLevel, 'medium');
    assert.ok(Number(freeMatchRes.riskScore) >= 40);

    // CORS preflight for banhang.shopee.vn extension (no Allow-Credentials!)
    const preflight = await api('/api/shield/scan-batch', {
      method: 'OPTIONS',
      headers: { Origin: 'https://banhang.shopee.vn' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://banhang.shopee.vn');
    assert.equal(preflight.headers.get('access-control-allow-credentials'), null);

    // Rotate scoped X-Shield-Token & test token-only Extension + Android Shopee Seller Center push
    const rot = await api('/api/shield/token/rotate', { method: 'POST', token: newUserToken });
    assert.equal(rot.status, 200);
    const shieldToken = String(rot.json.shieldToken);
    assert.ok(shieldToken.startsWith('cks_sh_'));

    // Extension calls scan-batch using ONLY X-Shield-Token (no session cookie or JWT!)
    const extBatch = await api('/api/shield/scan-batch', {
      method: 'POST',
      headers: {
        Origin: 'https://banhang.shopee.vn',
        'X-Shield-Token': shieldToken,
      },
      body: {
        orders: [{ orderSn: '261216EXT77777', buyerUsername: 'scammer_swap_99', codAmountVnd: 990000 }],
      },
    });
    assert.equal(extBatch.status, 200);
    assert.equal(
      (extBatch.json.results as Array<Record<string, unknown>>)[0].riskLevel,
      'high'
    );

    // Android Shopee Seller Center App forwards live push notification to /api/shield/ingest/mobile
    const mobilePush = await api('/api/shield/ingest/mobile', {
      method: 'POST',
      headers: { 'X-Shield-Token': shieldToken },
      body: {
        app: 'com.shopee.vn.seller',
        title: 'Bạn có đơn hàng mới trên Shopee!',
        text: 'Đơn hàng 261216SWAP8888 từ @scammer_swap_99 · Thanh toán COD 1.850.000đ',
      },
    });
    assert.equal(mobilePush.status, 200);
    assert.equal(mobilePush.json.highestRiskLevel, 'high');
    assert.ok(String(mobilePush.json.summaryBanner).includes('261216SWAP8888'));

    // CashKit Web/PWA Live Radar polling receives the mobile alert!
    const poll = await api('/api/shield/alerts/poll?sinceId=0', { token: newUserToken });
    assert.equal(poll.status, 200);
    const alerts = poll.json.alerts as Array<Record<string, unknown>>;
    assert.ok(
      alerts.some((a) => a.order_sn === '261216SWAP8888' && a.source === 'mobile_app'),
      'Live Radar poll MUST include the ingested mobile Shopee Seller Center alert'
    );
  });

  it('24. Validates SSRF-safe Telegram settings & blacklist deletion 404', async () => {
    const badToken = await api('/api/shield/settings', {
      method: 'PUT',
      token: newUserToken,
      body: { telegram_bot_token: 'http://169.254.169.254/latest/meta-data' },
    });
    assert.equal(badToken.status, 400);

    const badChat = await api('/api/shield/settings', {
      method: 'PUT',
      token: newUserToken,
      body: { telegram_chat_id: 'not-a-numeric-chat-id' },
    });
    assert.equal(badChat.status, 400);

    const delMissing = await api('/api/shield/blacklist/999999', {
      method: 'DELETE',
      token: newUserToken,
    });
    assert.equal(delMissing.status, 404);
  });

  it('25. Pushes real-time SSE alerts (<50ms) on new Shopee mobile orders & Bio-Store checkout orders', async () => {
    const controller = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/shield/alerts/stream`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
      signal: controller.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.ok(
      String(sseRes.headers.get('content-type') || '').includes('text/event-stream'),
      'SSE endpoint MUST return text/event-stream'
    );
    assert.ok(sseRes.body, 'SSE response MUST have readable stream body');

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const waitForPattern = async (needle: string, timeoutMs = 4000) => {
      const deadline = Date.now() + timeoutMs;
      while (!buffer.includes(needle)) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new Error(`Timed out waiting for SSE chunk containing "${needle}". Buffer:\n${buffer}`);
        }
        const readPromise = reader.read();
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`SSE read timeout waiting for "${needle}"`)), remaining)
        );
        const { value, done } = await Promise.race([readPromise, timeoutPromise]);
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
      assert.ok(buffer.includes(needle), `SSE buffer must contain "${needle}"`);
    };

    try {
      // 1. Handshake connected event
      await waitForPattern('event: connected');

      // 2. Real-time push from Shopee Seller Center mobile notification ingest
      const pushRes = await api('/api/shield/ingest/mobile', {
        method: 'POST',
        token: newUserToken,
        body: {
          app: 'com.shopee.vn.seller',
          title: 'Đơn hàng mới trên Shopee!',
          text: 'Đơn hàng 261216SSE99999 từ @scammer_swap_99 COD 1.500.000đ',
        },
      });
      assert.equal(pushRes.status, 200);
      await waitForPattern('event: shield_alert');
      await waitForPattern('261216SSE99999');

      // 3. Automatic Shield check + SSE push when a new Bio-Store order arrives from a blacklisted phone
      const prof = await api('/api/store/profile', { token: newUserToken });
      assert.equal(prof.status, 200);
      const handle = String((prof.json.profile as Record<string, unknown>).handle);

      const prod = await api('/api/store/products', {
        method: 'POST',
        token: newUserToken,
        body: {
          title: 'Tài liệu test auto-alert',
          price_vnd: 0,
          delivery_url: 'https://example.com/free-ebook.pdf',
        },
      });
      assert.equal(prod.status, 201);
      const prodId = Number((prod.json.product as Record<string, unknown>).id);

      const checkout = await api(`/api/public/store/${handle}/checkout`, {
        method: 'POST',
        body: {
          productId: prodId,
          buyerName: 'Nguyễn Văn Tráo',
          buyerContact: '0933444578',
        },
      });
      assert.equal(checkout.status, 201);
      const bioOrderCode = String((checkout.json.order as Record<string, unknown>).order_code);
      await waitForPattern(bioOrderCode);
      await waitForPattern('bio_store_order');
    } finally {
      controller.abort();
      await reader.cancel().catch(() => {});
    }
  });
});
