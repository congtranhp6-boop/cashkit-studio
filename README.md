# ⚡ CashKit Studio — Full-Stack Micro-SaaS & MMO Revenue Platform

**CashKit Studio** là nền tảng kiếm tiền online (KTOL) trọn gói dành cho Creator, Chủ Shop Shopee/TikTok Shop, Freelancer và Indie Hacker tại Việt Nam & Quốc Tế — sẵn sàng triển khai thực tế với **0đ chi phí API bắt buộc** (~99% biên lợi nhuận).

## Tính năng cốt lõi
1. **Studio Ảnh Shopee/TikTok & Watermark Hàng Loạt (`/app/studio`)**: Xử lý 1–50 ảnh bằng HTML5 Canvas + `jszip` (khung 1:1, 9:16, 16:9, nền studio, khung macOS, viền Flash Sale, nhãn giá, Watermark chéo chống trộm ảnh, nén WebP/JPEG/PNG và xuất `.ZIP`), hỗ trợ lưu Brand Preset cho gói Pro/Lifetime.
2. **Bio-Store Bán Sản Phẩm Số & Rút Gọn Link Affiliate (`/app/store`, `/u/:handle`, `/r/:code`)**:
   - Bán Ebook/Prompt/Template/Source code kèm **VietQR Napas247** — tự động mở khóa link tải bí mật ngay khi thanh toán thành công!
   - Rút gọn link Affiliate `/r/:code` đo tổng click + click duy nhất (unique IP/ngày) + thiết bị.
   - Form thu Lead khách hàng + xuất file CSV Excel.
3. **Báo Giá & Hóa Đơn VietQR Thông Minh (`/app/invoices`, `/pay/:slug`)**: Tự tính chiết khấu/VAT, nhúng VietQR điền sẵn số tiền & nội dung chuyển khoản, hỗ trợ in PDF A4 và khách báo đã chuyển khoản.
4. **Trợ Lý Viết Content Chốt Đơn (`/app/copywriter`)**: 4 bộ khung SEO Shopee, Kịch bản TikTok 3s Hook, Facebook Ads PAS/AIDA, Chốt đơn Zalo (chạy 100% miễn phí bằng engine tích hợp, tự nâng cấp lên Gemini 2.5 Flash nếu dán `GEMINI_API_KEY` trong Admin).
5. **Hệ Thống Affiliate 35% & Trung Tâm Quản Trị Chủ Dự Án (`/app/affiliate`, `/app/admin`)**:
   - Tự động tính hoa hồng 35% khi người được giới thiệu (`?ref=CODE`) nâng cấp gói.
   - Tích hợp sẵn **SePay & Casso Bank Webhook** (`POST /api/webhooks/bank`) tự động đối soát 3 loại giao dịch (`CKP...` SaaS, `CKS...` Sản phẩm số, `CKI...` Hóa đơn).
   - Server-side Dynamic OpenGraph/SEO Meta tags cho trang `/u/:handle` và `/pay/:slug` khi chia sẻ lên Facebook/Zalo.

---

## Khởi chạy nhanh

Yêu cầu: **Node.js >= 22.5** (đã xác thực chạy mượt trên Node `v26.13.0` với `node:sqlite` tích hợp sẵn, không cần biên dịch C++ native addons!).

```bash
# 1. Cài thư viện
npm install

# 2. Chạy môi trường phát triển (API + Vite Hot Reload)
npm run dev

# 3. Chạy kiểm thử tự động (End-to-End API, Paywall, Webhook & Affiliate)
npm test

# 4. Build bản Production & chạy server duy nhất (mặc định http://localhost:3456)
npm run build
npm start
```

## Tài khoản Demo có sẵn
- **Chủ Dự Án (Admin Full Quyền):** `admin@cashkit.vn` / `Admin@123456`
- **Seller Free (Test Paywall & VietQR Upgrade):** `seller@cashkit.vn` / `Seller@123456`
- **Bio-Store Mẫu:** `http://localhost:3456/u/cashkit`
- **Hóa Đơn VietQR Mẫu:** `http://localhost:3456/pay/INV-DEMO-01`
- **Mã giảm giá ra mắt:** `LAUNCH50` (-50%), `KTOL30` (-30%)

> ⚠️ **Lưu ý Production:** Copy `.env.example` thành `.env`, đổi `JWT_SECRET`, đặt **`DEMO_MODE=false`**, và xem hướng dẫn triển khai kiếm tiền thật trong [PLAYBOOK_KIEM_TIEN.md](./PLAYBOOK_KIEM_TIEN.md).
