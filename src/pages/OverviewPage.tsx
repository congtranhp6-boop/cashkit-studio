import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Crown,
  Eye,
  FileText,
  Image as ImageIcon,
  MousePointerClick,
  ShieldAlert,
  Sparkles,
  Store,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/authContext';
import { formatVnd } from '../lib/banks';

interface OverviewStats {
  handle: string;
  storeViews: number;
  totalLinks: number;
  totalClicks: number;
  productCount: number;
  storePaidOrders: number;
  storeGmvVnd: number;
  totalInvoices: number;
  invoicePaidVnd: number;
  invoiceUnpaidVnd: number;
  leadsCount: number;
  affiliateEarnedVnd: number;
}

export function OverviewPage() {
  const { user, openUpgradeModal } = useAuth();
  const [stats, setStats] = useState<OverviewStats | null>(null);

  useEffect(() => {
    apiFetch<OverviewStats>('/api/dashboard/overview')
      .then(setStats)
      .catch(() => {});
  }, []);

  const totalRevenueVnd =
    (stats?.storeGmvVnd || 0) + (stats?.invoicePaidVnd || 0) + (stats?.affiliateEarnedVnd || 0);

  return (
    <div className="space-y-6">
      {/* Welcome Hero */}
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-800 bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950/40 p-6 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
            Trung Tâm Điều Hành Doanh Thu
          </p>
          <h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">
            Xin chào, {user?.name}! 👋
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Gian hàng Bio-Store của bạn đang hoạt động tại{' '}
            <a
              href={`/u/${stats?.handle || user?.handle}`}
              target="_blank"
              rel="noreferrer"
              className="font-mono font-bold text-emerald-400 underline decoration-emerald-500/40"
            >
              /u/{stats?.handle || user?.handle}
            </a>
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {!user?.isPaid && (
            <button
              type="button"
              onClick={() => openUpgradeModal()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 px-4 py-2.5 text-xs font-black text-slate-950 hover:brightness-110"
            >
              <Crown className="h-4 w-4" /> Nâng Cấp Lifetime (-50%)
            </button>
          )}
          <Link
            to="/app/playbook"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20"
          >
            <BookOpen className="h-4 w-4" /> Cẩm Nang Kiếm Tiền A-Z
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-semibold">Tổng Doanh Thu Ghi Nhận</span>
            <Wallet className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-emerald-400">{formatVnd(totalRevenueVnd)}</p>
          <p className="mt-1 text-xs text-slate-500">
            Bio-Store + Hóa đơn đã thu + Hoa hồng Affiliate
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-semibold">Lượt Xem Bio-Store</span>
            <Eye className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-white">
            {(stats?.storeViews || 0).toLocaleString('vi-VN')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {stats?.leadsCount || 0} khách để lại Zalo/Email · {stats?.productCount || 0} sản phẩm số
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-semibold">Click Link Affiliate (/r/...)</span>
            <MousePointerClick className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-white">
            {(stats?.totalClicks || 0).toLocaleString('vi-VN')}
          </p>
          <p className="mt-1 text-xs text-slate-500">Trên {stats?.totalLinks || 0} đường link rút gọn</p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-semibold">Hoa Hồng Affiliate (35%)</span>
            <Users className="h-4 w-4 text-purple-400" />
          </div>
          <p className="mt-2 text-2xl font-black text-amber-300">
            {formatVnd(stats?.affiliateEarnedVnd || 0)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Mã giới thiệu: {user?.ref_code}</p>
        </div>
      </div>

      {/* Quick Launch Tools Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
        {[
          {
            to: '/app/shield',
            icon: ShieldAlert,
            accent: 'text-rose-400 bg-rose-500/15',
            title: 'Chống Bom & Tráo Shopee',
            desc: 'Cảnh báo đơn bom/tráo hàng trên banhang.shopee.vn & App Seller, quay video bằng chứng có dấu giờ.',
          },
          {
            to: '/app/studio',
            icon: ImageIcon,
            accent: 'text-amber-400 bg-amber-500/15',
            title: 'Studio Ảnh Hàng Loạt',
            desc: 'Đóng khung Shopee/TikTok, gắn Flash Sale & Watermark chéo chống trộm ảnh, xuất ZIP.',
          },
          {
            to: '/app/store',
            icon: Store,
            accent: 'text-emerald-400 bg-emerald-500/15',
            title: 'Bio-Store & Sản Phẩm Số',
            desc: 'Đăng bán Ebook/Template/Prompt nhận tiền VietQR & tự mở link tải, rút gọn link Shopee.',
          },
          {
            to: '/app/invoices',
            icon: FileText,
            accent: 'text-sky-400 bg-sky-500/15',
            title: 'Hóa Đơn VietQR Sống',
            desc: 'Tạo báo giá chuyên nghiệp kèm mã QR điền sẵn tiền & xuất PDF A4 gửi khách chốt ngay.',
          },
          {
            to: '/app/copywriter',
            icon: Sparkles,
            accent: 'text-purple-400 bg-purple-500/15',
            title: 'Viết Content Chốt Đơn',
            desc: 'Tạo kịch bản TikTok 3s Hook, SEO Shopee và mẫu tin nhắn xử lý từ chối trong 1 click.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.to}
              to={card.to}
              className="group rounded-2xl border border-slate-800 bg-slate-900/60 p-5 transition hover:border-emerald-500/40 hover:bg-slate-900"
            >
              <div className="flex items-center justify-between">
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${card.accent}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-500 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-emerald-400" />
              </div>
              <h3 className="mt-4 font-bold text-white">{card.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{card.desc}</p>
            </Link>
          );
        })}
      </div>

      {/* Action Checklist */}
      <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-lg font-bold text-white">Lộ Trình Ra Đơn Đầu Tiên Trong 15 Phút</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {[
            {
              done: Boolean(stats && stats.productCount > 0),
              text: '1. Cập nhật Số Tài Khoản Ngân Hàng & đăng ít nhất 1 sản phẩm số lên Bio-Store',
              to: '/app/store',
            },
            {
              done: Boolean(stats && stats.totalLinks > 0),
              text: '2. Gắn 3 link Affiliate Shopee/TikTok vào Bio-Store để bắt đầu đo click',
              to: '/app/store',
            },
            {
              done: Boolean(stats && stats.totalInvoices > 0),
              text: '3. Tạo 1 hóa đơn VietQR thử nghiệm và kiểm tra giao diện thanh toán /pay/...',
              to: '/app/invoices',
            },
            {
              done: Boolean(user?.role === 'admin'),
              text: '4. Đọc Cẩm Nang Kiếm Tiền & kết nối SePay Webhook (5 phút, 0đ) để thu tiền 24/7',
              to: '/app/playbook',
            },
          ].map((step) => (
            <Link
              key={step.text}
              to={step.to}
              className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-200 hover:border-emerald-500/40"
            >
              <CheckCircle2
                className={`h-5 w-5 shrink-0 ${step.done ? 'text-emerald-400' : 'text-slate-600'}`}
              />
              <span>{step.text}</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
