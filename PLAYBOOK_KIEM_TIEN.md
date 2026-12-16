# Cẩm Nang Kiếm Tiền Online Thực Chiến Với CashKit Studio (KTOL Blueprint)

> **Mục tiêu:** Biến mã nguồn **CashKit Studio** trong thư mục `d:\KTOL` thành một cỗ máy tạo dòng tiền tự động **15–50 triệu VNĐ/tháng** với chi phí vận hành gần như **0đ/tháng** (không cần API AI trả phí, không mất % phí cổng thanh toán nhờ VietQR + SePay).

---

## 1. Tại sao mô hình CashKit Studio dễ kiếm tiền nhất cho Solo Founder?

1. **Biên lợi nhuận ~99%:** Toàn bộ xử lý ảnh hàng loạt, gắn khung Flash Sale, Watermark chống copy ảnh, xuất file `.ZIP` chạy 100% trên trình duyệt khách hàng. Server chỉ lưu SQLite siêu nhẹ — 1 VPS 4$/tháng gánh được hàng chục nghìn người dùng.
2. **Đánh trúng nỗi đau cấp bách trả tiền ngay:**
   - Chủ shop Shopee/TikTok Shop **phải** đóng khung sale & gắn watermark hàng loạt mỗi tuần -> sẵn sàng trả `99k/tháng` hoặc `499k trọn đời`.
   - Freelancer/Agency cần gửi báo giá & hóa đơn có sẵn **VietQR Napas247** cho chuyên nghiệp.
   - Creator/MMOer cần **Bio-Store** bán Ebook/Prompt/Template giao hàng tự động 24/7 mà không mất phí nền tảng nước ngoài.
3. **4 Nguồn thu nhập chồng lớp trên cùng 1 hệ thống:**
   - **Nguồn 1 — Bán gói SaaS Pro (`99.000đ/tháng`) & Founder Lifetime (`499.000đ`):** 100% tiền chảy thẳng vào tài khoản ngân hàng của bạn.
   - **Nguồn 2 — Bán Sản Phẩm Số trực tiếp trên `/u/cashkit`:** Ebook, Bộ Prompt AI, File Excel tính giá vốn Shopee, Template Canva/Notion. Khách chuyển khoản -> tự mở khóa link Google Drive/Notion lúc 2 giờ sáng.
   - **Nguồn 3 — Thu nhập từ Link Affiliate (`/r/...`) & Thu Lead Zalo/Email:** Chèn link Shopee/TikTok/Hosting ngay trên Bio-Store & tặng checklist miễn phí lấy data khách hàng.
   - **Nguồn 4 — Đòn bẩy đội ngũ Affiliate 35%:** Bật cơ chế chia `35%` hoa hồng tự động (`?ref=CODE`) để các bạn làm MMO/TikTok/Admin Group đi bán SaaS giúp bạn!

---

## 2. Thiết lập nhận tiền thật tự động 24/7 trong 10 phút

### Bước 1: Đổi mật khẩu Admin & cấu hình ngân hàng thật
1. Đăng nhập tài khoản Chủ Dự Án (`admin@cashkit.vn` / `Admin@123456`) → vào `/app/admin` → tab **Ngân Hàng, Giá Bán & AI**.
2. Chọn ngân hàng thật của bạn (MB Bank, Vietcombank, ACB, Techcombank...), điền **Số tài khoản** và **Tên chủ tài khoản (KHÔNG DẤU)**.
3. Tùy chỉnh giá gói Pro / Lifetime và tỷ lệ hoa hồng Affiliate (khuyên dùng `35%` để hấp dẫn CTV).
4. Sao chép **SePay / Casso Webhook Secret** (hoặc đổi thành chuỗi bí mật mới của riêng bạn) rồi bấm **Lưu Toàn Bộ Cấu Hình**.

### Bước 2: Deploy lên Internet (VPS / Railway / Render / Fly.io)
Dự án có sẵn `Dockerfile` chuẩn production:
- Khi deploy, tạo 1 Persistent Volume gắn vào `/app/data` để giữ file database `ktol.sqlite`.
- Bắt buộc thiết lập các biến môi trường sau trên production:
  ```env
  NODE_ENV=production
  PORT=3456
  DB_PATH=/app/data/ktol.sqlite
  JWT_SECRET=<chuỗi-ngẫu-nhiên-64-ký-tự>
  DEMO_MODE=false
  ```
  > **QUAN TRỌNG:** Khi chạy kiếm tiền thật PHẢI đặt `DEMO_MODE=false` để tắt toàn bộ nút "Giả lập chuyển khoản Demo" và nút đăng nhập 1-click Demo!

### Bước 3: Gắn SePay.vn (Miễn phí) để tự động kích hoạt sau 3 giây
1. Đăng ký tài khoản tại [SePay.vn](https://sepay.vn) và liên kết tài khoản ngân hàng nhận tiền của bạn.
2. Trong mục **Webhook** trên SePay, cấu hình:
   - **URL nhận Webhook:** `https://ten-mien-cua-ban.vn/api/webhooks/bank`
   - **Kiểu xác thực:** API Key (`Authorization: Apikey <Webhook Secret từ trang Admin>`)
   - **Sự kiện:** Chỉ bắn khi có tiền vào (`transferType = in`).
3. Hệ thống CashKit tự động nhận diện 3 loại giao dịch chỉ từ 1 webhook duy nhất:
   - `CKPxxxxxxx` → Tự động nâng cấp gói **Pro / Lifetime** + tự động cộng **35% hoa hồng** cho người giới thiệu!
   - `CKSxxxxxxx` → Tự động duyệt đơn **Sản Phẩm Số** trên Bio-Store & mở khóa link tải ngay trên màn hình người mua!
   - `CKIxxxxxxx` → Tự động gạch nợ **Hóa Đơn VietQR** sang trạng thái `ĐÃ THANH TOÁN`!

---

## 3. Lộ trình 30 ngày đạt mốc 15–50 Triệu VNĐ đầu tiên (0đ Tiền Ads)

### Tuần 1 (Ngày 1–7): Đóng gói mồi câu & 10 khách đầu tiên
- Thay 3 sản phẩm số mẫu trên `/u/cashkit` bằng tài liệu thật của bạn (hoặc bộ tài nguyên bạn tổng hợp: File Excel giá vốn Shopee, Bộ 500 Prompt AI, Bộ khung ảnh sale Canva).
- Tạo 1 video quay màn hình 30 giây bằng điện thoại/OBS cho thấy cảnh thả 20 ảnh sản phẩm vào **CashKit Studio** -> 1 click đóng khung Flash Sale + Watermark chéo + tải `.ZIP` trong 5 giây.
- Đăng bài chia sẻ công cụ miễn phí vào 10 group Facebook **Nghiện Shopee, Cộng Đồng Bán Hàng TikTok Shop, Freelancer Việt Nam** (dùng kịch bản có sẵn trong `/app/playbook`).
- Mục tiêu Tuần 1: **150 người dùng Free**, **10–15 khách mua Lifetime** với mã `LAUNCH50` (249.500đ) = **~3.5 triệu VNĐ** kiểm chứng thị trường.

### Tuần 2 (Ngày 8–14): Bật chuỗi Video ngắn TikTok / Reels + Lead Magnet
- Đăng đều 1–2 video ngắn/ngày theo 3 chủ đề cực dễ lên xu hướng:
  1. *"Cách chống đối thủ Shopee ăn cắp ảnh sản phẩm chỉ mất 5 giây"*
  2. *"Cách Freelancer gửi báo giá kèm mã VietQR khiến khách chuyển khoản ngay không chần chừ"*
  3. *"Cách mình tạo trang Bio bán Ebook nhận tiền tự động 24/7 khi đang ngủ"*
- Gắn link `/u/cashkit` lên Bio TikTok để vừa tặng file miễn phí (thu Lead Zalo), vừa bán sản phẩm số 99k–149k, vừa chuyển đổi lên SaaS Pro!

### Tuần 3–4 (Ngày 15–30): Nhân bản doanh thu với đội ngũ Affiliate 35%
- Nhắn tin mời 30 bạn làm nội dung MMO/KOC/Review công cụ AI:
  > *"Mình có nền tảng CashKit bán gói Lifetime 499k cho dân Shopee & Freelancer, hoa hồng 35% (174k/đơn) tự động ghi nhận real-time, rút tiền thẳng về ngân hàng. Bạn gửi mình tạo tặng gói Lifetime trải nghiệm trước nhé!"*
- Chỉ cần 10 CTV hoạt động đều, mỗi bạn ra 5 đơn/tháng = **50 đơn Lifetime (~25 triệu VNĐ doanh thu)** + doanh thu sản phẩm số thụ động từ Bio-Store!

---

## 4. Mẹo tối ưu lợi nhuận nâng cao
- **Tăng giá theo đợt (Launch Pricing):** 50 suất đầu cho dùng `LAUNCH50` (249.500đ) -> 100 suất tiếp theo dùng `KTOL30` (349.300đ) -> về giá gốc `499.000đ` hoặc nâng lên `799.000đ`.
- **Bật Gemini AI Turbo (miễn phí tier):** Lấy 1 API Key miễn phí từ Google AI Studio dán vào `/app/admin` -> mục **Google Gemini API Key** để nâng cấp trình viết content lên Gemini 2.5 Flash cho khách hàng Pro!
- **Mở rộng sang thị trường Quốc Tế (USD):** Bật link thanh toán LemonSqueezy ($9/tháng & $39 Lifetime) trong `/app/admin` và đăng sản phẩm lên Product Hunt / IndieHackers / Reddit `r/SideProject` (đã có nút đổi ngôn ngữ `VI ↔ EN` sẵn!).
