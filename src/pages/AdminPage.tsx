import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  DollarSign,
  Plus,
  Save,
  ShieldAlert,
  Tag,
  Users,
  Webhook,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/authContext';
import { formatDateTime, formatVnd, VIETNAM_BANKS } from '../lib/banks';

interface AdminOverview {
  kpis: {
    revTotalVnd: number;
    rev30dVnd: number;
    storeGmvVnd: number;
    pendingOrdersCount: number;
    totalClicks: number;
    total: number;
    freeCount: number;
    proCount: number;
    lifetimeCount: number;
  };
  orders: Array<{
    id: number;
    order_code: string;
    user_name: string;
    user_email: string;
    plan_target: string;
    final_amount_vnd: number;
    coupon_code: string | null;
    status: string;
    webhook_ref: string | null;
    created_at: number;
  }>;
  users: Array<{
    id: number;
    email: string;
    name: string;
    handle: string;
    role: string;
    plan: 'free' | 'pro' | 'lifetime';
    ref_code: string;
    created_at: number;
  }>;
  coupons: Array<{
    id: number;
    code: string;
    discount_pct: number;
    max_uses: number;
    used_count: number;
    active: number;
  }>;
  payouts: Array<{
    id: number;
    user_name: string;
    user_email: string;
    amount_vnd: number;
    bank_bin: string;
    bank_account_no: string;
    bank_account_name: string;
    status: string;
    created_at: number;
  }>;
  settings: Record<string, string | boolean>;
  demoMode: boolean;
}

export function AdminPage() {
  const { user, refreshPlans } = useAuth();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [tab, setTab] = useState<'orders' | 'settings' | 'coupons' | 'users' | 'payouts'>('orders');
  const [formSettings, setFormSettings] = useState<Record<string, string>>({});
  const [simCode, setSimCode] = useState('');
  const [newCouponCode, setNewCouponCode] = useState('');
  const [newCouponPct, setNewCouponPct] = useState(30);
  const [newCouponMax, setNewCouponMax] = useState(200);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    const res = await apiFetch<AdminOverview>('/api/admin/overview');
    setData(res);
    const strSettings: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.settings)) {
      if (typeof v === 'string') strSettings[k] = v;
    }
    setFormSettings(strSettings);
  };

  useEffect(() => {
    if (user?.role === 'admin') {
      load().catch((e) => setErr((e as Error).message));
    }
  }, [user]);

  const flash = (text: string) => {
    setMsg(text);
    setErr('');
    setTimeout(() => setMsg(''), 3500);
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(formSettings),
      });
      await refreshPlans();
      await load();
      flash('✓ Đã lưu cấu hình Ngân hàng, Giá bán & Webhook thành công!');
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const approveOrder = async (id: number) => {
    await apiFetch(`/api/admin/orders/${id}/approve`, { method: 'POST' });
    flash('✓ Đã duyệt đơn hàng, nâng cấp tài khoản & chia hoa hồng Affiliate!');
    await load();
  };

  const simulateWebhook = async (orderCodeOverride?: string) => {
    const target = (orderCodeOverride || simCode).trim().toUpperCase();
    if (!target) return;
    try {
      const res = await apiFetch<{ simulatedAmount: number; matched: Array<{ type: string; status: string }> }>(
        '/api/admin/simulate-webhook',
        {
          method: 'POST',
          body: JSON.stringify({ orderCode: target }),
        }
      );
      setSimCode('');
      flash(
        `✓ SePay Webhook đã khớp mã ${target} (${formatVnd(res.simulatedAmount)}) — Kết quả: ${res.matched
          .map((m) => `${m.type}:${m.status}`)
          .join(', ')}`
      );
      await load();
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const createCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: newCouponCode,
          discount_pct: newCouponPct,
          max_uses: newCouponMax,
        }),
      });
      setNewCouponCode('');
      flash('✓ Đã tạo mã giảm giá mới!');
      await load();
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const toggleCoupon = async (id: number, active: number) => {
    await apiFetch(`/api/admin/coupons/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: active ? 0 : 1 }),
    });
    await load();
  };

  const changeUserPlan = async (id: number, plan: 'free' | 'pro' | 'lifetime') => {
    await apiFetch(`/api/admin/users/${id}/plan`, {
      method: 'PUT',
      body: JSON.stringify({ plan }),
    });
    flash('✓ Đã cập nhật gói tài khoản người dùng!');
    await load();
  };

  const processPayout = async (id: number, status: 'paid' | 'rejected') => {
    await apiFetch(`/api/admin/payouts/${id}/process`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    flash(`✓ Đã cập nhật lệnh rút tiền sang ${status.toUpperCase()}!`);
    await load();
  };

  if (user?.role !== 'admin') {
    return (
      <div className="rounded-3xl border border-rose-500/30 bg-rose-500/10 p-8 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-rose-400" />
        <h2 className="mt-2 text-lg font-bold text-white">Khu Vực Dành Riêng Cho Chủ Dự Án (Admin)</h2>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-extrabold uppercase text-amber-300">
            <Crown className="h-3.5 w-3.5" /> Owner SaaS Command Center
          </span>
          <h1 className="mt-1 text-2xl font-black text-white">Quản Trị Doanh Thu, VietQR & Người Dùng</h1>
        </div>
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

      {/* Owner KPI Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
          <div className="flex items-center justify-between text-xs text-emerald-300">
            <span>Tổng Doanh Thu SaaS</span>
            <DollarSign className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-black text-white">{formatVnd(data?.kpis.revTotalVnd)}</p>
          <p className="mt-1 text-[11px] text-emerald-300/80">
            30 ngày gần nhất: {formatVnd(data?.kpis.rev30dVnd)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Người Dùng (Free / Trả Phí)</span>
            <Users className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-white">{data?.kpis.total || 0}</p>
          <p className="mt-1 text-[11px] text-slate-400">
            Free: {data?.kpis.freeCount || 0} · Pro: {data?.kpis.proCount || 0} · Lifetime:{' '}
            {data?.kpis.lifetimeCount || 0}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Đơn SaaS Chờ Duyệt</span>
            <Zap className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-amber-300">{data?.kpis.pendingOrdersCount || 0}</p>
          <p className="mt-1 text-[11px] text-slate-400">Tự duyệt khi gắn SePay Webhook</p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>GMV Sản Phẩm Số & Clicks</span>
            <Webhook className="h-4 w-4 text-purple-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-white">{formatVnd(data?.kpis.storeGmvVnd)}</p>
          <p className="mt-1 text-[11px] text-slate-400">{data?.kpis.totalClicks || 0} lượt click Affiliate</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: 'orders', label: `Đơn Nâng Cấp (${data?.orders.length || 0})` },
          { id: 'settings', label: 'Ngân Hàng, Giá Bán & AI' },
          { id: 'coupons', label: `Mã Giảm Giá (${data?.coupons.length || 0})` },
          { id: 'users', label: `Người Dùng (${data?.users.length || 0})` },
          { id: 'payouts', label: `Rút Hoa Hồng (${data?.payouts.length || 0})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === t.id
                ? 'bg-amber-400 text-slate-950'
                : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB: ORDERS + WEBHOOK SIMULATOR */}
      {tab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center">
            <div className="flex-1">
              <p className="text-xs font-bold text-emerald-300">⚡ Test SePay Webhook Tự Động (CKP... / CKS... / CKI...)</p>
              <p className="text-[11px] text-slate-300">
                Nhập bất kỳ mã đơn hàng nào để mô phỏng ngân hàng báo biến động số dư thật vào hệ thống.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                value={simCode}
                onChange={(e) => setSimCode(e.target.value.toUpperCase())}
                placeholder="VD: CKPXXXXXXX"
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs uppercase text-white"
              />
              <button
                type="button"
                onClick={() => simulateWebhook()}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
              >
                Bắn Webhook
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {data?.orders.map((o) => (
              <div
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-amber-300">{o.order_code}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        o.status === 'paid' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {o.status}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200">
                      {o.plan_target}
                    </span>
                    {o.coupon_code && (
                      <span className="font-mono text-[10px] text-emerald-400">Mã: {o.coupon_code}</span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-bold text-white">
                    {o.user_name} ({o.user_email})
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {formatDateTime(o.created_at)} {o.webhook_ref ? `· Ref: ${o.webhook_ref}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-base font-black text-emerald-400">
                    {formatVnd(o.final_amount_vnd)}
                  </span>
                  {o.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => simulateWebhook(o.order_code)}
                        className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                      >
                        Test Webhook
                      </button>
                      <button
                        type="button"
                        onClick={() => approveOrder(o.id)}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt Tay
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: SETTINGS */}
      {tab === 'settings' && (
        <form onSubmit={saveSettings} className="space-y-5 rounded-3xl border border-slate-800 bg-slate-900/70 p-6">
          <h2 className="text-base font-bold text-amber-300">1. Tài Khoản Ngân Hàng Nhận Tiền SaaS (VietQR)</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Ngân hàng nhận tiền</label>
              <select
                value={formSettings.bank_bin || '970415'}
                onChange={(e) => setFormSettings({ ...formSettings, bank_bin: e.target.value })}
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
              <label className="mb-1 block text-xs text-slate-400">Số tài khoản nhận tiền</label>
              <input
                value={formSettings.bank_account_no || ''}
                onChange={(e) => setFormSettings({ ...formSettings, bank_account_no: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Tên chủ tài khoản (Không dấu)</label>
              <input
                value={formSettings.bank_account_name || ''}
                onChange={(e) => setFormSettings({ ...formSettings, bank_account_name: e.target.value.toUpperCase() })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm uppercase text-white"
              />
            </div>
          </div>

          <h2 className="border-t border-slate-800 pt-4 text-base font-bold text-emerald-300">
            2. Giá Gói SaaS & Tỷ Lệ Hoa Hồng Affiliate
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Giá gói Pro / tháng (VNĐ)</label>
              <input
                type="number"
                value={formSettings.pro_monthly_vnd || '99000'}
                onChange={(e) => setFormSettings({ ...formSettings, pro_monthly_vnd: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Giá gói Founder Lifetime (VNĐ)</label>
              <input
                type="number"
                value={formSettings.lifetime_vnd || '499000'}
                onChange={(e) => setFormSettings({ ...formSettings, lifetime_vnd: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Hoa hồng Affiliate (%)</label>
              <input
                type="number"
                min={5}
                max={80}
                value={formSettings.affiliate_commission_pct || '35'}
                onChange={(e) => setFormSettings({ ...formSettings, affiliate_commission_pct: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white"
              />
            </div>
          </div>

          <h2 className="border-t border-slate-800 pt-4 text-base font-bold text-sky-300">
            3. Tích Hợp Tự Động Hóa (SePay Webhook, LemonSqueezy USD & Gemini AI)
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">SePay / Casso Webhook Secret</label>
              <input
                value={formSettings.webhook_secret || ''}
                onChange={(e) => setFormSettings({ ...formSettings, webhook_secret: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-amber-300"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Google Gemini API Key (Tuỳ chọn — Để trống vẫn chạy Free)</label>
              <input
                value={formSettings.gemini_api_key || ''}
                onChange={(e) => setFormSettings({ ...formSettings, gemini_api_key: e.target.value })}
                placeholder="AIzaSy..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Link thanh toán Quốc tế USD (Pro)</label>
              <input
                value={formSettings.lemonsqueezy_pro_url || ''}
                onChange={(e) => setFormSettings({ ...formSettings, lemonsqueezy_pro_url: e.target.value })}
                placeholder="https://store.lemonsqueezy.com/checkout/..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Thanh thông báo khuyến mãi đầu trang</label>
              <input
                value={formSettings.site_announcement || ''}
                onChange={(e) => setFormSettings({ ...formSettings, site_announcement: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs text-slate-400">Link Facebook / Zalo Hỗ Trợ Khách Hàng</label>
              <input
                value={formSettings.support_facebook || ''}
                onChange={(e) => setFormSettings({ ...formSettings, support_facebook: e.target.value })}
                placeholder="https://www.facebook.com/thaihoang30"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
          >
            <Save className="h-4 w-4" /> Lưu Toàn Bộ Cấu Hình Hệ Thống
          </button>
        </form>
      )}

      {/* TAB: COUPONS */}
      {tab === 'coupons' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
          <form onSubmit={createCoupon} className="space-y-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
            <h2 className="flex items-center gap-1.5 font-bold text-white">
              <Tag className="h-4 w-4 text-emerald-400" /> Tạo Mã Giảm Giá Mới
            </h2>
            <input
              required
              value={newCouponCode}
              onChange={(e) => setNewCouponCode(e.target.value.toUpperCase())}
              placeholder="VD: TET2026"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm uppercase text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-400">Giảm (%)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={newCouponPct}
                  onChange={(e) => setNewCouponPct(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Số lượt tối đa</label>
                <input
                  type="number"
                  min={1}
                  value={newCouponMax}
                  onChange={(e) => setNewCouponMax(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-sm font-extrabold text-slate-950"
            >
              <Plus className="h-4 w-4" /> Tạo Voucher
            </button>
          </form>

          <div className="space-y-2.5">
            {data?.coupons.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <div>
                  <span className="font-mono text-base font-black text-emerald-400">{c.code}</span>
                  <span className="ml-2 rounded bg-amber-400/20 px-2 py-0.5 text-xs font-bold text-amber-300">
                    -{c.discount_pct}%
                  </span>
                  <p className="text-xs text-slate-400">
                    Đã dùng: {c.used_count} / {c.max_uses} lượt
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleCoupon(c.id, c.active)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
                    c.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {c.active ? 'Đang Bật' : 'Đã Tắt'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: USERS */}
      {tab === 'users' && (
        <div className="overflow-x-auto rounded-2xl border border-slate-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-900 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Người dùng</th>
                <th className="px-4 py-3">Bio-Store</th>
                <th className="px-4 py-3">Gói hiện tại</th>
                <th className="px-4 py-3">Đổi gói nhanh</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 bg-slate-950/50">
              {data?.users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-bold text-white">{u.name}</p>
                    <p className="text-xs text-slate-400">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-emerald-400">/u/{u.handle}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-bold uppercase text-amber-300">
                      {u.role === 'admin' ? 'ADMIN' : u.plan}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1.5">
                      {(['free', 'pro', 'lifetime'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => changeUserPlan(u.id, p)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold uppercase ${
                            u.plan === p ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: AFFILIATE PAYOUTS */}
      {tab === 'payouts' && (
        <div className="space-y-3">
          {!data || data.payouts.length === 0 ? (
            <p className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
              Chưa có yêu cầu rút hoa hồng nào.
            </p>
          ) : (
            data.payouts.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <div>
                  <p className="font-bold text-white">
                    {p.user_name} ({p.user_email})
                  </p>
                  <p className="font-mono text-xs text-slate-300">
                    STK: {p.bank_account_no} · {p.bank_account_name} (BIN {p.bank_bin})
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-base font-black text-emerald-400">
                    {formatVnd(p.amount_vnd)}
                  </span>
                  {p.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => processPayout(p.id, 'paid')}
                        className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950"
                      >
                        Đã Chuyển Tiền
                      </button>
                      <button
                        type="button"
                        onClick={() => processPayout(p.id, 'rejected')}
                        className="rounded-xl bg-rose-500/20 px-3 py-1.5 text-xs font-bold text-rose-300"
                      >
                        Từ Chối
                      </button>
                    </>
                  ) : (
                    <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-bold uppercase text-slate-300">
                      {p.status}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
