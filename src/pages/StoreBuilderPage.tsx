import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Package,
  Palette,
  Plus,
  ShoppingBag,
  Trash2,
  Users,
} from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../lib/authContext';
import { formatDateTime, formatVnd, VIETNAM_BANKS } from '../lib/banks';

interface StoreProfile {
  handle: string;
  display_name: string;
  headline: string;
  bio: string;
  avatar_emoji: string;
  theme: string;
  cta_text: string;
  social_tiktok: string;
  social_facebook: string;
  social_zalo: string;
  social_website: string;
  bank_bin: string;
  bank_account_no: string;
  bank_account_name: string;
  views_count: number;
}

interface StoreProduct {
  id: number;
  title: string;
  subtitle: string;
  description: string;
  badge: string;
  cover_emoji: string;
  price_vnd: number;
  compare_price_vnd: number;
  delivery_url: string;
  delivery_note: string;
  sales_count: number;
}

interface ShortLink {
  id: number;
  code: string;
  title: string;
  target_url: string;
  badge: string;
  price_label: string;
  clicks_count: number;
  unique_clicks_count: number;
}

interface StoreOrder {
  id: number;
  order_code: string;
  product_title: string;
  buyer_name: string;
  buyer_contact: string;
  amount_vnd: number;
  status: 'pending' | 'paid';
  payer_note: string;
  created_at: number;
}

interface StoreLead {
  id: number;
  name: string;
  contact: string;
  note: string;
  source: string;
  created_at: number;
}

export function StoreBuilderPage() {
  const { openUpgradeModal } = useAuth();
  const [tab, setTab] = useState<'products' | 'links' | 'orders' | 'leads' | 'design'>('products');
  const [profile, setProfile] = useState<StoreProfile | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [links, setLinks] = useState<ShortLink[]>([]);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [leads, setLeads] = useState<StoreLead[]>([]);
  const [limits, setLimits] = useState<{ products: number | null; links: number | null }>({
    products: null,
    links: null,
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [copiedCode, setCopiedCode] = useState('');

  // Product Form
  const [pTitle, setPTitle] = useState('');
  const [pSub, setPSub] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pBadge, setPBadge] = useState('BEST SELLER');
  const [pEmoji, setPEmoji] = useState('🔥');
  const [pPrice, setPPrice] = useState(149000);
  const [pCompare, setPCompare] = useState(299000);
  const [pDeliveryUrl, setPDeliveryUrl] = useState('');
  const [pDeliveryNote, setPDeliveryNote] = useState('Cảm ơn bạn đã mua! Bấm nút bên trên để tải trọn bộ file.');

  // Short Link Form
  const [lTitle, setLTitle] = useState('');
  const [lUrl, setLUrl] = useState('');
  const [lCode, setLCode] = useState('');
  const [lBadge, setLBadge] = useState('DEAL HOT');
  const [lPrice, setLPrice] = useState('');

  const load = async () => {
    const data = await apiFetch<{
      profile: StoreProfile;
      products: StoreProduct[];
      links: ShortLink[];
      orders: StoreOrder[];
      leads: StoreLead[];
      limits: { products: number | null; links: number | null };
    }>('/api/store/dashboard');
    setProfile(data.profile);
    setProducts(data.products);
    setLinks(data.links);
    setOrders(data.orders);
    setLeads(data.leads);
    setLimits(data.limits);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const flash = (text: string) => {
    setMsg(text);
    setErr('');
    setTimeout(() => setMsg(''), 3000);
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await apiFetch('/api/store/profile', {
        method: 'PUT',
        body: JSON.stringify(profile),
      });
      flash('✓ Đã lưu cấu hình Bio-Store & Tài khoản VietQR!');
      await load();
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const addProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/api/store/products', {
        method: 'POST',
        body: JSON.stringify({
          title: pTitle,
          subtitle: pSub,
          description: pDesc,
          badge: pBadge,
          cover_emoji: pEmoji,
          price_vnd: pPrice,
          compare_price_vnd: pCompare,
          delivery_url: pDeliveryUrl,
          delivery_note: pDeliveryNote,
        }),
      });
      setPTitle('');
      setPSub('');
      setPDesc('');
      setPDeliveryUrl('');
      flash('✓ Đã đăng sản phẩm số lên Bio-Store!');
      await load();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PLAN_LIMIT_REACHED') {
        openUpgradeModal(error.message);
      } else {
        setErr((error as Error).message);
      }
    }
  };

  const deleteProduct = async (id: number) => {
    await apiFetch(`/api/store/products/${id}`, { method: 'DELETE' });
    await load();
  };

  const addLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/api/store/links', {
        method: 'POST',
        body: JSON.stringify({
          title: lTitle,
          target_url: lUrl,
          code: lCode,
          badge: lBadge,
          price_label: lPrice,
        }),
      });
      setLTitle('');
      setLUrl('');
      setLCode('');
      setLPrice('');
      flash('✓ Đã tạo link Affiliate rút gọn có đo click!');
      await load();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PLAN_LIMIT_REACHED') {
        openUpgradeModal(error.message);
      } else {
        setErr((error as Error).message);
      }
    }
  };

  const deleteLink = async (id: number) => {
    await apiFetch(`/api/store/links/${id}`, { method: 'DELETE' });
    await load();
  };

  const approveOrder = async (id: number) => {
    await apiFetch(`/api/store/orders/${id}/approve`, { method: 'POST' });
    flash('✓ Đã duyệt đơn hàng & mở khóa link tải cho khách!');
    await load();
  };

  const exportLeadsCsv = () => {
    const header = 'Ten,LienHe,GhiChu,Nguon,ThoiGian\n';
    const rows = leads
      .map(
        (l) =>
          `"${l.name.replace(/"/g, '""')}","${l.contact.replace(/"/g, '""')}","${l.note.replace(/"/g, '""')}","${l.source}","${formatDateTime(l.created_at)}"`
      )
      .join('\n');
    const blob = new Blob(['\ufeff' + header + rows], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cashkit-leads-${profile?.handle || 'store'}.csv`;
    a.click();
  };

  const copyShortLink = async (code: string) => {
    await navigator.clipboard.writeText(`${window.location.origin}/r/${code}`).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(''), 1800);
  };

  const publicStoreUrl = profile ? `${window.location.origin}/u/${profile.handle}` : '';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white">Bio-Store, Sản Phẩm Số & Link Affiliate</h1>
          <p className="text-sm text-slate-400">
            Bán Ebook/Template/Prompt giao link tự động sau VietQR & đo click Affiliate Shopee/TikTok.
          </p>
        </div>

        {profile && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(publicStoreUrl).catch(() => {});
                flash('✓ Đã copy link gian hàng Bio-Store!');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
            >
              <Copy className="h-3.5 w-3.5" /> /u/{profile.handle}
            </button>
            <a
              href={`/u/${profile.handle}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
            >
              Mở Gian Hàng Live <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-4 py-2.5 text-xs font-bold text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-4 py-2.5 text-xs font-bold text-rose-300">
          {err}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: 'products', label: `Sản Phẩm Số (${products.length})`, icon: Package },
          { id: 'links', label: `Link Affiliate (${links.length})`, icon: Link2 },
          { id: 'orders', label: `Đơn Mua Hàng (${orders.length})`, icon: ShoppingBag },
          { id: 'leads', label: `Khách Lead (${leads.length})`, icon: Users },
          { id: 'design', label: 'Giao Diện & Ngân Hàng', icon: Palette },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === t.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DIGITAL PRODUCTS */}
      {tab === 'products' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[400px_1fr]">
          <form onSubmit={addProduct} className="space-y-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-white">Đăng Sản Phẩm Số Mới</h2>
              {limits.products !== null && (
                <span className="text-[11px] font-bold text-amber-300">
                  Free: {products.length}/{limits.products}
                </span>
              )}
            </div>
            <input
              required
              value={pTitle}
              onChange={(e) => setPTitle(e.target.value)}
              placeholder="Tên sản phẩm (VD: Bộ 200 Prompt TikTok)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <input
              value={pSub}
              onChange={(e) => setPSub(e.target.value)}
              placeholder="Mô tả ngắn 1 dòng"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <textarea
              rows={2}
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
              placeholder="Chi tiết quyền lợi khách nhận được..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-400">Giá bán (VNĐ, 0 = Tặng free)</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={pPrice}
                  onChange={(e) => setPPrice(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Giá gốc gạch ngang</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={pCompare}
                  onChange={(e) => setPCompare(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                value={pEmoji}
                onChange={(e) => setPEmoji(e.target.value)}
                placeholder="🔥"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-center text-sm text-white"
              />
              <input
                value={pBadge}
                onChange={(e) => setPBadge(e.target.value)}
                placeholder="Nhãn (VD: HOT)"
                className="col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-emerald-300">
                Link tải bí mật (Chỉ mở khóa sau khi khách trả tiền!)
              </label>
              <input
                required
                value={pDeliveryUrl}
                onChange={(e) => setPDeliveryUrl(e.target.value)}
                placeholder="https://drive.google.com/... hoặc link Notion"
                className="mt-1 w-full rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <textarea
              rows={2}
              value={pDeliveryNote}
              onChange={(e) => setPDeliveryNote(e.target.value)}
              placeholder="Hướng dẫn sau khi mua (VD: Mật khẩu giải nén...)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" /> Đăng Bán Lên Bio-Store
            </button>
          </form>

          <div className="space-y-3">
            {products.map((p) => (
              <div
                key={p.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:flex-row sm:items-center"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-2xl">
                    {p.cover_emoji}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-white">{p.title}</h3>
                      {p.badge && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          {p.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">{p.subtitle}</p>
                    <p className="mt-1 text-xs text-emerald-400">
                      Giá: <strong>{p.price_vnd === 0 ? 'MIỄN PHÍ' : formatVnd(p.price_vnd)}</strong> · Đã bán:{' '}
                      {p.sales_count}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteProduct(p.id)}
                  className="self-end rounded-xl border border-slate-800 p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 sm:self-center"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: AFFILIATE SHORT LINKS */}
      {tab === 'links' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[380px_1fr]">
          <form onSubmit={addLink} className="space-y-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-white">Tạo Link Affiliate Rút Gọn</h2>
              {limits.links !== null && (
                <span className="text-[11px] font-bold text-amber-300">
                  Free: {links.length}/{limits.links}
                </span>
              )}
            </div>
            <input
              required
              value={lTitle}
              onChange={(e) => setLTitle(e.target.value)}
              placeholder="Tên deal / sản phẩm Shopee, TikTok..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <input
              required
              type="url"
              value={lUrl}
              onChange={(e) => setLUrl(e.target.value)}
              placeholder="https://shope.ee/..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={lCode}
                onChange={(e) => setLCode(e.target.value)}
                placeholder="Slug (tuỳ chọn)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
              <input
                value={lPrice}
                onChange={(e) => setLPrice(e.target.value)}
                placeholder="Giá hiển thị (VD: 299k)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <input
              value={lBadge}
              onChange={(e) => setLBadge(e.target.value)}
              placeholder="Nhãn nổi bật (VD: DEAL -40%)"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
            >
              <Plus className="h-4 w-4" /> Tạo Link Đo Click (/r/...)
            </button>
          </form>

          <div className="space-y-3">
            {links.map((l) => (
              <div
                key={l.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <h3 className="truncate font-bold text-white">{l.title}</h3>
                  <p className="font-mono text-xs text-emerald-400">/r/{l.code}</p>
                  <p className="truncate text-[11px] text-slate-500">→ {l.target_url}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="rounded-xl bg-slate-950 px-3 py-1.5 text-center">
                    <p className="text-sm font-black text-white">{l.clicks_count}</p>
                    <p className="text-[10px] text-slate-400">Clicks ({l.unique_clicks_count} duy nhất)</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyShortLink(l.code)}
                    className="rounded-xl bg-slate-800 p-2.5 text-slate-200 hover:bg-slate-700"
                  >
                    {copiedCode === l.code ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteLink(l.id)}
                    className="rounded-xl border border-slate-800 p-2.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: CUSTOMER DIGITAL ORDERS */}
      {tab === 'orders' && (
        <div className="space-y-3">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
              Chưa có đơn hàng sản phẩm số nào. Chia sẻ link /u/{profile?.handle} lên TikTok/Facebook để bắt đầu nhận đơn!
            </div>
          ) : (
            orders.map((o) => (
              <div
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-amber-300">{o.order_code}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        o.status === 'paid' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {o.status === 'paid' ? 'Đã Giao Link' : 'Chờ Thanh Toán'}
                    </span>
                  </div>
                  <p className="mt-1 font-bold text-white">{o.product_title}</p>
                  <p className="text-xs text-slate-400">
                    Khách: {o.buyer_name} ({o.buyer_contact}) · {formatDateTime(o.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-base font-black text-emerald-400">
                    {formatVnd(o.amount_vnd)}
                  </span>
                  {o.status !== 'paid' && (
                    <button
                      type="button"
                      onClick={() => approveOrder(o.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt & Mở Link Tải
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 4: LEADS CRM */}
      {tab === 'leads' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-400">Danh sách khách để lại Zalo / Email trên Bio-Store của bạn</p>
            <button
              type="button"
              onClick={exportLeadsCsv}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" /> Xuất CSV Excel
            </button>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-900 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Khách hàng</th>
                  <th className="px-4 py-3">Zalo / Email</th>
                  <th className="px-4 py-3">Ghi chú</th>
                  <th className="px-4 py-3">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 bg-slate-950/50">
                {leads.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-semibold text-white">{l.name}</td>
                    <td className="px-4 py-3 font-mono text-emerald-300">{l.contact}</td>
                    <td className="px-4 py-3 text-xs text-slate-300">{l.note || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(l.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: DESIGN & BANK CONFIG */}
      {tab === 'design' && profile && (
        <form onSubmit={saveProfile} className="space-y-5 rounded-3xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Đường dẫn gian hàng (/u/...)</label>
              <input
                value={profile.handle}
                onChange={(e) => setProfile({ ...profile, handle: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Tên hiển thị Bio-Store</label>
              <input
                value={profile.display_name}
                onChange={(e) => setProfile({ ...profile, display_name: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Slogan ngắn</label>
              <input
                value={profile.headline}
                onChange={(e) => setProfile({ ...profile, headline: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Giao diện màu (Theme)</label>
              <select
                value={profile.theme}
                onChange={(e) => setProfile({ ...profile, theme: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
              >
                <option value="emerald">Emerald Luxe (Xanh Ngọc Sang Trọng)</option>
                <option value="midnight">Midnight Gold (Đen Vàng VIP)</option>
                <option value="ocean">Ocean Minimal (Xanh Biển Hiện Đại)</option>
                <option value="sunset">Sunset Creator (Cam Đỏ Bùng Nổ)</option>
                <option value="royal">Royal Purple (Tím Sáng Tạo)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Giới thiệu ngắn (Bio)</label>
            <textarea
              rows={2}
              value={profile.bio}
              onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white"
            />
          </div>

          <div className="border-t border-slate-800 pt-4">
            <h3 className="mb-3 text-sm font-bold text-amber-300">Tài Khoản Ngân Hàng Nhận Tiền Bán Sản Phẩm Số (VietQR)</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <select
                value={profile.bank_bin}
                onChange={(e) => setProfile({ ...profile, bank_bin: e.target.value })}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
              >
                {VIETNAM_BANKS.map((b) => (
                  <option key={b.bin} value={b.bin}>
                    {b.name}
                  </option>
                ))}
              </select>
              <input
                value={profile.bank_account_no}
                onChange={(e) => setProfile({ ...profile, bank_account_no: e.target.value })}
                placeholder="Số tài khoản nhận tiền"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-mono text-white"
              />
              <input
                value={profile.bank_account_name}
                onChange={(e) => setProfile({ ...profile, bank_account_name: e.target.value.toUpperCase() })}
                placeholder="TÊN CHỦ TÀI KHOẢN"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm uppercase text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            className="rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
          >
            Lưu Thay Đổi Bio-Store
          </button>
        </form>
      )}
    </div>
  );
}
