import { useState } from 'react';
import { Check, Copy, QrCode, ShieldCheck } from 'lucide-react';
import { formatVnd } from '../lib/banks';

interface VietQRCardProps {
  vietQrUrl: string;
  bankShortName: string;
  accountNo: string;
  accountName: string;
  amountVnd: number;
  memo: string;
  compact?: boolean;
}

export function VietQRCard({
  vietQrUrl,
  bankShortName,
  accountNo,
  accountName,
  amountVnd,
  memo,
  compact = false,
}: VietQRCardProps) {
  const [copiedField, setCopiedField] = useState<string>('');

  // Belt-and-suspenders: VietinBank on SePay requires transfer descriptions to begin with "SEVQR "
  const displayMemo =
    bankShortName.toLowerCase().includes('vietin') &&
    memo.trim() &&
    !memo.trim().toUpperCase().startsWith('SEVQR')
      ? `SEVQR ${memo.trim().toUpperCase()}`
      : memo;

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      setTimeout(() => setCopiedField(''), 1800);
    } catch {
      // fallback
    }
  };

  return (
    <div className="rounded-2xl border border-slate-700/80 bg-slate-900/90 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-emerald-400">
          <QrCode className="h-4 w-4" />
          <span className="text-xs font-semibold uppercase tracking-wider">
            VietQR Napas 24/7 — Quét Là Điền Sẵn
          </span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          <ShieldCheck className="h-3 w-3" /> Tự động 24/7
        </span>
      </div>

      <div className={`grid gap-4 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-[210px_1fr]'} items-center`}>
        {/* CRITICAL: Pure white container around VietQR for reliable bank app scanning */}
        <div className="mx-auto flex w-full max-w-[220px] flex-col items-center rounded-2xl bg-white p-3 shadow-lg">
          <img
            src={vietQrUrl}
            alt={`VietQR ${memo}`}
            className="h-auto w-full rounded-lg object-contain"
          />
          <p className="mt-1.5 text-center text-[11px] font-semibold text-slate-700">
            Mở App Ngân Hàng / MoMo để quét
          </p>
        </div>

        <div className="space-y-2.5 text-sm">
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
            <div>
              <p className="text-[11px] text-slate-400">Ngân hàng thụ hưởng</p>
              <p className="font-semibold text-white">{bankShortName}</p>
            </div>
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-mono text-slate-300">
              {accountName}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
            <div>
              <p className="text-[11px] text-slate-400">Số tài khoản</p>
              <p className="font-mono text-base font-bold text-white">{accountNo}</p>
            </div>
            <button
              type="button"
              onClick={() => copyText('acc', accountNo)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {copiedField === 'acc' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedField === 'acc' ? 'Đã chép' : 'Chép'}
            </button>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
            <div>
              <p className="text-[11px] text-slate-400">Số tiền chính xác</p>
              <p className="font-mono text-base font-bold text-emerald-400">{formatVnd(amountVnd)}</p>
            </div>
            <button
              type="button"
              onClick={() => copyText('amt', String(Math.round(amountVnd)))}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {copiedField === 'amt' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedField === 'amt' ? 'Đã chép' : 'Chép'}
            </button>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2">
            <div>
              <p className="text-[11px] text-amber-300">Nội dung chuyển khoản (Bắt buộc giữ đúng)</p>
              <p className="font-mono text-base font-extrabold tracking-wide text-amber-200">{displayMemo}</p>
            </div>
            <button
              type="button"
              onClick={() => copyText('memo', displayMemo)}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              {copiedField === 'memo' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedField === 'memo' ? 'Đã chép' : 'Chép mã'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
