import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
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
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { DICT } from '../lib/i18n';

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, lang, setLang, logout, openUpgradeModal } = useAuth();
  const t = DICT[lang];
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{
    path: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }> = [
    { path: '/app', label: t.navOverview, icon: LayoutDashboard },
    { path: '/app/shield', label: t.navShield, icon: ShieldCheck, badge: 'NEW' },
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
                        : item.badge === '35%'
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

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
