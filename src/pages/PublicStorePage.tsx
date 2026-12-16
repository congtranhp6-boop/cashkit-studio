import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Gift,
  Loader2,
  Lock,
  Send,
  ShoppingBag,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatVnd } from '../lib/banks';
import { VietQRCard } from '../components/VietQRCard';

interface PublicProduct {
  id: number;
  title: string;
  subtitle: string;
  description: string;
  badge: string;
  cover_emoji: string;
  price_vnd: number;
  compare_price_vnd: number;
  sales_count: number;
}

interface PublicStoreResp {
  profile: {
    handle: string;
    display_name: string;
    headline: string;
    bio: string;
    avatar_emoji: string;
    theme: string;
    cta_text: string;
    social_facebook?: string;
    views_count: number;
  };
  products: PublicProduct[];
  links: Array<{
    id: number;
    code: string;
    title: string;
    badge: string;
    price_label: string;
    clicks_count: number;
  }>;
  ownerRefCode: string;
  showBranding: boolean;
  demoMode: boolean;
}

interface StoreCheckoutState {
  order: {
    order_code: string;
    amount_vnd: number;
    status: 'pending' | 'paid';
  };
  product: { title: string; cover_emoji: string };
  bank: { shortName: string; accountNo: string; accountName: string };
  transferMemo?: string;
  vietQrUrl: string;
  delivery: { url: string; note: string } | null;
}

const THEME_BG: Record<string, string> = {
  emerald: 'from-emerald-950 via-slate-950 to-slate-950',
  midnight: 'from-amber-950/60 via-slate-950 to-black',
  ocean: 'from-sky-950 via-slate-950 to-slate-950',
  sunset: 'from-orange-950/70 via-slate-950 to-slate-950',
  royal: 'from-purple-950/70 via-slate-950 to-slate-950',
};

export function PublicStorePage() {
  const { handle } = useParams();
  const [data, setData] = useState<PublicStoreResp | null>(null);
  const [notFound, setNotFound] = useState(false);

  // Buying Modal
  const [buyingProduct, setBuyingProduct] = useState<PublicProduct | null>(null);
  const [buyerName, setBuyerName] = useState('');
  const [buyerContact, setBuyerContact] = useState('');
  const [checkout, setCheckout] = useState<StoreCheckoutState | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Lead Form
  const [leadName, setLeadName] = useState('');
  const [leadContact, setLeadContact] = useState('');
  const [leadSent, setLeadSent] = useState(false);

  useEffect(() => {
    apiFetch<PublicStoreResp>(`/api/public/store/${encodeURIComponent(handle || '')}`)
      .then(setData)
      .catch(() => setNotFound(true));
  }, [handle]);

  // Poll store order status every 3s while pending
  useEffect(() => {
    if (!checkout || checkout.order.status === 'paid') return;
    const code = checkout.order.order_code;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<{
          order: { order_code: string; amount_vnd: number; status: 'pending' | 'paid' };
          delivery: { url: string; note: string } | null;
        }>(`/api/public/store-orders/${encodeURIComponent(code)}`);
        if (res.order.status === 'paid' && res.delivery) {
          setCheckout((prev) =>
            prev ? { ...prev, order: res.order, delivery: res.delivery } : prev
          );
        }
      } catch {
        // ignore
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [checkout]);

  const startCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!buyingProduct || !data) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<StoreCheckoutState>(
        `/api/public/store/${encodeURIComponent(data.profile.handle)}/checkout`,
        {
          method: 'POST',
          body: JSON.stringify({
            productId: buyingProduct.id,
            buyerName,
            buyerContact,
          }),
        }
      );
      setCheckout(res);
    } finally {
      setSubmitting(false);
    }
  };

  const simulateStorePay = async () => {
    if (!checkout) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ delivery: { url: string; note: string } }>(
        `/api/public/store-orders/${encodeURIComponent(checkout.order.order_code)}/demo-pay`,
        { method: 'POST' }
      );
      setCheckout((prev) =>
        prev
          ? {
              ...prev,
              order: { ...prev.order, status: 'paid' },
              delivery: res.delivery,
            }
          : prev
      );
    } finally {
      setSubmitting(false);
    }
  };

  const submitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    await apiFetch(`/api/public/store/${encodeURIComponent(data.profile.handle)}/lead`, {
      method: 'POST',
      body: JSON.stringify({ name: leadName, contact: leadContact }),
    });
    setLeadSent(true);
    setLeadName('');
    setLeadContact('');
  };

  if (notFound) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-white">
        <h1 className="text-2xl font-black">Gian hàng không tồn tại</h1>
        <Link to="/" className="mt-4 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950">
          Tạo Bio-Store của riêng bạn
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400">
        Đang mở gian hàng...
      </div>
    );
  }

  const bgGradient = THEME_BG[data.profile.theme] || THEME_BG.emerald;

  return (
    <div className={`min-h-screen bg-gradient-to-b ${bgGradient} px-4 py-10 text-slate-100`}>
      <div className="mx-auto max-w-xl space-y-6">
        {/* Creator Header */}
        <div className="text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl border border-emerald-500/30 bg-slate-900/90 text-4xl shadow-xl">
            {data.profile.avatar_emoji}
          </div>
          <h1 className="mt-4 text-2xl font-black text-white">{data.profile.display_name}</h1>
          {data.profile.headline && (
            <p className="mt-1 text-sm font-semibold text-emerald-400">{data.profile.headline}</p>
          )}
          {data.profile.bio && (
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-300">{data.profile.bio}</p>
          )}
          {data.profile.social_facebook && (
            <div className="mt-3">
              <a
                href={data.profile.social_facebook}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-4 py-1.5 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
              >
                💬 Nhắn Facebook Hỗ Trợ Trực Tiếp <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* Digital Products Section */}
        {data.products.length > 0 && (
          <div className="space-y-3">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <ShoppingBag className="h-3.5 w-3.5" /> Sản Phẩm Số — Nhận Link Tải Tự Động 24/7
            </p>
            {data.products.map((p) => (
              <div
                key={p.id}
                className="rounded-3xl border border-slate-800 bg-slate-900/85 p-5 shadow-xl transition hover:border-emerald-500/40"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-3xl">
                    {p.cover_emoji}
                  </div>
                  <div className="min-w-0 flex-1">
                    {p.badge && (
                      <span className="inline-block rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-300">
                        {p.badge}
                      </span>
                    )}
                    <h2 className="mt-1 text-base font-extrabold text-white">{p.title}</h2>
                    {p.subtitle && <p className="text-xs font-medium text-emerald-300">{p.subtitle}</p>}
                    {p.description && <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{p.description}</p>}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-800/80 pt-3.5">
                  <div>
                    <span className="text-lg font-black text-emerald-400">
                      {p.price_vnd === 0 ? 'MIỄN PHÍ 0Đ' : formatVnd(p.price_vnd)}
                    </span>
                    {p.compare_price_vnd > p.price_vnd && (
                      <span className="ml-2 text-xs text-slate-500 line-through">
                        {formatVnd(p.compare_price_vnd)}
                      </span>
                    )}
                    <p className="text-[10px] text-slate-500">{p.sales_count} lượt nhận</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBuyingProduct(p);
                      setCheckout(null);
                    }}
                    className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-2.5 text-xs font-black text-slate-950 hover:brightness-110"
                  >
                    {p.price_vnd === 0 ? 'Nhận Miễn Phí →' : 'Mua Ngay (VietQR) →'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tracked Affiliate Links */}
        {data.links.length > 0 && (
          <div className="space-y-2.5">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-400">
              <Sparkles className="h-3.5 w-3.5" /> Deal Chọn Lọc & Công Cụ Khuyên Dùng
            </p>
            {data.links.map((l) => (
              <a
                key={l.id}
                href={`/r/${l.code}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 px-4 py-3.5 transition hover:border-amber-400/50 hover:bg-slate-900"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {l.badge && (
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                        {l.badge}
                      </span>
                    )}
                    {l.price_label && (
                      <span className="text-xs font-bold text-amber-300">{l.price_label}</span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-sm font-bold text-white">{l.title}</p>
                </div>
                <ExternalLink className="h-4 w-4 shrink-0 text-slate-400" />
              </a>
            ))}
          </div>
        )}

        {/* Lead Capture Card */}
        <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2 text-emerald-400">
            <Gift className="h-4 w-4" />
            <span className="text-xs font-bold uppercase tracking-wider">Nhận Tài Liệu & Ưu Đãi Sớm</span>
          </div>
          <p className="mt-1 text-sm font-bold text-white">
            {data.profile.cta_text || 'Đăng ký nhận tài liệu & mã giảm giá mới nhất'}
          </p>
          {leadSent ? (
            <div className="mt-3 rounded-xl bg-emerald-500/15 px-4 py-3 text-xs font-bold text-emerald-300">
              ✓ Đăng ký thành công! Shop sẽ gửi ưu đãi tới bạn sớm nhất.
            </div>
          ) : (
            <form onSubmit={submitLead} className="mt-3 space-y-2.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  required
                  value={leadName}
                  onChange={(e) => setLeadName(e.target.value)}
                  placeholder="Tên của bạn"
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <input
                  required
                  value={leadContact}
                  onChange={(e) => setLeadContact(e.target.value)}
                  placeholder="Số Zalo hoặc Email"
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700"
              >
                <Send className="h-3.5 w-3.5" /> Đăng Ký Nhận Ngay
              </button>
            </form>
          )}
        </div>

        {/* Viral Growth Footer */}
        <div className="pt-4 text-center">
          <Link
            to={`/?ref=${data.ownerRefCode || 'CASHKIT'}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900/90 px-4 py-2 text-xs text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300"
          >
            <Zap className="h-3.5 w-3.5 text-emerald-400" />
            {data.showBranding
              ? 'Tạo Bio-Store bán hàng nhận VietQR miễn phí với CashKit Studio →'
              : 'Vận hành trên CashKit Studio'}
          </Link>
        </div>
      </div>

      {/* Product Checkout & Auto Delivery Modal */}
      {buyingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
          <div className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <button
              type="button"
              onClick={() => {
                setBuyingProduct(null);
                setCheckout(null);
              }}
              className="absolute right-4 top-4 rounded-xl p-2 text-slate-400 hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>

            {!checkout ? (
              <form onSubmit={startCheckout} className="space-y-4">
                <div className="flex items-center gap-3">
                  <span className="text-3xl">{buyingProduct.cover_emoji}</span>
                  <div>
                    <h3 className="font-bold text-white">{buyingProduct.title}</h3>
                    <p className="text-sm font-black text-emerald-400">
                      {buyingProduct.price_vnd === 0 ? 'MIỄN PHÍ 0Đ' : formatVnd(buyingProduct.price_vnd)}
                    </p>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Họ tên của bạn *</label>
                  <input
                    required
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">Zalo hoặc Email nhận tài liệu *</label>
                  <input
                    required
                    value={buyerContact}
                    onChange={(e) => setBuyerContact(e.target.value)}
                    placeholder="09xx xxx xxx hoặc email@gmail.com"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                  {buyingProduct.price_vnd === 0 ? 'Mở Khóa Link Tải Ngay' : 'Tiếp Tục Thanh Toán VietQR'}
                </button>
              </form>
            ) : checkout.order.status === 'paid' && checkout.delivery ? (
              <div className="space-y-4 py-4 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
                <h3 className="text-xl font-black text-white">Đã Mở Khóa Sản Phẩm Thành Công! 🎉</h3>
                <p className="text-xs text-slate-300">{checkout.delivery.note}</p>
                <a
                  href={checkout.delivery.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-4 w-4" /> Mở / Tải Sản Phẩm Ngay
                </a>
                <p className="font-mono text-[11px] text-slate-500">
                  Mã đơn của bạn: {checkout.order.order_code}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-white">Quét VietQR Để Tự Động Mở Link Tải</h3>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Chờ CK
                  </span>
                </div>
                <VietQRCard
                  compact
                  vietQrUrl={checkout.vietQrUrl}
                  bankShortName={checkout.bank.shortName}
                  accountNo={checkout.bank.accountNo}
                  accountName={checkout.bank.accountName}
                  amountVnd={checkout.order.amount_vnd}
                  memo={checkout.transferMemo || checkout.order.order_code}
                />
                {data.profile.social_facebook && (
                  <a
                    href={data.profile.social_facebook}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
                  >
                    💬 Đã chuyển khoản? Nhắn Facebook duyệt mở file ngay <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                {data.demoMode && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={simulateStorePay}
                    className="w-full rounded-xl bg-amber-400 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
                  >
                    ⚡ Giả Lập Thanh Toán Thành Công & Mở Link Tải (Demo)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
