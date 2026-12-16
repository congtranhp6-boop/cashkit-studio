import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth, type AuthedRequest } from '../auth.ts';
import { getSettingsMap } from '../db.ts';
import { asString, createRateLimiter, maskEmail, maskPhone } from '../security.ts';
import { buildVietQrUrl, formatTransferMemoForBank, generateCode, getBankByBin } from '../vietqr.ts';

export interface InvoiceItem {
  name: string;
  qty: number;
  unitPrice: number;
}

interface InvoiceRow {
  id: number;
  user_id: number;
  slug: string;
  payment_code: string;
  invoice_number: string;
  title: string;
  client_name: string;
  client_email: string;
  client_phone: string;
  items_json: string;
  discount_pct: number;
  tax_pct: number;
  subtotal_vnd: number;
  total_vnd: number;
  bank_bin: string;
  bank_account_no: string;
  bank_account_name: string;
  notes: string;
  due_date: string;
  status: 'unpaid' | 'notified' | 'paid';
  payer_note: string;
  paid_source?: string;
  paid_at: number | null;
  created_at: number;
}

const FREE_INVOICE_LIMIT = 3;

function formatInvoice(row: InvoiceRow) {
  let items: InvoiceItem[] = [];
  try {
    items = JSON.parse(row.items_json) as InvoiceItem[];
  } catch {
    items = [];
  }
  const bank = getBankByBin(row.bank_bin);
  const transferMemo = formatTransferMemoForBank(row.bank_bin, row.payment_code);
  const vietQrUrl = buildVietQrUrl({
    bankBin: row.bank_bin,
    accountNo: row.bank_account_no,
    accountName: row.bank_account_name,
    amount: row.total_vnd,
    memo: transferMemo,
  });
  return {
    ...row,
    paid_source: row.paid_source || '',
    paid_verified: row.paid_source === 'webhook',
    items,
    bank,
    transferMemo,
    vietQrUrl,
  };
}

function formatPublicInvoice(row: InvoiceRow) {
  const full = formatInvoice(row);
  return {
    slug: full.slug,
    payment_code: full.payment_code,
    invoice_number: full.invoice_number,
    title: full.title,
    client_name: full.client_name,
    client_email: maskEmail(full.client_email),
    client_phone: maskPhone(full.client_phone),
    items: full.items,
    discount_pct: full.discount_pct,
    tax_pct: full.tax_pct,
    subtotal_vnd: full.subtotal_vnd,
    total_vnd: full.total_vnd,
    bank_account_no: full.bank_account_no,
    bank_account_name: full.bank_account_name,
    notes: full.notes,
    due_date: full.due_date,
    status: full.status,
    paid_source: full.paid_source,
    paid_verified: full.paid_verified,
    paid_at: full.paid_at,
    created_at: full.created_at,
    bank: full.bank,
    transferMemo: full.transferMemo,
    vietQrUrl: full.vietQrUrl,
  };
}

export function createInvoiceRouter(db: DatabaseSync): Router {
  const router = Router();

  const notifyIpLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 5,
    keyPrefix: 'pub_inv_ntf_ip',
    message: 'Bạn gửi thông báo thanh toán quá nhiều lần, vui lòng thử lại sau.',
  });

  const notifySlugLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 3,
    keyPrefix: 'pub_inv_ntf_slug',
    keyFn: (req) => String(req.params.slug || '').trim().toUpperCase(),
    message: 'Hóa đơn này đã nhận quá nhiều yêu cầu thông báo, vui lòng đợi ít phút.',
  });

  router.get('/invoices', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user!.id) as unknown as InvoiceRow[];
    res.json({
      invoices: rows.map(formatInvoice),
      limit: req.user!.isPaid ? null : FREE_INVOICE_LIMIT,
    });
  });

  router.post('/invoices', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    if (!req.user!.isPaid) {
      const count = (
        db.prepare('SELECT COUNT(*) as c FROM invoices WHERE user_id = ?').get(uid) as { c: number }
      ).c;
      if (count >= FREE_INVOICE_LIMIT) {
        res.status(402).json({
          code: 'PLAN_LIMIT_REACHED',
          error: `Gói Miễn Phí chỉ hỗ trợ tối đa ${FREE_INVOICE_LIMIT} hóa đơn VietQR. Nâng cấp Pro/Lifetime để tạo không giới hạn!`,
        });
        return;
      }
    }

    const body = req.body as Record<string, unknown>;

    const title = asString(body.title, 160);
    const clientName = asString(body.client_name, 120);
    const rawItems = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
    const items: InvoiceItem[] = rawItems
      .slice(0, 50)
      .filter((it) => it && typeof it === 'object' && asString(it.name, 160))
      .map((it) => ({
        name: asString(it.name, 160),
        qty: Math.max(1, Math.min(10000, Number(it.qty) || 1)),
        unitPrice: Math.max(0, Math.round(Number(it.unitPrice) || 0)),
      }));

    if (!title || !clientName || items.length === 0) {
      res.status(400).json({ error: 'Vui lòng nhập tiêu đề, tên khách hàng và ít nhất 1 hạng mục.' });
      return;
    }

    const discountPct = Math.max(0, Math.min(100, Number(body.discount_pct) || 0));
    const taxPct = Math.max(0, Math.min(30, Number(body.tax_pct) || 0));
    const subtotal = items.reduce((sum, it) => sum + it.qty * it.unitPrice, 0);
    const afterDiscount = subtotal * (1 - discountPct / 100);
    const total = Math.round(afterDiscount * (1 + taxPct / 100));

    const settings = getSettingsMap(db);
    const bankBin = asString(body.bank_bin, 16) || req.user!.bank_bin || settings.bank_bin || '970415';
    const bankAccountNo =
      asString(body.bank_account_no, 32) ||
      req.user!.bank_account_no ||
      settings.bank_account_no ||
      '100889091429';
    const bankAccountName = (
      asString(body.bank_account_name, 80) ||
      req.user!.bank_account_name ||
      settings.bank_account_name ||
      req.user!.name
    ).toUpperCase();

    let slug = generateCode('INV-', 6);
    while (db.prepare('SELECT id FROM invoices WHERE slug = ?').get(slug)) {
      slug = generateCode('INV-', 6);
    }
    let paymentCode = generateCode('CKI', 7);
    while (db.prepare('SELECT id FROM invoices WHERE payment_code = ?').get(paymentCode)) {
      paymentCode = generateCode('CKI', 7);
    }

    // Always generate globally unique invoice_number server-side (blocks mass-assignment & cross-user collisions)
    const year = new Date().getFullYear();
    const seqRow = db
      .prepare('SELECT COUNT(*) as c FROM invoices WHERE user_id = ?')
      .get(uid) as { c: number };
    let seq = seqRow.c + 1;
    let invoiceNumber = `HD-${year}-U${uid}-${String(seq).padStart(4, '0')}`;
    while (db.prepare('SELECT id FROM invoices WHERE invoice_number = ?').get(invoiceNumber)) {
      seq++;
      invoiceNumber = `HD-${year}-U${uid}-${String(seq).padStart(4, '0')}`;
    }

    const now = Date.now();
    const ins = db
      .prepare(
        `INSERT INTO invoices
         (user_id, slug, payment_code, invoice_number, title, client_name, client_email, client_phone, items_json, discount_pct, tax_pct, subtotal_vnd, total_vnd, bank_bin, bank_account_no, bank_account_name, notes, due_date, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?)`
      )
      .run(
        uid,
        slug,
        paymentCode,
        invoiceNumber,
        title,
        clientName,
        asString(body.client_email, 120),
        asString(body.client_phone, 40),
        JSON.stringify(items),
        discountPct,
        taxPct,
        subtotal,
        total,
        bankBin,
        bankAccountNo,
        bankAccountName,
        asString(body.notes, 600),
        asString(body.due_date, 32),
        now
      );

    const created = db
      .prepare('SELECT * FROM invoices WHERE id = ?')
      .get(Number(ins.lastInsertRowid)) as unknown as InvoiceRow;
    res.status(201).json({ invoice: formatInvoice(created) });
  });

  router.patch('/invoices/:id/status', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID hóa đơn không hợp lệ.' });
      return;
    }
    const body = req.body as { status?: unknown; confirmManual?: unknown };
    if (body.status !== 'unpaid' && body.status !== 'paid') {
      res.status(400).json({ error: 'Trạng thái không hợp lệ.' });
      return;
    }
    const status = body.status;
    const row = db
      .prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?')
      .get(id, req.user!.id) as unknown as InvoiceRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Không tìm thấy hóa đơn.' });
      return;
    }
    if (row.paid_source === 'webhook') {
      res.status(403).json({
        error: 'Hóa đơn đã được xác thực thanh toán tự động qua ngân hàng, không thể chỉnh sửa thủ công.',
      });
      return;
    }
    if (status === 'paid' && row.status === 'unpaid' && body.confirmManual !== true) {
      res.status(400).json({
        error:
          'Hóa đơn chưa có thông báo chuyển khoản từ khách hàng. Cần xác nhận đối soát thủ công (confirmManual) hoặc thanh toán qua VietQR Webhook.',
      });
      return;
    }

    db.prepare('UPDATE invoices SET status = ?, paid_source = ?, paid_at = ? WHERE id = ?').run(
      status,
      status === 'paid' ? 'seller_manual' : '',
      status === 'paid' ? Date.now() : null,
      id
    );
    const updated = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as unknown as InvoiceRow;
    res.json({ invoice: formatInvoice(updated) });
  });

  router.delete('/invoices/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const info = db
      .prepare('DELETE FROM invoices WHERE id = ? AND user_id = ?')
      .run(id, req.user!.id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Không tìm thấy hóa đơn.' });
      return;
    }
    res.json({ ok: true });
  });

  // Public Client Payment Link
  router.get('/public/invoices/:slug', (req, res) => {
    const slug = (req.params.slug || '').trim();
    const row = db
      .prepare('SELECT * FROM invoices WHERE UPPER(slug) = UPPER(?)')
      .get(slug) as unknown as InvoiceRow | undefined;
    if (!row) {
      res.status(404).json({ error: 'Không tìm thấy hóa đơn thanh toán.' });
      return;
    }
    const seller = db
      .prepare('SELECT name, handle, ref_code, plan, role, plan_expires_at FROM users WHERE id = ?')
      .get(row.user_id) as
      | { name: string; handle: string; ref_code: string; plan: string; role: string; plan_expires_at: number | null }
      | undefined;

    res.json({
      invoice: formatPublicInvoice(row),
      seller: seller
        ? {
            name: seller.name,
            handle: seller.handle,
            refCode: seller.ref_code,
          }
        : null,
    });
  });

  router.post(
    '/public/invoices/:slug/notify-paid',
    notifyIpLimiter,
    notifySlugLimiter,
    (req, res) => {
      const slug = (req.params.slug || '').trim();
      const { payerNote } = req.body as { payerNote?: unknown };
      const row = db
        .prepare('SELECT * FROM invoices WHERE UPPER(slug) = UPPER(?)')
        .get(slug) as unknown as InvoiceRow | undefined;
      if (!row) {
        res.status(404).json({ error: 'Không tìm thấy hóa đơn.' });
        return;
      }
      if (row.status === 'paid') {
        res.status(409).json({ error: 'Hóa đơn này đã hoàn tất thanh toán.' });
        return;
      }
      if (row.status === 'notified') {
        res.status(409).json({
          error: 'Hóa đơn này đã ghi nhận thông báo chuyển khoản và đang chờ người bán đối soát.',
        });
        return;
      }
      db.prepare(`UPDATE invoices SET status = 'notified', payer_note = ? WHERE id = ?`).run(
        asString(payerNote, 250) || 'Khách hàng đã xác nhận chuyển khoản',
        row.id
      );
      const updated = db
        .prepare('SELECT * FROM invoices WHERE id = ?')
        .get(row.id) as unknown as InvoiceRow;
      res.json({ invoice: formatPublicInvoice(updated) });
    }
  );

  return router;
}
