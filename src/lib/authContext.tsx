import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch } from './api';
import type { Lang } from './i18n';

export interface SafeUser {
  id: number;
  email: string;
  name: string;
  handle: string;
  role: 'user' | 'admin';
  plan: 'free' | 'pro' | 'lifetime';
  effectivePlan: 'free' | 'pro' | 'lifetime';
  isPaid: boolean;
  plan_expires_at: number | null;
  ref_code: string;
  referred_by_user_id: number | null;
  referral_clicks: number;
  bank_bin: string;
  bank_account_no: string;
  bank_account_name: string;
  created_at: number;
}

export interface PlansInfo {
  brandName: string;
  announcement: string;
  supportFacebook?: string;
  proMonthlyVnd: number;
  lifetimeVnd: number;
  proMonthlyUsd: number;
  lifetimeUsd: number;
  affiliateCommissionPct: number;
  lemonsqueezyProUrl: string;
  lemonsqueezyLifetimeUrl: string;
  bank: {
    bin: string;
    shortName: string;
    name: string;
    accountNo: string;
    accountName: string;
  };
  demoMode: boolean;
}

interface AuthContextValue {
  user: SafeUser | null;
  loading: boolean;
  plans: PlansInfo | null;
  demoMode: boolean;
  lang: Lang;
  setLang: (l: Lang) => void;
  refreshUser: () => Promise<void>;
  refreshPlans: () => Promise<void>;
  logout: () => Promise<void>;
  upgradeModalOpen: boolean;
  upgradeReason: string;
  openUpgradeModal: (reason?: string) => void;
  closeUpgradeModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const REF_STORAGE_KEY = 'cashkit_ref_code';
const LANG_STORAGE_KEY = 'cashkit_lang';

export function getStoredRefCode(): string {
  try {
    return localStorage.getItem(REF_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState<PlansInfo | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      return (localStorage.getItem(LANG_STORAGE_KEY) as Lang) === 'en' ? 'en' : 'vi';
    } catch {
      return 'vi';
    }
  });
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState('');

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, l);
    } catch {
      // ignore storage errors
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: SafeUser | null; demoMode: boolean }>('/api/auth/me');
      setUser(data.user);
      setDemoMode(data.demoMode);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshPlans = useCallback(async () => {
    try {
      const data = await apiFetch<PlansInfo>('/api/plans');
      setPlans(data);
      setDemoMode(data.demoMode);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    // Capture ?ref=CODE from landing URL for 35% Affiliate attribution
    const sp = new URLSearchParams(window.location.search);
    const ref = sp.get('ref')?.trim().toUpperCase();
    if (ref && ref.length >= 3) {
      try {
        const prev = localStorage.getItem(REF_STORAGE_KEY);
        localStorage.setItem(REF_STORAGE_KEY, ref);
        if (prev !== ref) {
          fetch('/api/public/ref-click', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refCode: ref }),
          }).catch(() => {});
        }
      } catch {
        // ignore
      }
    }
    refreshUser();
    refreshPlans();
  }, [refreshUser, refreshPlans]);

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
  }, []);

  const openUpgradeModal = useCallback((reason = '') => {
    setUpgradeReason(reason);
    setUpgradeModalOpen(true);
  }, []);

  const closeUpgradeModal = useCallback(() => {
    setUpgradeModalOpen(false);
    setUpgradeReason('');
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        plans,
        demoMode,
        lang,
        setLang,
        refreshUser,
        refreshPlans,
        logout,
        upgradeModalOpen,
        upgradeReason,
        openUpgradeModal,
        closeUpgradeModal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
