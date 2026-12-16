import { useState } from 'react';
import { BookOpen, Check, Copy, DollarSign, Rocket, Server, Share2, Webhook } from 'lucide-react';
import { useAuth } from '../lib/authContext';

const SEEDING_SCRIPT = `Mình mới làm xong bộ tool miễn phí cho anh em bán Shopee / TikTok Shop:
1. Đóng khung Flash Sale + gắn Watermark chéo chống đối thủ ăn cắp ảnh cho hàng chục ảnh 1 lúc (nén WebP nhẹ tênh).
2. Tạo báo giá & Hóa đơn có sẵn mã VietQR điền sẵn số tiền gửi khách siêu chuyên nghiệp.
3. Tạo trang Bio-Store bán tài liệu/ebook hoặc gom link Affiliate Shopee có đo click thật.

Anh em vào dùng bản Free thoải mái tại: [LINK_CỦA_BẠN]
Ai cần mở không giới hạn nhớ nhập mã LAUNCH50 giảm 50% nhé!`;

export function PlaybookPage() {
  const { user } = useAuth();
  const [copiedId, setCopiedId] = useState('');

  const webhookUrl = `${window.location.origin}/api/webhooks/bank`;

  const copyText = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/40 p-6">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-xs font-extrabold text-amber-300">
          <BookOpen className="h-3.5 w-3.5" /> Kế Hoạch Thực Chiến Kiếm Tiền Online (KTOL Blueprint)
        </div>
        <h1 className="mt-2 text-2xl font-black text-white sm:text-3xl">
          Hướng Dẫn Triển Khai & Kiếm 15–50 Triệu/Tháng Từ Dự Án Này
        </h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-300">
          Toàn bộ mã nguồn CashKit Studio đã sẵn sàng chạy thực tế với chi phí vận hành gần như 0đ. Hãy làm đúng 4
          bước dưới đây để biến phần mềm này thành cỗ máy thu tiền 24/7.
        </p>
      </div>

      {/* 4 Money Streams */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[
          {
            icon: DollarSign,
            title: 'Luồng Tiền 1: Bán Gói Pro (99k/tháng) & Lifetime (499k)',
            text: 'Chủ shop Shopee/TikTok cần đóng khung & đóng watermark hàng loạt mỗi tuần. 40 khách mua Lifetime × 499k = ~20 triệu VNĐ doanh thu ngay tháng đầu, biên lợi nhuận >95%.',
          },
          {
            icon: Rocket,
            title: 'Luồng Tiền 2: Bán Sản Phẩm Số Trên Bio-Store (/u/cashkit)',
            text: 'Đóng gói bộ Prompt AI, File Excel tính giá vốn Shopee, Template Canva/Notion giá 99k–199k. Gắn link tải vào sản phẩm số -> khách quét VietQR tự mở link tải khi bạn đang ngủ.',
          },
          {
            icon: Share2,
            title: 'Luồng Tiền 3: Tuyển Đội Ngũ CTV Affiliate 35%',
            text: 'Bật hoa hồng 35% (174k/đơn Lifetime). Đăng tuyển CTV trong group MMO/KOC: bạn không cần bỏ tiền chạy Ads, chỉ chia hoa hồng khi tiền đã thực sự chảy vào ngân hàng.',
          },
          {
            icon: Server,
            title: 'Luồng Tiền 4: Bán Dịch Vụ White-Label Cho Agency / KOL',
            text: 'Đóng gói lại CashKit (đổi tên brand & màu trong 5 phút) bán đứt cho các Agency, giảng viên khóa học online hoặc cộng đồng bán hàng với giá 3–10 triệu/hệ thống.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center gap-2 text-emerald-400">
                <Icon className="h-5 w-5" />
                <h2 className="font-bold text-white">{card.title}</h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">{card.text}</p>
            </div>
          );
        })}
      </div>

      {/* SePay 5-Min Automation Guide */}
      <div className="rounded-3xl border border-emerald-500/30 bg-slate-900/80 p-6 space-y-4">
        <div className="flex items-center gap-2 text-emerald-400">
          <Webhook className="h-5 w-5" />
          <h2 className="text-lg font-black text-white">
            Kết Nối Nhận Tiền VietQR Tự Động 24/7 Trong 5 Phút (SePay / Casso)
          </h2>
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-300">
          <li>
            Vào trang <strong>Quản Trị Chủ Dự Án (/app/admin)</strong> → nhập Ngân hàng & Số tài khoản thật của bạn
            (khuyên dùng MB Bank, Vietcombank hoặc ACB) rồi bấm Lưu.
          </li>
          <li>
            Deploy dự án lên VPS/Railway/Render bằng file <code className="text-emerald-300">Dockerfile</code> có sẵn và
            đặt biến môi trường <code className="text-amber-300">DEMO_MODE=false</code>.
          </li>
          <li>
            Đăng ký tài khoản miễn phí tại <strong>SePay.vn</strong> (hoặc Casso.vn), liên kết tài khoản ngân hàng của bạn
            và tạo Webhook trỏ về URL sau:
          </li>
        </ol>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-700 bg-slate-950 p-3.5">
          <code className="break-all text-xs font-bold text-emerald-400">POST {webhookUrl}</code>
          <button
            type="button"
            onClick={() => copyText('wh', webhookUrl)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
          >
            {copiedId === 'wh' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedId === 'wh' ? 'Đã chép' : 'Copy URL'}
          </button>
        </div>

        <p className="text-xs text-slate-400">
          Đặt Header xác thực trong SePay là{' '}
          <code className="text-amber-300">Authorization: Apikey &lt;Webhook Secret trong trang Admin&gt;</code>. Từ đó,
          mọi giao dịch có nội dung <code className="text-emerald-300">CKP...</code> (mua gói SaaS),{' '}
          <code className="text-emerald-300">CKS...</code> (mua sản phẩm số Bio-Store) và{' '}
          <code className="text-emerald-300">CKI...</code> (thanh toán hóa đơn) đều tự kích hoạt 100% trong 3 giây!
        </p>
      </div>

      {/* Copy-Paste Traffic Script */}
      <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Mẫu Bài Đăng Kéo 100 Khách Đầu Tiên (0đ Tiền Ads)</h2>
          <button
            type="button"
            onClick={() =>
              copyText(
                'script',
                SEEDING_SCRIPT.replace('[LINK_CỦA_BẠN]', `${window.location.origin}/?ref=${user?.ref_code || 'CASHKIT'}`)
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
          >
            {copiedId === 'script' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedId === 'script' ? 'Đã Copy Bài Mẫu!' : 'Copy Kịch Bản Đăng Group'}
          </button>
        </div>
        <pre className="whitespace-pre-wrap rounded-2xl border border-slate-800 bg-slate-950/70 p-4 font-sans text-xs leading-relaxed text-slate-200">
          {SEEDING_SCRIPT.replace('[LINK_CỦA_BẠN]', `${window.location.origin}/?ref=${user?.ref_code || 'CASHKIT'}`)}
        </pre>
        <p className="text-xs text-slate-400">
          👉 Xem thêm file <code className="text-emerald-300">PLAYBOOK_KIEM_TIEN.md</code> trong thư mục dự án để đọc chi
          tiết lộ trình 30 ngày & cách chạy TikTok kéo traffic tự nhiên.
        </p>
      </div>
    </div>
  );
}
