import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/authContext';
import { DashboardLayout } from './components/DashboardLayout';
import { UpgradeModal } from './components/UpgradeModal';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { OverviewPage } from './pages/OverviewPage';
import { StudioPage } from './pages/StudioPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { PublicInvoicePage } from './pages/PublicInvoicePage';
import { StoreBuilderPage } from './pages/StoreBuilderPage';
import { PublicStorePage } from './pages/PublicStorePage';
import { CopywriterPage } from './pages/CopywriterPage';
import { AffiliatePage } from './pages/AffiliatePage';
import { ShopeeShieldPage } from './pages/ShopeeShieldPage';
import { PlaybookPage } from './pages/PlaybookPage';
import { AdminPage } from './pages/AdminPage';

function ProtectedWorkspace({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Đang khởi động CashKit Studio...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/auth?mode=login" replace />;
  }
  return <DashboardLayout>{children}</DashboardLayout>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/u/:handle" element={<PublicStorePage />} />
          <Route path="/pay/:slug" element={<PublicInvoicePage />} />

          <Route
            path="/app"
            element={
              <ProtectedWorkspace>
                <OverviewPage />
              </ProtectedWorkspace>
            }
          />
          <Route
            path="/app/studio"
            element={
              <ProtectedWorkspace>
                <StudioPage />
              </ProtectedWorkspace>
            }
          />
          <Route
            path="/app/shield"
            element={
              <ProtectedWorkspace>
                <ShopeeShieldPage />
              </ProtectedWorkspace>
            }
          />
          <Route
            path="/app/store"
            element={
              <ProtectedWorkspace>
                <StoreBuilderPage />
              </ProtectedWorkspace>
            }
          />
          <Route
            path="/app/invoices"
            element={
              <ProtectedWorkspace>
                <InvoicesPage />
              </ProtectedWorkspace>
            }
          />
          <Route
            path="/app/copywriter"
            element={
              <ProtectedWorkspace>
                <CopywriterPage />
              </ProtectedWorkspace>
            }
          />
          <Route
            path="/app/affiliate"
            element={
              <ProtectedWorkspace>
                <AffiliatePage />
              </ProtectedWorkspace>
            }
          />
          <Route
            path="/app/playbook"
            element={
              <ProtectedWorkspace>
                <PlaybookPage />
              </ProtectedWorkspace>
            }
          />
          <Route
            path="/app/admin"
            element={
              <ProtectedWorkspace>
                <AdminPage />
              </ProtectedWorkspace>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <UpgradeModal />
      </BrowserRouter>
    </AuthProvider>
  );
}
