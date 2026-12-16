import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calculator,
  Check,
  Crown,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  ShieldCheck,
  Sparkles,
  Store,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { useAuth } from '../lib/authContext';
import { DICT } from '../lib/i18n';
import { formatVnd } from '../lib/banks';

export function LandingPage() {
  const { user, plans, lang, setLang, openUpgradeModal } = useAuth();
  const t = DICT[lang];
  const navigate = useNavigate();

  // Interactive Revenue Calculator state
  const [dailyDigitalOrders, setDailyDigitalOrders] = useState(4);
  const [avgProductPrice, setAvgProductPrice] = useState(149000);
  const [monthlySaasReferrals, setMonthlySaasReferrals] = useState(25);

  const digitalMonthlyVnd = dailyDigitalOrders * 30 * avgProductPrice;
  const lifetimeVnd = plans?.lifetimeVnd ?? 499000;
  const proVnd = plans?.proMonthlyVnd ?? 99000;
  const commPct = plans?.affiliateCommissionPct ?? 35;
  const affiliateMonthlyVnd = Math.round(monthlySaasReferrals * lifetimeVnd * (commPct / 100));
  const totalMonthlyVnd = digitalMonthlyVnd + affiliateMonthlyVnd;

  const handlePlanCta = () => {
    if (user) {
      openUpgradeModal();
    } else {
      navigate('/auth?mode=register');
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Launch Promo Strip */}
      <div className="bg-gradient-to-r from-emerald-600 via-teal-500 to-amber-500 px-4 py-2 text-center text-xs font-bold text-slate-950">
        <span>🔥 {plans?.announcement || 'Ưu đãi Ra Mắt: Nhập mã LAUNCH50 giảm ngay 50% gói Founder Lifetime!'}</span>
      </div>

      {/* Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-amber-400 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Zap className="h-5 w-5 fill-current" />
            </div>
            <div>
              <span className="text-lg font-extrabold tracking-tight text-white">CashKit Studio</span>
              <span className="ml-2 hidden rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 sm:inline">
                v1.0 PRO
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-5 whitespace-nowrap text-sm font-medium text-slate-300 lg:flex">
            <a href="#features" className="hover:text-white">Tính năng</a>
            <a href="#calculator" className="hover:text-white">Tính thu nhập</a>
            <a href="#pricing" className="hover:text-white">Bảng giá</a>
            <Link to="/u/cashkit" className="text-emerald-400 hover:text-emerald-300">
              Bio-Store Mẫu
            </Link>
            <Link to={user ? '/app/shield' : '/auth?mode=register'} className="text-rose-300 hover:text-rose-200">
              Chống Bom &amp; Tráo Shopee
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
              className="hidden items-center gap-1 rounded-xl border border-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-900 sm:inline-flex"
            >
              <Globe className="h-3.5 w-3.5" /> {lang.toUpperCase()}
            </button>
            {user ? (
              <Link
                to="/app"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400"
              >
                Vào Workspace <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/auth?mode=login"
                  className="rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-300 hover:text-white"
                >
                  {t.login}
                </Link>
                <Link
                  to="/auth?mode=register"
                  className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-4 py-2 text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 hover:brightness-110"
                >
                  {t.register}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden px-4 pb-20 pt-16 sm:px-6 lg:pt-24">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[500px] bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.16),transparent_65%)]" />
        <div className="relative mx-auto max-w-5xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 text-xs font-bold text-emerald-300">
            <Sparkles className="h-3.5 w-3.5" /> {t.heroBadge}
          </div>

          <h1 className="mt-6 text-4xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl lg:leading-[1.1]">
            {t.heroTitle}
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
            {t.heroDesc}
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
            <Link
              to={user ? '/app' : '/auth?mode=register'}
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 px-7 py-4 text-base font-extrabold text-slate-950 shadow-xl shadow-emerald-500/25 transition hover:scale-[1.02]"
            >
              {t.startFree} <ArrowRight className="h-5 w-5" />
            </Link>
            <Link
              to="/u/cashkit"
              className="inline-flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-900/90 px-6 py-4 text-sm font-bold text-white hover:border-emerald-500/50 hover:bg-slate-800"
            >
              <Store className="h-4 w-4 text-emerald-400" /> {t.viewDemoStore}
              <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            </Link>
            <Link
              to={user ? '/app/shield' : '/auth?mode=register'}
              className="inline-flex items-center gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-6 py-4 text-sm font-bold text-rose-200 hover:border-rose-400 hover:bg-rose-500/20"
            >
              <ShieldCheck className="h-4 w-4 text-rose-400" /> Lá Chắn Chống Bom &amp; Tráo Shopee
            </Link>
          </div>

          {/* Proof Stats */}
          <div className="mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { val: '~99%', label: 'Biên lợi nhuận (0đ phí API)' },
              { val: '24/7', label: 'Tự động giao hàng qua VietQR' },
              { val: '35%', label: 'Hoa hồng Affiliate trọn đời' },
              { val: '4-in-1', label: 'SaaS + Store + Studio + CRM' },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-center"
              >
                <p className="text-2xl font-black text-emerald-400 sm:text-3xl">{stat.val}</p>
                <p className="mt-1 text-xs font-medium text-slate-400">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4 Revenue Pillars */}
      <section id="features" className="border-t border-slate-800/80 px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">
              5 Cỗ Máy Tạo Tiền &amp; Bảo Vệ Doanh Thu Tích Hợp Sẵn
            </p>
            <h2 className="mt-2 text-3xl font-black text-white sm:text-4xl">
              Một Nền Tảng — Tăng Doanh Thu &amp; Chặn Thất Thoát Bom/Tráo Hàng
            </h2>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
            {[
              {
                icon: ShieldCheck,
                color: 'text-rose-400 bg-rose-500/15',
                title: '1. Lá Chắn Chống Bom & Tráo Hàng Shopee (Miễn Phí 100% · Auto 24/7)',
                desc: 'Mở MIỄN PHÍ toàn bộ cho mọi chủ shop! Tự động cảnh báo & đọc giọng nói tiếng Việt ngay khi có đơn mới trên banhang.shopee.vn, App Shopee Seller Center và Telegram — bắt chuẩn cả khi Shopee ẩn SĐT (******78). Kèm Trạm Quay Video Đóng Gói đóng dấu giờ thực.',
                bullets: ['Extension Chrome/Cốc Cốc gắn cảnh báo trực tiếp lên banhang.shopee.vn', 'Liên kết App Shopee Seller Center (Android MacroDroid & iPhone Shortcut)', 'Trạm quay video bằng chứng đóng gói có giờ thực + in tem niêm phong'],
              },
              {
                icon: Store,
                color: 'text-emerald-400 bg-emerald-500/15',
                title: '2. Bio-Store & Bán Sản Phẩm Số Giao Hàng Tự Động',
                desc: 'Tạo trang /u/ten-ban trong 2 phút để bán Ebook, Prompt AI, Template Excel/Notion, Source code. Khách quét VietQR -> SePay webhook tự mở khóa link tải tức thì 24/7. Kèm rút gọn link Affiliate (/r/...) đo click thật & thu Lead Zalo.',
                bullets: ['Giao file số tự động sau chuyển khoản', 'Rút gọn link Shopee/TikTok đếm click unique', 'Thu thập khách hàng tiềm năng (Lead CRM)'],
              },
              {
                icon: ImageIcon,
                color: 'text-amber-400 bg-amber-500/15',
                title: '3. Studio Xử Lý Ảnh Shopee / TikTok & Watermark Hàng Loạt',
                desc: 'Đóng khung Flash Sale, gắn nhãn Freeship, chèn nền studio 3D/mockup và đóng dấu watermark chéo chống đối thủ ăn cắp ảnh cho 50 ảnh cùng lúc, nén WebP siêu nhẹ và tải xuống 1 file .ZIP — chạy 100% trình duyệt không tốn 1 xu server.',
                bullets: ['Chuẩn khung 1:1 Shopee, 9:16 TikTok, 16:9 HD', 'Watermark chéo toàn ảnh chống copy đối thủ', 'Xuất hàng loạt .ZIP & lưu Bộ Nhận Diện Brand'],
              },
              {
                icon: FileText,
                color: 'text-sky-400 bg-sky-500/15',
                title: '4. Báo Giá & Hóa Đơn Thanh Toán Kèm Mã VietQR Sống',
                desc: 'Freelancer, Agency và Chủ Shop tạo hóa đơn chuyên nghiệp trong 30 giây, gửi link /pay/slug cho khách. Mã VietQR tự điền sẵn số tiền & nội dung chuyển khoản, hỗ trợ in PDF A4 chuẩn đẹp và đối soát tự động.',
                bullets: ['Tự động tính VAT, chiết khấu & tổng tiền', 'Tạo mã VietQR Napas247 chuẩn mọi ngân hàng VN', 'In/Xuất PDF A4 sạch sẽ chỉ với 1 click'],
              },
              {
                icon: Users,
                color: 'text-purple-400 bg-purple-500/15',
                title: '5. Viết Content Chốt Đơn + Hệ Thống Affiliate 35%',
                desc: 'Công cụ viết mô tả chuẩn SEO Shopee, kịch bản TikTok 3 giây hook, Facebook Ads PAS/AIDA chạy miễn phí không cần API Key (và nâng cấp được Gemini AI). Kèm hệ thống tiếp thị liên kết tự tính hoa hồng 35% giúp đội ngũ CTV bán SaaS hộ bạn!',
                bullets: ['4 bộ khung viết bài chốt đơn thực chiến', 'Link giới thiệu ?ref= tự chia hoa hồng 35%', 'Trang Admin quản trị doanh thu, Coupon & Webhook'],
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-3xl border border-slate-800 bg-slate-900/60 p-7 transition hover:border-slate-700"
                >
                  <div className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl ${item.color}`}>
                    <Icon className="h-6 w-6" />
                  </div>
                  <h3 className="mt-5 text-xl font-bold text-white">{item.title}</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-400">{item.desc}</p>
                  <ul className="mt-4 space-y-2">
                    {item.bullets.map((b) => (
                      <li key={b} className="flex items-center gap-2 text-xs font-medium text-slate-200">
                        <Check className="h-4 w-4 shrink-0 text-emerald-400" /> {b}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Interactive Revenue Calculator */}
      <section id="calculator" className="border-t border-slate-800/80 bg-slate-900/30 px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-5xl rounded-3xl border border-emerald-500/25 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/30 p-6 sm:p-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
                <Calculator className="h-4 w-4" /> Mô Phỏng Dòng Tiền Thực Tế
              </div>
              <h2 className="mt-1 text-2xl font-black text-white sm:text-3xl">
                Tính Nhanh Thu Nhập Tiềm Năng Mỗi Tháng
              </h2>
            </div>
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-3 text-right">
              <p className="text-xs font-semibold text-emerald-300">Ước tính tổng doanh thu / tháng</p>
              <p className="text-3xl font-black text-emerald-400">{formatVnd(totalMonthlyVnd)}</p>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-400">Đơn sản phẩm số / ngày</span>
                <span className="font-mono text-emerald-400">{dailyDigitalOrders} đơn/ngày</span>
              </div>
              <input
                type="range"
                min={0}
                max={30}
                value={dailyDigitalOrders}
                onChange={(e) => setDailyDigitalOrders(Number(e.target.value))}
                className="mt-3 w-full accent-emerald-500"
              />
              <p className="mt-2 text-[11px] text-slate-500">
                Tương đương {dailyDigitalOrders * 30} đơn/tháng bán tự động trên Bio-Store.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-400">Giá bán trung bình / sản phẩm</span>
                <span className="font-mono text-emerald-400">{formatVnd(avgProductPrice)}</span>
              </div>
              <input
                type="range"
                min={49000}
                max={599000}
                step={10000}
                value={avgProductPrice}
                onChange={(e) => setAvgProductPrice(Number(e.target.value))}
                className="mt-3 w-full accent-emerald-500"
              />
              <p className="mt-2 text-[11px] text-slate-500">
                Doanh thu sản phẩm số: <strong className="text-white">{formatVnd(digitalMonthlyVnd)}</strong>
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-400">Khách nâng cấp SaaS / tháng</span>
                <span className="font-mono text-amber-400">{monthlySaasReferrals} khách</span>
              </div>
              <input
                type="range"
                min={0}
                max={150}
                value={monthlySaasReferrals}
                onChange={(e) => setMonthlySaasReferrals(Number(e.target.value))}
                className="mt-3 w-full accent-amber-400"
              />
              <p className="mt-2 text-[11px] text-slate-500">
                Hoa hồng {commPct}% (hoặc 100% nếu bạn là chủ SaaS):{' '}
                <strong className="text-amber-300">{formatVnd(affiliateMonthlyVnd)}</strong>
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-950/60 px-5 py-4">
            <div className="flex items-center gap-3 text-sm text-slate-300">
              <TrendingUp className="h-5 w-5 shrink-0 text-emerald-400" />
              <span>
                Nếu bạn triển khai CashKit làm <strong>SaaS của riêng mình</strong>, 100% tiền bán gói Lifetime (
                {formatVnd(lifetimeVnd)} × {monthlySaasReferrals} khách ={' '}
                <strong className="text-emerald-400">{formatVnd(monthlySaasReferrals * lifetimeVnd)}</strong>) chảy thẳng về
                tài khoản ngân hàng của bạn!
              </span>
            </div>
            <Link
              to="/auth?mode=login"
              className="shrink-0 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
            >
              Trải Nghiệm Trang Quản Trị Admin →
            </Link>
          </div>
        </div>
      </section>

      {/* Pricing Section */}
      <section id="pricing" className="border-t border-slate-800/80 px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Bảng Giá Minh Bạch — Không Phí Ẩn
            </p>
            <h2 className="mt-2 text-3xl font-black text-white sm:text-4xl">
              Bắt Đầu Miễn Phí, Mở Rộng Không Giới Hạn
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Nhập mã <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono font-bold text-emerald-300">LAUNCH50</span> khi thanh toán VietQR để giảm ngay 50%!
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Free */}
            <div className="flex flex-col justify-between rounded-3xl border border-slate-800 bg-slate-900/60 p-7">
              <div>
                <h3 className="text-lg font-bold text-white">Khởi Đầu (Free)</h3>
                <p className="mt-1 text-xs text-slate-400">Dùng thử ngay mọi công cụ bán hàng</p>
                <p className="mt-5 text-4xl font-black text-white">0đ</p>
                <ul className="mt-6 space-y-3 text-sm text-slate-300">
                  {[
                    'Xử lý tối đa 3 ảnh/lượt (1080p) + Watermark',
                    '1 Bio-Store + 1 Sản phẩm số + 3 Link Affiliate',
                    'Tối đa 3 Hóa đơn thanh toán VietQR',
                    '5 lượt viết Content bán hàng mỗi ngày',
                    'Tham gia Affiliate kiếm 35% hoa hồng',
                  ].map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                to="/auth?mode=register"
                className="mt-8 block rounded-xl border border-slate-700 bg-slate-800 py-3 text-center text-sm font-bold text-white hover:bg-slate-700"
              >
                Tạo Tài Khoản Miễn Phí
              </Link>
            </div>

            {/* Pro Monthly */}
            <div className="flex flex-col justify-between rounded-3xl border border-emerald-500/40 bg-slate-900/90 p-7">
              <div>
                <h3 className="text-lg font-bold text-emerald-300">Seller Pro</h3>
                <p className="mt-1 text-xs text-slate-400">Cho chủ shop & freelancer tăng tốc</p>
                <div className="mt-5 flex items-baseline gap-1.5">
                  <span className="text-4xl font-black text-white">{formatVnd(proVnd)}</span>
                  <span className="text-sm text-slate-400">/ tháng</span>
                </div>
                <ul className="mt-6 space-y-3 text-sm text-slate-200">
                  {[
                    'Xuất 50+ ảnh cùng lúc thành file .ZIP (2K/4K)',
                    'Không giới hạn Sản phẩm số & Link Affiliate',
                    'Không giới hạn Hóa đơn VietQR & In PDF A4',
                    'Viết Content chốt đơn không giới hạn',
                    'Lưu Bộ Nhận Diện Thương Hiệu (Brand Preset)',
                    'Xóa chữ "Powered by CashKit" trên Bio-Store',
                  ].map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={handlePlanCta}
                className="mt-8 w-full rounded-xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
              >
                Chọn Gói Pro ({formatVnd(proVnd)})
              </button>
            </div>

            {/* Lifetime */}
            <div className="relative flex flex-col justify-between rounded-3xl border-2 border-amber-400/70 bg-gradient-to-b from-amber-500/10 to-slate-900 p-7 shadow-2xl shadow-amber-500/10">
              <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-3.5 py-1 text-xs font-black uppercase text-slate-950">
                🔥 Best Value — Trả 1 Lần Dùng Mãi Mãi
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <Crown className="h-5 w-5 text-amber-400" />
                  <h3 className="text-lg font-bold text-amber-300">Founder Lifetime</h3>
                </div>
                <p className="mt-1 text-xs text-slate-300">Tiết kiệm hơn 80% so với đóng phí tháng</p>
                <div className="mt-5 flex items-baseline gap-2">
                  <span className="text-4xl font-black text-white">{formatVnd(lifetimeVnd)}</span>
                  <span className="text-sm text-slate-400">/ trọn đời</span>
                </div>
                <ul className="mt-6 space-y-3 text-sm text-slate-100">
                  {[
                    'Toàn bộ quyền lợi gói Seller Pro VĨNH VIỄN',
                    'Không bao giờ lo gia hạn hàng tháng',
                    'Hưởng mọi công cụ mới cập nhật miễn phí',
                    'Ưu tiên hỗ trợ cấu hình SePay Webhook & Store',
                    'Quét mã VietQR kích hoạt tự động trong 10 giây',
                  ].map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={handlePlanCta}
                className="mt-8 w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 py-3.5 text-sm font-black text-slate-950 shadow-lg hover:brightness-110"
              >
                Sở Hữu Trọn Đời Ngay
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-800/80 px-4 py-10 text-center text-xs text-slate-500">
        <p className="font-semibold text-slate-300">CashKit Studio — Nền Tảng Micro-SaaS & Kiếm Tiền Online Toàn Diện</p>
        <p className="mt-1.5">
          Hỗ trợ VietQR Napas247 · SePay / Casso Webhook ·{' '}
          <a
            href={plans?.supportFacebook || 'https://www.facebook.com/thaihoang30'}
            target="_blank"
            rel="noreferrer"
            className="font-bold text-sky-400 hover:underline"
          >
            Liên hệ Facebook hỗ trợ trực tiếp
          </a>
        </p>
      </footer>
    </div>
  );
}
