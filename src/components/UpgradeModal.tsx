import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  ExternalLink,
  Loader2,
  Sparkles,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { apiFetch } from '../lib/api';
import { formatVnd } from '../lib/banks';
import { VietQRCard } from './VietQRCard';

interface CheckoutOrderResp {
  order: {
    id: number;
    order_code: string;
    plan_target: 'pro' | 'lifetime';
    base_amount_vnd: number;
    discount_vnd: number;
    final_amount_vnd: number;
    coupon_code: string | null;
    status: 'pending' | 'paid' | 'cancelled';
  };
  transferMemo?: string;
  vietQrUrl: string;
  bank: {
    bin: string;
    shortName: string;
    name: string;
    accountNo: string;
    accountName: string;
  };
}

export function UpgradeModal() {
  const {
    user,
    plans,
    demoMode,
    upgradeModalOpen,
    upgradeReason,
    closeUpgradeModal,
    refreshUser,
  } = useAuth();

  const [selectedPlan, setSelectedPlan] = useState<'pro' | 'lifetime'>('lifetime');
  const [couponInput, setCouponInput] = useState('');
  const [couponApplied, setCouponApplied] = useState<{
    code: string;
    discountPct: number;
    finalAmountVnd: number;
  } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [checkoutData, setCheckoutData] = useState<CheckoutOrderResp | null>(null);
  const [loading, setLoading] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [paidSuccess, setPaidSuccess] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!upgradeModalOpen) {
      setCheckoutData(null);
      setPaidSuccess(false);
      setError('');
      setCouponError('');
    }
  }, [upgradeModalOpen]);

  // Live 3-second polling when VietQR order is pending
  useEffect(() => {
    if (!checkoutData || checkoutData.order.status === 'paid' || paidSuccess) return;
    const code = checkoutData.order.order_code;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<{ order: { status: string } }>(
          `/api/billing/orders/${encodeURIComponent(code)}`
        );
        if (res.order.status === 'paid') {
          setPaidSuccess(true);
          await refreshUser();
        }
      } catch {
        // ignore polling blip
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [checkoutData, paidSuccess, refreshUser]);

  if (!upgradeModalOpen) return null;

  const basePrice =
    selectedPlan === 'pro'
      ? plans?.proMonthlyVnd ?? 99000
      : plans?.lifetimeVnd ?? 499000;
  const displayFinalPrice = couponApplied
    ? Math.max(0, basePrice - Math.round((basePrice * couponApplied.discountPct) / 100))
    : basePrice;

  const applyCoupon = async (overrideCode?: string) => {
    const code = (overrideCode ?? couponInput).trim().toUpperCase();
    if (!code) return;
    setCouponInput(code);
    setCouponError('');
    try {
      const res = await apiFetch<{
        code: string;
        discountPct: number;
        finalAmountVnd: number;
      }>('/api/billing/validate-coupon', {
        method: 'POST',
        body: JSON.stringify({ code, planTarget: selectedPlan }),
      });
      setCouponApplied(res);
    } catch (err) {
      setCouponApplied(null);
      setCouponError((err as Error).message);
    }
  };

  const handleCreateCheckout = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<CheckoutOrderResp>('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({
          planTarget: selectedPlan,
          couponCode: couponApplied?.code || undefined,
        }),
      });
      setCheckoutData(data);
      if (data.order.status === 'paid') {
        setPaidSuccess(true);
        await refreshUser();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleDemoPay = async () => {
    if (!checkoutData) return;
    setSimulating(true);
    setError('');
    try {
      await apiFetch(`/api/billing/demo-pay/${encodeURIComponent(checkoutData.order.order_code)}`, {
        method: 'POST',
      });
      setPaidSuccess(true);
      await refreshUser();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSimulating(false);
    }
  };

  const globalUrl =
    selectedPlan === 'pro' ? plans?.lemonsqueezyProUrl : plans?.lemonsqueezyLifetimeUrl;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-700/80 bg-slate-900 p-6 shadow-2xl">
        <button
          type="button"
          onClick={closeUpgradeModal}
          className="absolute right-4 top-4 rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
          aria-label="Đóng"
        >
          <X className="h-5 w-5" />
        </button>

        {paidSuccess ? (
          <div className="py-8 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
              <CheckCircle2 className="h-10 w-10" />
            </div>
            <h3 className="text-2xl font-bold text-white">Kích Hoạt Gói Thành Công! 🎉</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-300">
              Tài khoản <strong className="text-emerald-400">{user?.email}</strong> đã được mở khóa toàn bộ
              tính năng không giới hạn: Xuất 50+ ảnh Batch ZIP 4K, Hóa đơn VietQR vô hạn, Bio-Store không giới
              hạn sản phẩm số & xóa logo CashKit!
            </p>
            <button
              type="button"
              onClick={closeUpgradeModal}
              className="mt-6 rounded-xl bg-emerald-500 px-6 py-3 font-bold text-slate-950 hover:bg-emerald-400"
            >
              Bắt Đầu Kiếm Tiền Ngay
            </button>
          </div>
        ) : !checkoutData ? (
          <div>
            <div className="flex items-center gap-2 text-amber-400">
              <Crown className="h-5 w-5" />
              <span className="text-xs font-bold uppercase tracking-wider">Mở Khóa Toàn Bộ Sức Mạnh</span>
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white">Nâng Cấp Tài Khoản CashKit Pro</h2>
            {upgradeReason && (
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
                {upgradeReason}
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setSelectedPlan('pro')}
                className={`rounded-2xl border p-4 text-left transition ${
                  selectedPlan === 'pro'
                    ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                    : 'border-slate-700 bg-slate-950/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">Gói Pro Tháng</span>
                  <span className="text-xs text-slate-400">Linh hoạt</span>
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-2xl font-extrabold text-white">
                    {formatVnd(plans?.proMonthlyVnd ?? 99000)}
                  </span>
                  <span className="text-xs text-slate-400">/ tháng</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-400">
                  Mở khóa toàn bộ Studio 4K, Bio-Store & Hóa đơn không giới hạn trong 30 ngày.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSelectedPlan('lifetime')}
                className={`relative rounded-2xl border p-4 text-left transition ${
                  selectedPlan === 'lifetime'
                    ? 'border-amber-400 bg-amber-500/10 ring-1 ring-amber-400'
                    : 'border-slate-700 bg-slate-950/60 hover:border-slate-600'
                }`}
              >
                <span className="absolute -top-2.5 right-3 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-slate-950">
                  Best Seller — Mua 1 Lần Dùng Mãi
                </span>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">Founder Lifetime</span>
                  <Sparkles className="h-4 w-4 text-amber-400" />
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-2xl font-extrabold text-amber-300">
                    {formatVnd(plans?.lifetimeVnd ?? 499000)}
                  </span>
                  <span className="text-xs text-slate-400">/ trọn đời</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-300">
                  Trả 1 lần duy nhất, hưởng mọi bản cập nhật tương lai + Xóa branding trên Bio-Store!
                </p>
              </button>
            </div>

            {/* Coupon Input */}
            <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  <Tag className="h-3.5 w-3.5 text-emerald-400" /> Mã giảm giá / Voucher
                </label>
                <button
                  type="button"
                  onClick={() => applyCoupon('LAUNCH50')}
                  className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/25"
                >
                  Dùng nhanh mã LAUNCH50 (-50%)
                </button>
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Nhập mã (VD: LAUNCH50)"
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-mono uppercase text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => applyCoupon()}
                  className="rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
                >
                  Áp dụng
                </button>
              </div>
              {couponApplied && (
                <p className="mt-2 text-xs font-medium text-emerald-400">
                  ✓ Đã áp mã <strong>{couponApplied.code}</strong>: giảm {couponApplied.discountPct}%!
                </p>
              )}
              {couponError && <p className="mt-2 text-xs text-rose-400">{couponError}</p>}
            </div>

            {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}

            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs text-slate-400">Tổng thanh toán</p>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-emerald-400">
                    {formatVnd(displayFinalPrice)}
                  </span>
                  {couponApplied && (
                    <span className="text-sm text-slate-500 line-through">{formatVnd(basePrice)}</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {globalUrl && (
                  <a
                    href={globalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    Thanh toán USD <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCreateCheckout}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-6 py-3 text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110 disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                  Tạo Mã VietQR Thanh Toán
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold text-white">Quét Mã VietQR Để Kích Hoạt Ngay</h3>
                <p className="text-xs text-slate-400">
                  Hệ thống tự động kiểm tra giao dịch mỗi 3 giây qua SePay/Casso Webhook.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang chờ chuyển khoản
              </span>
            </div>

            <VietQRCard
              vietQrUrl={checkoutData.vietQrUrl}
              bankShortName={checkoutData.bank.shortName}
              accountNo={checkoutData.bank.accountNo}
              accountName={checkoutData.bank.accountName}
              amountVnd={checkoutData.order.final_amount_vnd}
              memo={checkoutData.transferMemo || checkoutData.order.order_code}
            />

            {error && <p className="text-sm text-rose-400">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCheckoutData(null)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                ← Chọn gói khác
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {plans?.supportFacebook && (
                  <a
                    href={plans.supportFacebook}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
                  >
                    Đã CK? Nhắn Facebook duyệt nhanh <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}

                {demoMode && (
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={handleDemoPay}
                    className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300 disabled:opacity-60"
                  >
                    {simulating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Giả Lập Chuyển Khoản Thành Công (Chế Độ Demo)
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
