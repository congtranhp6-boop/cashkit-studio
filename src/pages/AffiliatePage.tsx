import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Gift,
  MousePointerClick,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/authContext';
import { formatDateTime, formatVnd, VIETNAM_BANKS } from '../lib/banks';

interface AffiliateData {
  refCode: string;
  commissionPct: number;
  minPayoutVnd: number;
  clicks: number;
  referredUsers: number;
  paidConversions: number;
  totalEarnedVnd: number;
  paidOutVnd: number;
  pendingPayoutVnd: number;
  availableBalanceVnd: number;
  commissions: Array<{
    id: number;
    commission_vnd: number;
    order_amount_vnd: number;
    commission_pct: number;
    referred_name: string;
    order_code: string;
    plan_target: string;
    created_at: number;
  }>;
  payouts: Array<{
    id: number;
    amount_vnd: number;
    bank_bin: string;
    bank_account_no: string;
    bank_account_name: string;
    status: 'pending' | 'paid' | 'rejected';
    note: string;
    created_at: number;
  }>;
}

export function AffiliatePage() {
  const { user } = useAuth();
  const [data, setData] = useState<AffiliateData | null>(null);
  const [copied, setCopied] = useState(false);
  const [bankBin, setBankBin] = useState(user?.bank_bin || '970422');
  const [bankAcc, setBankAcc] = useState(user?.bank_account_no || '');
  const [bankName, setBankName] = useState(user?.bank_account_name || '');
  const [amount, setAmount] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    const res = await apiFetch<AffiliateData>('/api/affiliate/dashboard');
    setData(res);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const refUrl = `${window.location.origin}/?ref=${data?.refCode || user?.ref_code || ''}`;

  const copyLink = async () => {
    await navigator.clipboard.writeText(refUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const requestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await apiFetch('/api/affiliate/payouts', {
        method: 'POST',
        body: JSON.stringify({
          amount_vnd: amount ? Number(amount) : undefined,
          bank_bin: bankBin,
          bank_account_no: bankAcc,
          bank_account_name: bankName,
        }),
      });
      setMsg('✓ Đã gửi yêu cầu rút tiền hoa hồng thành công!');
      setAmount('');
      await load();
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950/50 p-6">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-extrabold text-emerald-300">
          <Gift className="h-3.5 w-3.5" /> Chương Trình Đối Tác Tiếp Thị Liên Kết ({data?.commissionPct || 35}%)
        </div>
        <h1 className="mt-2 text-2xl font-black text-white">
          Giới Thiệu Bạn Bè — Nhận Ngay {data?.commissionPct || 35}% Hoa Hồng Tự Động
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-300">
          Mỗi khi người dùng đăng ký qua link của bạn và nâng cấp gói Pro hoặc Founder Lifetime, hệ thống tự động
          cộng <strong>{data?.commissionPct || 35}%</strong> giá trị đơn hàng vào ví hoa hồng của bạn ngay lập tức.
        </p>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            readOnly
            value={refUrl}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 font-mono text-sm text-emerald-300"
          />
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Đã Copy Link!' : 'Copy Link Giới Thiệu'}
          </button>
        </div>
      </div>

      {/* Funnel Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Lượt Click Link</span>
            <MousePointerClick className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-white">{data?.clicks || 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Người Đăng Ký</span>
            <Users className="h-4 w-4 text-purple-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-white">{data?.referredUsers || 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Tổng Hoa Hồng</span>
            <TrendingUp className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-amber-300">{formatVnd(data?.totalEarnedVnd)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Số Dư Khả Dụng Rút</span>
            <Wallet className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-emerald-400">
            {formatVnd(data?.availableBalanceVnd)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        {/* Commissions History */}
        <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
          <h2 className="font-bold text-white">Lịch Sử Hoa Hồng Tự Động</h2>
          {!data || data.commissions.length === 0 ? (
            <p className="mt-6 text-center text-sm text-slate-400">
              Chưa có hoa hồng nào. Hãy chia sẻ link giới thiệu vào các hội nhóm Shopee / TikTok Seller!
            </p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {data.commissions.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-bold text-white">
                      {c.referred_name} · Gói {c.plan_target.toUpperCase()}
                    </p>
                    <p className="text-xs text-slate-400">
                      Đơn {c.order_code} ({formatVnd(c.order_amount_vnd)} × {c.commission_pct}%) ·{' '}
                      {formatDateTime(c.created_at)}
                    </p>
                  </div>
                  <span className="font-mono font-black text-emerald-400">
                    +{formatVnd(c.commission_vnd)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Payout Request Form */}
        <form
          onSubmit={requestPayout}
          className="space-y-3 rounded-3xl border border-slate-800 bg-slate-900/70 p-5"
        >
          <h2 className="font-bold text-white">Yêu Cầu Rút Tiền Về Ngân Hàng</h2>
          <p className="text-xs text-slate-400">
            Hạn mức rút tối thiểu: <strong className="text-white">{formatVnd(data?.minPayoutVnd || 200000)}</strong>
          </p>

          <select
            value={bankBin}
            onChange={(e) => setBankBin(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          >
            {VIETNAM_BANKS.map((b) => (
              <option key={b.bin} value={b.bin}>
                {b.name}
              </option>
            ))}
          </select>
          <input
            required
            value={bankAcc}
            onChange={(e) => setBankAcc(e.target.value)}
            placeholder="Số tài khoản nhận tiền"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-white"
          />
          <input
            required
            value={bankName}
            onChange={(e) => setBankName(e.target.value.toUpperCase())}
            placeholder="TÊN CHỦ TÀI KHOẢN"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm uppercase text-white"
          />
          <input
            type="number"
            min={200000}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={`Số tiền rút (mặc định: ${formatVnd(data?.availableBalanceVnd)})`}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />

          {msg && <p className="text-xs font-bold text-emerald-400">{msg}</p>}
          {err && <p className="text-xs font-bold text-rose-400">{err}</p>}

          <button
            type="submit"
            className="w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
          >
            Gửi Yêu Cầu Rút Tiền
          </button>

          {data && data.payouts.length > 0 && (
            <div className="border-t border-slate-800 pt-3 space-y-2">
              <p className="text-xs font-bold text-slate-400">Lịch sử lệnh rút</p>
              {data.payouts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2 text-xs"
                >
                  <span>{formatVnd(p.amount_vnd)}</span>
                  <span
                    className={`rounded px-2 py-0.5 font-bold uppercase ${
                      p.status === 'paid'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : p.status === 'rejected'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
