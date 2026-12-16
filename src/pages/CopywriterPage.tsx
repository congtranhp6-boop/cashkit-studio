import React, { useEffect, useState } from 'react';
import { Check, Copy, Loader2, Sparkles, Wand2 } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { useAuth } from '../lib/authContext';

interface CopyVariant {
  title: string;
  angle: string;
  content: string;
  cta: string;
  hashtags: string[];
}

interface CopyResult {
  engine: 'gemini' | 'builtin';
  framework: string;
  variants: CopyVariant[];
  conversionTips: string[];
}

const FRAMEWORKS = [
  { id: 'shopee_seo', label: 'SEO Shopee / TikTok Shop', desc: 'Tiêu đề chuẩn từ khóa + mô tả chốt đơn' },
  { id: 'tiktok_script', label: 'Kịch Bản TikTok 3s Hook', desc: 'Hook giữ chân + demo + CTA giỏ hàng' },
  { id: 'facebook_ads', label: 'Facebook Ads (PAS / AIDA)', desc: 'Chạy tin nhắn & seeding group tự nhiên' },
  { id: 'closing_dm', label: 'Kịch Bản Chốt Đơn Zalo / Inbox', desc: 'Xử lý từ chối "để suy nghĩ" & thu hồi đơn' },
] as const;

export function CopywriterPage() {
  const { openUpgradeModal } = useAuth();
  const [productName, setProductName] = useState('Đèn Softbox Livestream 150W Chuẩn Studio');
  const [audience, setAudience] = useState('Chủ shop Shopee, TikToker bán hàng tại nhà');
  const [benefit, setBenefit] = useState('Da sáng mịn tự nhiên, ánh sáng không chói mắt, tăng gấp đôi mắt xem Live');
  const [offer, setOffer] = useState('Giảm 40% hôm nay + Tặng chân đèn 2m1 + Freeship');
  const [framework, setFramework] = useState<string>('tiktok_script');
  const [language, setLanguage] = useState<'vi' | 'en'>('vi');

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CopyResult | null>(null);
  const [usedToday, setUsedToday] = useState(0);
  const [dailyLimit, setDailyLimit] = useState<number | null>(null);
  const [geminiEnabled, setGeminiEnabled] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<{
      usedToday: number;
      dailyLimit: number | null;
      geminiEnabled: boolean;
      history: Array<{ output: CopyResult }>;
    }>('/api/copy/history')
      .then((d) => {
        setUsedToday(d.usedToday);
        setDailyLimit(d.dailyLimit);
        setGeminiEnabled(d.geminiEnabled);
        if (d.history.length > 0 && !result) {
          setResult(d.history[0].output);
        }
      })
      .catch(() => {});
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        result: CopyResult;
        usedToday: number;
        dailyLimit: number | null;
      }>('/api/copy/generate', {
        method: 'POST',
        body: JSON.stringify({
          productName,
          audience,
          benefit,
          offer,
          framework,
          language,
        }),
      });
      setResult(res.result);
      setUsedToday(res.usedToday);
      setDailyLimit(res.dailyLimit);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PLAN_LIMIT_REACHED') {
        openUpgradeModal(err.message);
      } else {
        setError((err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  };

  const copyVariant = async (idx: number, v: CopyVariant) => {
    const full = `${v.content}\n\n👉 ${v.cta}\n${v.hashtags.join(' ')}`;
    await navigator.clipboard.writeText(full).catch(() => {});
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white">Trợ Lý Viết Content & Kịch Bản Chốt Đơn</h1>
          <p className="text-sm text-slate-400">
            Sinh ngay 3 biến thể nội dung thực chiến cho Shopee, TikTok, Facebook Ads và Zalo.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`rounded-full px-3 py-1 font-bold ${
              geminiEnabled
                ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
            }`}
          >
            {geminiEnabled ? '✨ Gemini AI Turbo Active' : '⚡ Zero-Cost Conversion Engine'}
          </span>
          {dailyLimit !== null && (
            <span className="rounded-full bg-amber-500/15 px-3 py-1 font-bold text-amber-300">
              Hôm nay: {usedToday}/{dailyLimit} lượt
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[410px_1fr]">
        <form onSubmit={handleGenerate} className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/70 p-5">
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase text-slate-300">
              Chọn bộ khung chuyển đổi
            </label>
            <div className="grid grid-cols-1 gap-2">
              {FRAMEWORKS.map((fw) => (
                <button
                  key={fw.id}
                  type="button"
                  onClick={() => setFramework(fw.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    framework === fw.id
                      ? 'border-emerald-500 bg-emerald-500/15'
                      : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                  }`}
                >
                  <p className="text-xs font-bold text-white">{fw.label}</p>
                  <p className="text-[11px] text-slate-400">{fw.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Tên sản phẩm / Dịch vụ *</label>
            <input
              required
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Khách hàng mục tiêu</label>
            <input
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Lợi ích ăn tiền nhất (USP)</label>
            <textarea
              rows={2}
              value={benefit}
              onChange={(e) => setBenefit(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">Ưu đãi / Quà tặng chốt đơn</label>
            <input
              value={offer}
              onChange={(e) => setOffer(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">Ngôn ngữ đầu ra</span>
            <div className="flex rounded-lg bg-slate-950 p-1 text-xs">
              <button
                type="button"
                onClick={() => setLanguage('vi')}
                className={`rounded-md px-3 py-1 font-bold ${language === 'vi' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'}`}
              >
                Tiếng Việt
              </button>
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`rounded-md px-3 py-1 font-bold ${language === 'en' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'}`}
              >
                English
              </button>
            </div>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 py-3 text-sm font-extrabold text-slate-950 hover:brightness-110 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            Tạo Ngay 3 Mẫu Chốt Đơn
          </button>
        </form>

        {/* Generated Variants */}
        <div className="space-y-4">
          {!result ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center rounded-3xl border border-slate-800 bg-slate-900/50 p-8 text-center">
              <Sparkles className="h-10 w-10 text-emerald-400" />
              <p className="mt-3 text-base font-bold text-white">Sẵn sàng tạo content ra đơn</p>
              <p className="mt-1 max-w-sm text-xs text-slate-400">
                Điền thông tin sản phẩm bên trái rồi bấm "Tạo Ngay 3 Mẫu Chốt Đơn".
              </p>
            </div>
          ) : (
            <>
              {result.variants.map((v, idx) => (
                <div
                  key={idx}
                  className="rounded-3xl border border-slate-800 bg-slate-900/75 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-white">{v.title}</h3>
                      <p className="text-xs text-emerald-400">{v.angle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyVariant(idx, v)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
                    >
                      {copiedIdx === idx ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedIdx === idx ? 'Đã chép' : 'Copy toàn bộ'}
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap rounded-2xl border border-slate-800 bg-slate-950/70 p-4 font-sans text-sm leading-relaxed text-slate-200">
                    {v.content}
                  </pre>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-amber-300">CTA: {v.cta}</span>
                    <span className="font-mono text-sky-400">{v.hashtags.join(' ')}</span>
                  </div>
                </div>
              ))}

              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
                <p className="text-xs font-bold uppercase text-amber-300">Mẹo Tăng Tỷ Lệ Chốt Đơn</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-100">
                  {result.conversionTips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
