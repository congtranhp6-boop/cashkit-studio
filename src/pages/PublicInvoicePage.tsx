import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Printer, Send, Zap } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDateTime, formatVnd } from '../lib/banks';
import { VietQRCard } from '../components/VietQRCard';

interface PublicInvoiceData {
  invoice: {
    slug: string;
    payment_code: string;
    invoice_number: string;
    title: string;
    client_name: string;
    client_email: string;
    client_phone: string;
    items: Array<{ name: string; qty: number; unitPrice: number }>;
    discount_pct: number;
    tax_pct: number;
    subtotal_vnd: number;
    total_vnd: number;
    bank_account_no: string;
    bank_account_name: string;
    notes: string;
    due_date: string;
    status: 'unpaid' | 'notified' | 'paid';
    payer_note: string;
    paid_at: number | null;
    created_at: number;
    bank: { shortName: string; name: string };
    transferMemo?: string;
    vietQrUrl: string;
  };
  seller: { name: string; handle: string; refCode: string } | null;
}

export function PublicInvoicePage() {
  const { slug } = useParams();
  const [data, setData] = useState<PublicInvoiceData | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [payerNote, setPayerNote] = useState('');
  const [notifying, setNotifying] = useState(false);
  const [notifiedDone, setNotifiedDone] = useState(false);

  const load = async () => {
    try {
      const res = await apiFetch<PublicInvoiceData>(`/api/public/invoices/${encodeURIComponent(slug || '')}`);
      setData(res);
    } catch {
      setNotFound(true);
    }
  };

  useEffect(() => {
    load();
  }, [slug]);

  const handleNotify = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotifying(true);
    try {
      await apiFetch(`/api/public/invoices/${encodeURIComponent(slug || '')}/notify-paid`, {
        method: 'POST',
        body: JSON.stringify({ payerNote: payerNote || 'Tôi đã chuyển khoản xong qua VietQR' }),
      });
      setNotifiedDone(true);
      await load();
    } finally {
      setNotifying(false);
    }
  };

  if (notFound) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-white">
        <h1 className="text-2xl font-black">Không tìm thấy hóa đơn thanh toán</h1>
        <Link to="/" className="mt-4 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950">
          Về trang chủ CashKit
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Đang tải hóa đơn VietQR...
      </div>
    );
  }

  const { invoice, seller } = data;

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100">
      <div className="mx-auto max-w-4xl">
        {/* Top Action Bar */}
        <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center gap-2 text-sm font-bold text-slate-300 hover:text-white">
            <Zap className="h-4 w-4 text-emerald-400" /> CashKit VietQR Invoice
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" /> In / Lưu File PDF A4
          </button>
        </div>

        {/* Invoice Card */}
        <div className="print-sheet space-y-6 rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-6">
            <div>
              <p className="font-mono text-xs font-bold uppercase text-emerald-400">
                HÓA ĐƠN / ĐỀ NGHỊ THANH TOÁN · {invoice.invoice_number}
              </p>
              <h1 className="mt-1 text-2xl font-black text-white">{invoice.title}</h1>
              <p className="mt-1 text-xs text-slate-400">
                Đơn vị phát hành: <strong className="text-slate-200">{seller?.name || invoice.bank_account_name}</strong> ·
                Ngày lập: {formatDateTime(invoice.created_at)}
              </p>
            </div>

            <div className="text-right">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold uppercase ${
                  invoice.status === 'paid'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : invoice.status === 'notified'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                }`}
              >
                {invoice.status === 'paid' && <CheckCircle2 className="h-3.5 w-3.5" />}
                {invoice.status === 'paid'
                  ? 'ĐÃ THANH TOÁN'
                  : invoice.status === 'notified'
                  ? 'ĐÃ BÁO CHUYỂN KHOẢN'
                  : 'CHỜ THANH TOÁN'}
              </span>
              {invoice.due_date && (
                <p className="mt-2 text-xs text-slate-400">Hạn thanh toán: {invoice.due_date}</p>
              )}
            </div>
          </div>

          {/* Client Info */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-sm">
            <p className="text-xs font-bold uppercase text-slate-400">Khách hàng</p>
            <p className="mt-1 font-bold text-white">{invoice.client_name}</p>
            <p className="text-xs text-slate-400">
              {[invoice.client_phone, invoice.client_email].filter(Boolean).join(' · ') || '—'}
            </p>
          </div>

          {/* Items Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-950/80 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Hạng mục</th>
                  <th className="px-4 py-3 text-center">SL</th>
                  <th className="px-4 py-3 text-right">Đơn giá</th>
                  <th className="px-4 py-3 text-right">Thành tiền</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {invoice.items.map((it, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3 font-medium text-white">{it.name}</td>
                    <td className="px-4 py-3 text-center text-slate-300">{it.qty}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300">
                      {formatVnd(it.unitPrice)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-white">
                      {formatVnd(it.qty * it.unitPrice)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Summary */}
          <div className="flex flex-col items-end space-y-1.5 text-sm">
            <p className="text-slate-400">
              Tạm tính: <span className="font-mono font-semibold text-white">{formatVnd(invoice.subtotal_vnd)}</span>
            </p>
            {invoice.discount_pct > 0 && (
              <p className="text-emerald-400">Chiết khấu: -{invoice.discount_pct}%</p>
            )}
            {invoice.tax_pct > 0 && <p className="text-slate-300">Thuế VAT: +{invoice.tax_pct}%</p>}
            <p className="pt-1 text-xl font-black text-emerald-400">
              TỔNG THANH TOÁN: {formatVnd(invoice.total_vnd)}
            </p>
          </div>

          {invoice.notes && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-300">
              <strong>Ghi chú:</strong> {invoice.notes}
            </div>
          )}

          {/* VietQR Payment Box */}
          {invoice.status !== 'paid' ? (
            <div className="space-y-4">
              <VietQRCard
                vietQrUrl={invoice.vietQrUrl}
                bankShortName={invoice.bank.shortName}
                accountNo={invoice.bank_account_no}
                accountName={invoice.bank_account_name}
                amountVnd={invoice.total_vnd}
                memo={invoice.transferMemo || invoice.payment_code}
              />

              <form onSubmit={handleNotify} className="no-print flex flex-col gap-2 sm:flex-row">
                <input
                  value={payerNote}
                  onChange={(e) => setPayerNote(e.target.value)}
                  placeholder="Nhập mã giao dịch hoặc tên người chuyển (tuỳ chọn)..."
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white"
                />
                <button
                  type="submit"
                  disabled={notifying}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  <Send className="h-4 w-4" />
                  {notifiedDone ? 'Đã gửi xác nhận ✓' : 'Tôi Đã Chuyển Khoản'}
                </button>
              </form>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-5 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
              <h3 className="mt-2 text-lg font-black text-emerald-300">Hóa Đơn Đã Được Thanh Toán Đầy Đủ</h3>
              <p className="text-xs text-slate-300">
                Xác nhận lúc: {formatDateTime(invoice.paid_at)} · Cảm ơn quý khách!
              </p>
            </div>
          )}
        </div>

        {/* Viral Footer */}
        <div className="no-print mt-6 text-center text-xs text-slate-500">
          <Link
            to={`/?ref=${seller?.refCode || 'CASHKIT'}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900 px-4 py-2 text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300"
          >
            <Zap className="h-3.5 w-3.5 text-emerald-400" /> Tạo hóa đơn VietQR tự động miễn phí với{' '}
            <strong>CashKit Studio</strong>
          </Link>
        </div>
      </div>
    </div>
  );
}
