import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../lib/authContext';
import { formatDateTime, formatVnd, VIETNAM_BANKS } from '../lib/banks';

interface InvoiceItem {
  name: string;
  qty: number;
  unitPrice: number;
}

interface InvoiceRecord {
  id: number;
  slug: string;
  payment_code: string;
  transferMemo?: string;
  invoice_number: string;
  title: string;
  client_name: string;
  client_email: string;
  client_phone: string;
  items: InvoiceItem[];
  discount_pct: number;
  tax_pct: number;
  subtotal_vnd: number;
  total_vnd: number;
  bank_bin: string;
  bank_account_no: string;
  bank_account_name: string;
  status: 'unpaid' | 'notified' | 'paid';
  payer_note: string;
  created_at: number;
}

export function InvoicesPage() {
  const { user, openUpgradeModal } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [limit, setLimit] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState('');
  const [error, setError] = useState('');

  // Form state
  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [discountPct, setDiscountPct] = useState(0);
  const [taxPct, setTaxPct] = useState(0);
  const [bankBin, setBankBin] = useState(user?.bank_bin || '970415');
  const [bankAcc, setBankAcc] = useState(user?.bank_account_no || '100889091429');
  const [bankName, setBankName] = useState(user?.bank_account_name || user?.name?.toUpperCase() || '');
  const [notes, setNotes] = useState('Vui lòng giữ đúng nội dung chuyển khoản để xác nhận tự động.');
  const [items, setItems] = useState<InvoiceItem[]>([
    { name: 'Dịch vụ thiết kế / Tư vấn triển khai', qty: 1, unitPrice: 1500000 },
  ]);

  const loadInvoices = async () => {
    try {
      const data = await apiFetch<{ invoices: InvoiceRecord[]; limit: number | null }>('/api/invoices');
      setInvoices(data.invoices);
      setLimit(data.limit);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadInvoices();
  }, []);

  const subtotal = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0);
  const totalPreview = Math.round(subtotal * (1 - discountPct / 100) * (1 + taxPct / 100));

  const addItem = () => setItems((prev) => [...prev, { name: '', qty: 1, unitPrice: 0 }]);
  const removeItem = (idx: number) =>
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  const updateItem = (idx: number, field: keyof InvoiceItem, val: string | number) =>
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, [field]: val } : it)));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          title,
          client_name: clientName,
          client_phone: clientPhone,
          client_email: clientEmail,
          due_date: dueDate,
          discount_pct: discountPct,
          tax_pct: taxPct,
          bank_bin: bankBin,
          bank_account_no: bankAcc,
          bank_account_name: bankName,
          notes,
          items,
        }),
      });
      setTitle('');
      setClientName('');
      setClientPhone('');
      setClientEmail('');
      setItems([{ name: 'Hạng mục dịch vụ', qty: 1, unitPrice: 500000 }]);
      setCreating(false);
      await loadInvoices();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PLAN_LIMIT_REACHED') {
        openUpgradeModal(err.message);
      } else {
        setError((err as Error).message);
      }
    }
  };

  const markStatus = async (id: number, status: 'paid' | 'unpaid') => {
    await apiFetch(`/api/invoices/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, confirmManual: true }),
    });
    await loadInvoices();
  };

  const deleteInvoice = async (id: number) => {
    await apiFetch(`/api/invoices/${id}`, { method: 'DELETE' });
    await loadInvoices();
  };

  const copyLink = async (slug: string) => {
    const url = `${window.location.origin}/pay/${slug}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopiedSlug(slug);
    setTimeout(() => setCopiedSlug(''), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white">Báo Giá & Hóa Đơn VietQR Thông Minh</h1>
          <p className="text-sm text-slate-400">
            Tạo link thanh toán chuyên nghiệp (/pay/...) kèm mã VietQR điền sẵn tiền & xuất PDF A4.
            {limit !== null && (
              <span className="ml-2 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                Gói Free: {invoices.length}/{limit} hóa đơn
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:brightness-110"
        >
          <Plus className="h-4 w-4" /> {creating ? 'Đóng Form' : 'Tạo Hóa Đơn VietQR Mới'}
        </button>
      </div>

      {creating && (
        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-3xl border border-emerald-500/30 bg-slate-900/90 p-6"
        >
          <h2 className="text-lg font-bold text-white">Thông Tin Báo Giá / Đề Nghị Thanh Toán</h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Tiêu đề hóa đơn *</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Báo Giá Thiết Kế Website & Chạy Ads Tháng 12"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Tên khách hàng / Công ty *</label>
              <input
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="VD: Anh Tuấn — Shop Gia Dụng"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Số điện thoại / Zalo</label>
              <input
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                placeholder="0909 xxx xxx"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Hạn thanh toán</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
          </div>

          {/* Line Items */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Chi tiết hạng mục
              </label>
              <button
                type="button"
                onClick={addItem}
                className="rounded-lg bg-slate-800 px-3 py-1 text-xs font-bold text-emerald-300 hover:bg-slate-700"
              >
                + Thêm dòng
              </button>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <input
                  required
                  value={it.name}
                  onChange={(e) => updateItem(idx, 'name', e.target.value)}
                  placeholder="Tên hạng mục / sản phẩm"
                  className="col-span-12 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white sm:col-span-6"
                />
                <input
                  type="number"
                  min={1}
                  value={it.qty}
                  onChange={(e) => updateItem(idx, 'qty', Number(e.target.value))}
                  className="col-span-4 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white sm:col-span-2"
                  placeholder="SL"
                />
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={it.unitPrice}
                  onChange={(e) => updateItem(idx, 'unitPrice', Number(e.target.value))}
                  className="col-span-6 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white sm:col-span-3"
                  placeholder="Đơn giá (VNĐ)"
                />
                <button
                  type="button"
                  onClick={() => removeItem(idx)}
                  className="col-span-2 flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950 text-rose-400 hover:bg-rose-500/15 sm:col-span-1"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Chiết khấu (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={discountPct}
                onChange={(e) => setDiscountPct(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">VAT (%)</label>
              <input
                type="number"
                min={0}
                max={30}
                value={taxPct}
                onChange={(e) => setTaxPct(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="sm:col-span-2 flex items-end justify-end rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5">
              <div className="text-right">
                <p className="text-xs text-emerald-300">Tổng cần thanh toán</p>
                <p className="text-2xl font-black text-emerald-400">{formatVnd(totalPreview)}</p>
              </div>
            </div>
          </div>

          {/* Bank Receiving Info */}
          <div className="grid grid-cols-1 gap-4 border-t border-slate-800 pt-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Ngân hàng nhận VietQR</label>
              <select
                value={bankBin}
                onChange={(e) => setBankBin(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              >
                {VIETNAM_BANKS.map((b) => (
                  <option key={b.bin} value={b.bin}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Số tài khoản</label>
              <input
                required
                value={bankAcc}
                onChange={(e) => setBankAcc(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-mono text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Tên chủ tài khoản</label>
              <input
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value.toUpperCase())}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm uppercase text-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Ghi chú gửi khách</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white"
            />
          </div>

          {error && <p className="text-sm text-rose-400">{error}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-300"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
            >
              Tạo & Sinh Link VietQR
            </button>
          </div>
        </form>
      )}

      {/* Invoice List */}
      <div className="space-y-3">
        {invoices.length === 0 ? (
          <div className="rounded-3xl border border-slate-800 bg-slate-900/50 p-10 text-center">
            <FileText className="mx-auto h-10 w-10 text-slate-600" />
            <p className="mt-3 text-sm font-semibold text-slate-300">Chưa có hóa đơn nào.</p>
          </div>
        ) : (
          invoices.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:flex-row sm:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-slate-400">{inv.invoice_number}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                      inv.status === 'paid'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : inv.status === 'notified'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {inv.status === 'paid'
                      ? 'Đã Thanh Toán'
                      : inv.status === 'notified'
                      ? 'Khách Báo Đã CK'
                      : 'Chờ Thanh Toán'}
                  </span>
                  <span className="font-mono text-[11px] text-amber-300/90">Mã CK: {inv.transferMemo || inv.payment_code}</span>
                </div>
                <h3 className="text-base font-bold text-white">{inv.title}</h3>
                <p className="text-xs text-slate-400">
                  Khách: <strong className="text-slate-200">{inv.client_name}</strong> · Tạo lúc{' '}
                  {formatDateTime(inv.created_at)}
                </p>
                {inv.payer_note && (
                  <p className="text-xs text-amber-300">Ghi chú từ khách: "{inv.payer_note}"</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span className="mr-2 text-lg font-black text-emerald-400">{formatVnd(inv.total_vnd)}</span>
                <button
                  type="button"
                  onClick={() => copyLink(inv.slug)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
                >
                  {copiedSlug === inv.slug ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedSlug === inv.slug ? 'Đã chép link' : 'Chép link'}
                </button>
                <a
                  href={`/pay/${inv.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20"
                >
                  Mở VietQR <ExternalLink className="h-3.5 w-3.5" />
                </a>
                {inv.status !== 'paid' && (
                  <button
                    type="button"
                    onClick={() => markStatus(inv.id, 'paid')}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Đã nhận tiền
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => deleteInvoice(inv.id)}
                  className="rounded-xl border border-slate-800 p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
