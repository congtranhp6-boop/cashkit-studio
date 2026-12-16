import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Crown, Gift, Loader2, Shield, UserCheck, Zap } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { getStoredRefCode, useAuth } from '../lib/authContext';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') === 'register' ? 'register' : 'login';
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [refCode, setRefCode] = useState(() => searchParams.get('ref')?.toUpperCase() || getStoredRefCode());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { refreshUser, demoMode } = useAuth();
  const navigate = useNavigate();

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (mode === 'login') {
        await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
      } else {
        await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, name, handle, refCode }),
        });
      }
      await refreshUser();
      navigate('/app');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const quickDemoLogin = async (demoEmail: string, demoPassword: string, targetPath: string) => {
    setLoading(true);
    setError('');
    try {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: demoEmail, password: demoPassword }),
      });
      await refreshUser();
      navigate(targetPath);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-6 flex items-center justify-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-amber-400 text-slate-950">
            <Zap className="h-6 w-6 fill-current" />
          </div>
          <span className="text-2xl font-black text-white">CashKit Studio</span>
        </Link>

        <div className="rounded-3xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl sm:p-8">
          <div className="grid grid-cols-2 rounded-xl bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`rounded-lg py-2 text-sm font-bold transition ${
                mode === 'login' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Đăng Nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`rounded-lg py-2 text-sm font-bold transition ${
                mode === 'register' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tạo Tài Khoản
            </button>
          </div>

          {mode === 'register' && refCode && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              <Gift className="h-4 w-4 shrink-0" />
              <span>
                Đang đăng ký qua mã giới thiệu đối tác: <strong className="font-mono">{refCode}</strong>
              </span>
            </div>
          )}

          <form onSubmit={submitForm} className="mt-5 space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    Họ tên / Tên Shop
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Nguyễn Minh Shop"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    Đường dẫn Bio-Store (/u/...) <span className="text-slate-500">(tuỳ chọn)</span>
                  </label>
                  <div className="flex items-center rounded-xl border border-slate-700 bg-slate-950 px-3">
                    <span className="text-xs text-slate-500">/u/</span>
                    <input
                      type="text"
                      value={handle}
                      onChange={(e) => setHandle(e.target.value)}
                      placeholder="minhshop"
                      className="w-full bg-transparent px-1.5 py-2.5 text-sm text-white focus:outline-none"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@domain.vn"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">Mật khẩu</label>
              <input
                type="password"
                required
                minLength={mode === 'register' ? 8 : 6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  mode === 'register' ? 'Tối thiểu 8 ký tự (gồm chữ & số)' : 'Nhập mật khẩu của bạn'
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {mode === 'register' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Mã giới thiệu <span className="text-slate-500">(nếu có)</span>
                </label>
                <input
                  type="text"
                  value={refCode}
                  onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                  placeholder="VD: CASHKIT"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-mono uppercase text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 py-3 text-sm font-extrabold text-slate-950 hover:brightness-110 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              {mode === 'login' ? 'Đăng Nhập Workspace' : 'Tạo Tài Khoản Miễn Phí'}
            </button>
          </form>

          {demoMode && (
            <div className="mt-6 border-t border-slate-800 pt-5">
              <p className="mb-3 text-center text-[11px] font-bold uppercase tracking-wider text-slate-400">
                ⚡ Truy Cập Nhanh Chế Độ Demo (1 Click)
              </p>
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => quickDemoLogin('admin@cashkit.vn', 'Admin@123456', '/app/admin')}
                  className="flex w-full items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-left text-xs font-bold text-amber-200 hover:bg-amber-500/20"
                >
                  <span className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-amber-400" />
                    Vào tài khoản Chủ Dự Án (Admin Full Quyền)
                  </span>
                  <Crown className="h-4 w-4 text-amber-400" />
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => quickDemoLogin('seller@cashkit.vn', 'Seller@123456', '/app')}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-2.5 text-left text-xs font-bold text-slate-200 hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-emerald-400" />
                    Vào tài khoản Seller Free (Test Paywall & VietQR)
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
