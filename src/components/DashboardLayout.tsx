import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BellOff,
  BellRing,
  BookOpen,
  Crown,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Users,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { DICT } from '../lib/i18n';

interface IncomingShieldAlert {
  id: number;
  source: string;
  order_sn: string;
  buyer_username: string;
  recipient_name: string;
  phone_masked: string;
  cod_amount_vnd: number;
  risk_score: number;
  risk_level: 'low' | 'medium' | 'high';
  reasons: string[];
  created_at: number;
}

function playGlobalAlertSound(highRisk: boolean, speakText?: string) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const pulses = highRisk ? [880, 660, 920] : [640, 760];
      pulses.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = highRisk ? 'sawtooth' : 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.08, ctx.currentTime + idx * 0.2);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.2 + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.2);
        osc.stop(ctx.currentTime + idx * 0.2 + 0.19);
      });
    }
  } catch {
    // ignore autoplay restriction
  }

  if (speakText && localStorage.getItem('ck_voice_shield') !== 'off' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(speakText);
      utter.lang = 'vi-VN';
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore TTS errors
    }
  }
}

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, lang, setLang, logout, openUpgradeModal } = useAuth();
  const t = DICT[lang];
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [autoShieldOn, setAutoShieldOn] = useState(
    () => localStorage.getItem('ck_auto_shield') !== 'off'
  );
  const [globalAlert, setGlobalAlert] = useState<IncomingShieldAlert | null>(null);

  // Register PWA Service Worker for background notifications
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  // Always-on real-time SSE listener across every page in /app/*
  useEffect(() => {
    if (!user || !autoShieldOn) return;
    const es = new EventSource('/api/shield/alerts/stream', { withCredentials: true });

    const onShieldAlert = (ev: MessageEvent) => {
      try {
        const alert = JSON.parse(ev.data) as IncomingShieldAlert;
        window.dispatchEvent(new CustomEvent('ck-shield-alert', { detail: alert }));

        const isAutoSource =
          alert.source === 'banhang_extension' ||
          alert.source === 'mobile_app' ||
          alert.source === 'shopee_open_api' ||
          alert.source === 'bio_store_order';

        if (alert.risk_level === 'high' || (isAutoSource && alert.risk_score >= 35)) {
          setGlobalAlert(alert);
          const speech =
            alert.risk_level === 'high'
              ? `Cảnh báo CashKit! Đơn hàng mới ${alert.order_sn ? alert.order_sn.slice(-6) : ''} có nguy cơ bom hoặc tráo hàng ${alert.risk_score} điểm. Vui lòng kiểm tra và quay video đóng gói!`
              : `Lưu ý CashKit! Đơn hàng mới ${alert.order_sn ? alert.order_sn.slice(-6) : ''} có rủi ro ${alert.risk_score} điểm, nên nhắn xác nhận trước khi gửi.`;
          playGlobalAlertSound(alert.risk_level === 'high', speech);

          if ('Notification' in window && Notification.permission === 'granted') {
            const title =
              alert.risk_level === 'high'
                ? `🚨 CẢNH BÁO ĐỎ BOM/TRÁO (${alert.risk_score}/100)`
                : `⚠️ CẦN XÁC NHẬN ĐƠN MỚI (${alert.risk_score}/100)`;
            const body = `${alert.order_sn ? `Mã đơn: ${alert.order_sn} · ` : ''}${alert.reasons?.[0] || ''}`;
            if ('serviceWorker' in navigator) {
              navigator.serviceWorker.ready
                .then((reg) =>
                  reg.showNotification(title, {
                    body,
                    data: { url: `/app/shield?tab=camera&order=${encodeURIComponent(alert.order_sn || '')}` },
                  })
                )
                .catch(() => new Notification(title, { body }));
            } else {
              new Notification(title, { body });
            }
          }
        }
      } catch {
        // ignore malformed event
      }
    };

    es.addEventListener('shield_alert', onShieldAlert as EventListener);
    return () => {
      es.removeEventListener('shield_alert', onShieldAlert as EventListener);
      es.close();
    };
  }, [user, autoShieldOn]);

  const toggleAutoShield = async () => {
    const next = !autoShieldOn;
    setAutoShieldOn(next);
    localStorage.setItem('ck_auto_shield', next ? 'on' : 'off');
    window.dispatchEvent(new CustomEvent('ck-auto-shield-toggle', { detail: next }));
    if (next && 'Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission().catch(() => {});
    }
  };

  const navItems: Array<{
    path: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }> = [
    { path: '/app', label: t.navOverview, icon: LayoutDashboard },
    { path: '/app/shield', label: t.navShield, icon: ShieldCheck, badge: 'FREE' },
    { path: '/app/studio', label: t.navStudio, icon: ImageIcon, badge: 'HOT' },
    { path: '/app/store', label: t.navStore, icon: Store },
    { path: '/app/invoices', label: t.navInvoices, icon: FileText },
    { path: '/app/copywriter', label: t.navCopywriter, icon: Sparkles },
    { path: '/app/affiliate', label: t.navAffiliate, icon: Users, badge: '35%' },
    { path: '/app/playbook', label: t.navPlaybook, icon: BookOpen },
  ];

  if (user?.role === 'admin') {
    navItems.push({ path: '/app/admin', label: t.navAdmin, icon: ShieldAlert, badge: 'OWNER' });
  }

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <Link to="/" className="flex items-center gap-2.5 px-2 py-1.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-amber-400 text-slate-950 shadow-lg shadow-emerald-500/20">
            <Zap className="h-5 w-5 fill-current" />
          </div>
          <div>
            <p className="text-base font-extrabold tracking-tight text-white">CashKit Studio</p>
            <p className="text-[10px] font-medium text-slate-400">{t.brandSub}</p>
          </div>
        </Link>

        {/* User Plan Card */}
        <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">{user?.name}</p>
              <p className="truncate text-xs text-slate-400">{user?.email}</p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                user?.effectivePlan === 'lifetime'
                  ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                  : user?.effectivePlan === 'pro'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {user?.role === 'admin'
                ? 'OWNER'
                : user?.effectivePlan === 'lifetime'
                ? 'LIFETIME'
                : user?.effectivePlan === 'pro'
                ? 'PRO'
                : 'FREE'}
            </span>
          </div>

          {!user?.isPaid && (
            <button
              type="button"
              onClick={() => openUpgradeModal()}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 py-2 text-xs font-extrabold text-slate-950 hover:brightness-110"
            >
              <Crown className="h-3.5 w-3.5" /> {t.upgradeCta}
            </button>
          )}
        </div>

        <nav className="mt-5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.path === '/app'
                ? location.pathname === '/app'
                : location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                      item.badge === 'OWNER'
                        ? 'bg-amber-500/20 text-amber-300'
                        : item.badge === '35%' || item.badge === 'FREE'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 border-t border-slate-800 pt-4">
        <button
          type="button"
          onClick={toggleAutoShield}
          className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-[11px] font-bold transition ${
            autoShieldOn
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
              : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
          }`}
          title="Tự động cảnh báo khi có đơn bom/tráo hàng Shopee (Miễn phí 100%)"
        >
          <span className="flex items-center gap-1.5">
            {autoShieldOn ? (
              <BellRing className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <BellOff className="h-3.5 w-3.5 text-slate-500" />
            )}
            <span>{autoShieldOn ? 'Auto Cảnh Báo Đơn: BẬT' : 'Auto Cảnh Báo Đơn: TẮT'}</span>
          </span>
          <span className="rounded bg-slate-950/60 px-1.5 py-0.5 text-[9px] uppercase">FREE</span>
        </button>
        {user?.handle && (
          <a
            href={`/u/${user.handle}`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300"
          >
            <span>
              {t.viewStore} (/u/{user.handle})
            </span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            <Globe className="h-3.5 w-3.5" /> {lang === 'vi' ? 'VI → EN' : 'EN → VI'}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-400 hover:bg-rose-500/10 hover:text-rose-300"
            title={t.logout}
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-68 shrink-0 border-r border-slate-800/90 bg-slate-950 lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="flex h-full w-72 flex-col overflow-y-auto border-r border-slate-800 bg-slate-950 shadow-2xl">
            <div className="flex shrink-0 justify-end p-2">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1">{SidebarContent}</div>
          </div>
          <div className="flex-1 bg-slate-950/70 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-800/80 bg-slate-950/85 px-4 py-3 backdrop-blur-md lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-xl border border-slate-800 p-2 text-slate-300"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-extrabold text-white">CashKit Studio</span>
          {!user?.isPaid ? (
            <button
              type="button"
              onClick={() => openUpgradeModal()}
              className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-extrabold text-slate-950"
            >
              Nâng Pro
            </button>
          ) : (
            <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-bold text-emerald-300">
              PRO
            </span>
          )}
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          {globalAlert && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-rose-500 bg-rose-950/90 px-4 py-3.5 text-rose-100 shadow-2xl">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                <div>
                  <p className="text-xs font-black uppercase tracking-wide">
                    🚨 CẢNH BÁO TỰ ĐỘNG — ĐƠN MỚI RỦI RO {globalAlert.risk_score}/100
                  </p>
                  <p className="mt-0.5 text-xs text-rose-200">
                    {globalAlert.order_sn && `Mã đơn: ${globalAlert.order_sn} · `}
                    {globalAlert.buyer_username && `@${globalAlert.buyer_username} · `}
                    {globalAlert.reasons?.[0]}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const ord = globalAlert.order_sn || '';
                    setGlobalAlert(null);
                    navigate(`/app/shield?tab=camera&order=${encodeURIComponent(ord)}`);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-extrabold text-slate-950"
                >
                  <Video className="h-3.5 w-3.5" /> Quay Video Chống Tráo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGlobalAlert(null);
                    navigate('/app/shield');
                  }}
                  className="rounded-xl border border-rose-400/50 bg-rose-500/20 px-3 py-1.5 text-xs font-bold text-white"
                >
                  Mở Radar
                </button>
                <button
                  type="button"
                  onClick={() => setGlobalAlert(null)}
                  className="rounded-xl p-1.5 text-rose-300 hover:bg-rose-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
