export interface DigitalProductFile {
  filename: string;
  contentType: string;
  content: string;
}

const SUPPORT_FB = 'https://www.facebook.com/thaihoang30';

function buildPromptsMasterbook(): string {
  const items = [
    // TikTok 3s Viral Hooks
    {
      cat: 'TikTok Hook 3s',
      title: 'Hook Đánh Trúng Nỗi Đau (Review Gia Dụng / Công Nghệ)',
      body: `"Dừng lại 5 giây nếu bạn vẫn đang tốn hàng trăm nghìn cho [VẤN ĐỀ CŨ] mà chẳng hiệu quả! Hôm nay mình test trực tiếp [TÊN SẢN PHẨM] ngay tại nhà xem có đáng tiền thật không nhé..."`,
    },
    {
      cat: 'TikTok Hook 3s',
      title: 'Hook Phản Biện Gây Tò Mò (Tỷ lệ xem hết > 60%)',
      body: `"Thật sự khuyên mọi người ĐỪNG mua [TÊN SẢN PHẨM] nếu bạn chưa xem hết 3 nhược điểm này của nó! Điều số 3 làm mình bất ngờ luôn..."`,
    },
    {
      cat: 'TikTok Hook 3s',
      title: 'Hook So Sánh Trước & Sau (Mỹ Phẩm / Thời Trang)',
      body: `"Đây là góc làm việc / làn da của mình 14 ngày trước — và đây là hôm nay sau khi đổi đúng 1 món giá chưa tới 200 cành!"`,
    },
    {
      cat: 'TikTok Hook 3s',
      title: 'Hook Kể Chuyện Tiếc Nuối (Cực dễ cắn đề xuất tự nhiên)',
      body: `"Giá mà có ai chỉ cho mình món [TÊN SẢN PHẨM] này từ 6 tháng trước thì đã đỡ mất cả đống thời gian lẫn tiền ngu rồi..."`,
    },
    {
      cat: 'TikTok Hook 3s',
      title: 'Hook Con Số Cụ Thể (Chạy Ads TikTok Shop)',
      body: `"Hơn 12.000 lượt bán trên Shopee mà đánh giá vẫn 4.9 sao — mình đặt thử [TÊN SẢN PHẨM] về kiểm chứng xem có đúng như lời đồn không!"`,
    },
    {
      cat: 'TikTok Hook 3s',
      title: 'Hook Dành Cho Chủ Shop / Dân Văn Phòng',
      body: `"3 món đồ dưới 300k giúp dân văn phòng / chủ shop tiết kiệm ít nhất 2 tiếng mỗi ngày — món số 2 gần như ai cũng cần!"`,
    },
    // Kịch Bản Quay TikTok Full 30s
    {
      cat: 'Kịch Bản TikTok',
      title: 'Kịch Bản Review 30s — Công Thức H.A.D.C (Hook - Agitate - Demo - CTA)',
      body: `[0-3s | Cận cảnh sản phẩm đang hoạt động]\n"Ai bán hàng online / làm việc ở nhà mà chưa có em [TÊN SP] này thì quá phí!"\n\n[3-10s | Quay cảnh làm cách cũ bất tiện]\n"Trước mỗi lần [NỖI ĐAU] là mình mất cả buổi, vừa mệt vừa tốn kém..."\n\n[10-22s | Quay thực tế 3 góc dùng sản phẩm, cắt nhanh mỗi 2s]\n"Đổi sang em này xong: thứ nhất [LỢI ÍCH 1], thứ hai [LỢI ÍCH 2], và đặc biệt là [ĐIỂM ĂN TIỀN NHẤT]."\n\n[22-30s | Chỉ tay xuống giỏ hàng vàng]\n"Hôm nay shop đang trợ giá còn [GIÁ SALE] kèm Freeship. Bấm giỏ hàng góc trái kẻo hết voucher nha!"`,
    },
    {
      cat: 'Kịch Bản TikTok',
      title: 'Kịch Bản Đập Hộp (Unboxing) Tạo Tin Tưởng Tuyệt Đối',
      body: `[0-3s | Rạch hộp ngay trước ống kính]\n"Đặt thử [TÊN SP] đang hot rần rần tuần này, cùng mình bóc hộp xem chất lượng thật ngoài đời nhé!"\n\n[3-15s | Zoom cận chất liệu, đường may / độ hoàn thiện]\n"Cầm trên tay cảm giác đầu tiên là rất chắc chắn, đóng gói chống sốc 2 lớp cẩn thận. Bên trong gồm [LIỆT KÊ PHỤ KIỆN]."\n\n[15-26s | Test công năng thật]\n"Test thử ngay cho mọi người xem kết quả nhé... Quá ổn áp trong tầm giá [GIÁ]."\n\n[26-35s | CTA]\n"Mình ghim đúng link shop chính hãng ở giỏ hàng góc trái cho ai cần đỡ mua nhầm hàng loại 2 nhé!"`,
    },
    {
      cat: 'Kịch Bản TikTok',
      title: 'Kịch Bản Livestream 4 Nhịp Chốt Đơn Liên Tục',
      body: `NHỊP 1 (Giữ mắt xem 2 phút đầu): "Mọi người vào live thả tim giúp em lên 2.000 tim, em tung ngay 10 suất Flash Sale [TÊN SP] giảm 50% chỉ dành riêng trên phiên live này!"\nNHỊP 2 (Cầm sản phẩm demo cận camera): Chỉ rõ chất liệu, kích thước, so sánh với hàng trôi nổi giá rẻ.\nNHỊP 3 (Đọc tên khách & tạo FOMO): "Chị Lan Anh chốt mã 01 rồi nha, còn đúng 4 suất giá hời cuối cùng thôi cả nhà ơi!"\nNHỊP 4 (Đếm ngược 10 giây ghim deal): "10 - 9 - 8... hết 10 giây em hạ ghim về giá gốc nha cả nhà, bấm Mua Ngay đi ạ!"`,
    },
    // Prompt ChatGPT / Gemini Bán Hàng
    {
      cat: 'Prompt AI Shopee/Ads',
      title: 'Prompt Viết Tên & Mô Tả Sản Phẩm Chuẩn SEO Shopee Top Tìm Kiếm',
      body: `Hãy đóng vai chuyên gia tối ưu gian hàng Shopee Mall có 5 năm kinh nghiệm. Hãy viết giúp tôi:\n1. 5 tiêu đề sản phẩm chuẩn SEO (95-118 ký tự), đặt từ khóa chính người mua hay gõ trong 40 ký tự đầu tiên.\n2. Bộ mô tả sản phẩm chia rõ: Lợi ích nổi bật (dạng bullet có emoji), Thông số kỹ thuật, Hướng dẫn sử dụng, Chính sách đổi trả bảo hành 15 ngày tạo độ tin cậy.\n3. 15 hashtag có lượng tìm kiếm cao.\n\nThông tin sản phẩm:\n- Tên SP: [ĐIỀN TÊN SP]\n- Đối tượng mua: [ĐIỀN ĐỐI TƯỢNG]\n- Điểm mạnh vượt trội: [ĐIỀN USP]\n- Giá bán & Ưu đãi: [ĐIỀN GIÁ]`,
    },
    {
      cat: 'Prompt AI Shopee/Ads',
      title: 'Prompt Viết 3 Bài Facebook Ads Công Thức PAS + AIDA Chạy Tin Nhắn Rẻ',
      body: `Bạn là Copywriter chuyên chạy Facebook Ads chuyển đổi tin nhắn tại thị trường Việt Nam. Hãy viết 3 mẫu quảng cáo cho sản phẩm [TÊN SP] giá [GIÁ BÁN]:\n- Mẫu 1 theo công thức PAS (Nỗi đau -> Khoét sâu -> Giải pháp -> Quà tặng).\n- Mẫu 2 dạng Storytelling (Kể chuyện người dùng thật không giống quảng cáo).\n- Mẫu 3 dạng Flash Sale khan hiếm cuối tuần.\nYêu cầu: 3 dòng đầu tiên phải gây dừng cuộn cực mạnh (trước nút "Xem thêm"), ngôn ngữ tự nhiên đời thường, tránh từ vi phạm chính sách Facebook (không dùng từ cam kết tuyệt đối 100%, trị dứt điểm...).`,
    },
    {
      cat: 'Prompt AI Shopee/Ads',
      title: 'Prompt Lập Kế Hoạch 30 Video TikTok Bán Hàng Không Bao Giờ Bí Ý Tưởng',
      body: `Hãy lập bảng kế hoạch 30 video TikTok/Reels kéo khách hàng tiềm năng cho ngách [NGÁCH HÀNG CỦA BẠN] theo tỷ lệ:\n- 10 video chia sẻ mẹo/kiến thức miễn phí (kéo follow & tạo uy tín)\n- 10 video giải đáp thắc mắc/xử lý nỗi lo khách hàng\n- 10 video review/chứng minh kết quả bán hàng trực tiếp\nVới mỗi video, hãy ghi rõ: Tiêu đề, Hook 3 giây đầu, Nội dung chính, và Kêu gọi hành động (CTA) dẫn về link Bio-Store hoặc Giỏ hàng.`,
    },
    {
      cat: 'Prompt AI Shopee/Ads',
      title: 'Prompt Xử Lý Đánh Giá 1–2 Sao Trên Shopee Chuyên Nghiệp (Biến Khách Giận Thành Khách Quen)',
      body: `Khách hàng vừa đánh giá 1 sao cho shop tôi với nội dung: "[DÁN BÌNH LUẬN CỦA KHÁCH]".\nHãy viết 2 phản hồi:\n1. Một câu trả lời công khai dưới phần đánh giá thật lịch sự, cầu thị, thể hiện trách nhiệm bảo hành đổi mới để những khách hàng mới đọc vào vẫn tin tưởng mua hàng.\n2. Một tin nhắn inbox riêng xin lỗi chân thành kèm phương án đổi mới miễn phí / hoàn tiền + tặng voucher 30k cho đơn sau.`,
    },
    {
      cat: 'Prompt AI Shopee/Ads',
      title: 'Prompt Tạo Sản Phẩm Số (Ebook / Checklist / Khóa Mini) Trong 48 Giờ',
      body: `Tôi muốn tạo một sản phẩm số (Ebook PDF + Template) giá bán 99.000đ - 149.000đ cho đối tượng [ĐỐI TƯỢNG, VD: người mới bán hàng Shopee / sinh viên học tiếng Anh].\nHãy giúp tôi:\n1. Đề xuất 5 ý tưởng tiêu đề sản phẩm nghe hấp dẫn, giải quyết đúng 1 vấn đề cấp bách.\n2. Lập mục lục chi tiết 6 chương thực hành từng bước (ít lý thuyết, nhiều ví dụ & mẫu áp dụng ngay).\n3. Viết đoạn mô tả bán hàng ngắn gọn để đăng lên CashKit Bio-Store.`,
    },
    // Kịch Bản Chốt Đơn Zalo / Messenger
    {
      cat: 'Chốt Đơn Zalo/Inbox',
      title: 'Xử Lý Từ Chối: "Giá Hơi Cao / Shop Kia Bán Rẻ Hơn"',
      body: `"Dạ em hiểu cảm giác của anh/chị ạ! Đúng là trên thị trường có loại nhìn hình giống nhưng giá rẻ hơn 30-40%, chủ yếu cắt giảm chất liệu và không có bảo hành đổi mới.\nBên em cam kết chuẩn loại 1, lỗi 1 đổi 1 trong 15 ngày và hỗ trợ 1-1 trọn đời. Tính ra chia cho 1 năm sử dụng chỉ tốn chưa tới 1.000đ/ngày mà yên tâm hoàn toàn.\nHôm nay em hỗ trợ riêng anh/chị mã Freeship + giảm thêm [SỐ TIỀN], em lên đơn gửi link VietQR gọn cho mình luôn nhé ạ!"`,
    },
    {
      cat: 'Chốt Đơn Zalo/Inbox',
      title: 'Xử Lý Từ Chối: "Để Chị Suy Nghĩ / Hỏi Ý Kiến Đã Nhé"',
      body: `"Dạ vâng anh/chị cứ cân nhắc thoải mái ạ! Chỉ là để em hỗ trợ đúng chỗ anh/chị còn lăn tăn nhất — không biết mình đang băn khoăn về [chất lượng / kích thước / cách dùng] hay mức giá ạ?\nEm lưu ý nhẹ là suất ưu đãi [TÊN ƯU ĐÃI] tối nay 22h sẽ đóng lại, nên nếu mình thích thì cứ nhắn em chữ 'GIỮ SUẤT' để em giữ giá ưu đãi cho mình tới trưa mai nhé!"`,
    },
    {
      cat: 'Chốt Đơn Zalo/Inbox',
      title: 'Tin Nhắn Follow-up Sau 24h Thu Hồi 30% Đơn Bị Rơi',
      body: `"Chào anh/chị [TÊN] ạ 😊 Hôm qua thấy anh/chị có quan tâm tới [TÊN SP], hôm nay bên em vừa về thêm đợt hàng mới kèm suất quà tặng [QUÀ TẶNG] cho 10 khách đầu tiên.\nAnh/chị có muốn em giữ trước 1 suất giao sớm trong hôm nay không ạ? Phản hồi em 1 tin để em chuẩn bị hàng đẹp nhất cho mình nha!"`,
    },
    {
      cat: 'Chốt Đơn Zalo/Inbox',
      title: 'Kịch Bản Upsell Combo Sau Khi Khách Vừa Chốt 1 Món',
      body: `"Em đã xác nhận đơn [TÊN SP 1] cho anh/chị rồi ạ! ❤️ À, 8/10 khách mua mẫu này đều lấy kèm thêm [TÊN SP 2] vì dùng chung hiệu quả gấp đôi mà bình thường bán lẻ [GIÁ LẺ], ghép chung đơn này em trợ giá chỉ còn [GIÁ COMBO] (đỡ tốn thêm phí ship luôn).\nAnh/chị có muốn em bỏ kèm luôn vào hộp gửi đi 1 lượt không ạ?"`,
    },
  ];

  const itemsJson = JSON.stringify(items);

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Bộ Kho Prompt AI, Kịch Bản TikTok & Chốt Đơn Thực Chiến — CashKit Studio</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #090d16; color: #e2e8f0; line-height: 1.6; }
    .wrap { max-width: 980px; margin: 0 auto; padding: 32px 18px 80px; }
    .hero { background: linear-gradient(135deg, #064e3b, #0f172a 60%, #451a03); border: 1px solid rgba(16,185,129,.35); border-radius: 24px; padding: 28px; margin-bottom: 24px; }
    .badge { display: inline-block; background: rgba(16,185,129,.2); color: #6ee7b7; font-size: 11px; font-weight: 800; padding: 4px 12px; border-radius: 999px; letter-spacing: .05em; text-transform: uppercase; }
    h1 { margin: 12px 0 8px; font-size: 28px; color: #fff; line-height: 1.25; }
    .sub { color: #cbd5e1; font-size: 14px; margin: 0; }
    .controls { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 20px; }
    .search { flex: 1; min-width: 240px; padding: 12px 16px; border-radius: 14px; border: 1px solid #334155; background: #0f172a; color: #fff; font-size: 14px; }
    .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
    .tab { border: 1px solid #334155; background: #0f172a; color: #cbd5e1; padding: 8px 14px; border-radius: 12px; font-size: 12px; font-weight: 700; cursor: pointer; }
    .tab.active { background: #10b981; color: #022c22; border-color: #10b981; }
    .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 20px; padding: 20px; margin-bottom: 14px; }
    .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 10px; }
    .cat { font-size: 11px; font-weight: 800; color: #fbbf24; text-transform: uppercase; }
    .title { margin: 2px 0 0; font-size: 16px; font-weight: 800; color: #fff; }
    .copy-btn { background: #1e293b; color: #fff; border: 1px solid #334155; border-radius: 10px; padding: 8px 14px; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; }
    .copy-btn:hover { background: #10b981; color: #022c22; border-color: #10b981; }
    pre { white-space: pre-wrap; font-family: inherit; background: #020617; border: 1px solid #1e293b; border-radius: 14px; padding: 14px; margin: 0; font-size: 14px; color: #e2e8f0; }
    .footer { margin-top: 36px; text-align: center; padding: 20px; border-top: 1px solid #1e293b; font-size: 13px; color: #94a3b8; }
    .footer a { color: #34d399; font-weight: 700; text-decoration: none; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <span class="badge">Bản Quyền CashKit Studio · Dùng Offline Trọn Đời</span>
      <h1>Bộ Kho Prompt AI, Kịch Bản TikTok Triệu View & Chốt Đơn Thực Chiến 2026</h1>
      <p class="sub">Tìm nhanh theo từ khóa, chọn danh mục và bấm 1 nút để copy áp dụng ngay cho Shopee, TikTok Shop, Facebook Ads & Zalo.</p>
    </div>

    <div class="controls">
      <input id="q" class="search" type="search" placeholder="Tìm nhanh (VD: TikTok, Shopee, giá cao, livestream, 1 sao)..." />
    </div>
    <div id="tabs" class="tabs"></div>
    <div id="list"></div>

    <div class="footer">
      Cần hỗ trợ cập nhật hoặc nâng cấp công cụ bán hàng CashKit Pro? Liên hệ trực tiếp chủ sở hữu tại
      <a href="${SUPPORT_FB}" target="_blank" rel="noreferrer">Facebook Hỗ Trợ Trần Thành Công</a>.
    </div>
  </div>
  <script>
    const DATA = ${itemsJson};
    const cats = ['Tất cả', ...Array.from(new Set(DATA.map(i => i.cat)))];
    let activeCat = 'Tất cả';
    const qEl = document.getElementById('q');
    const tabsEl = document.getElementById('tabs');
    const listEl = document.getElementById('list');

    function renderTabs() {
      tabsEl.innerHTML = cats.map(c =>
        '<button class="tab ' + (c === activeCat ? 'active' : '') + '" data-cat="' + c + '">' + c + '</button>'
      ).join('');
      tabsEl.querySelectorAll('button').forEach(btn => {
        btn.onclick = () => { activeCat = btn.dataset.cat; renderTabs(); renderList(); };
      });
    }

    function renderList() {
      const kw = (qEl.value || '').trim().toLowerCase();
      const filtered = DATA.filter(it => {
        const okCat = activeCat === 'Tất cả' || it.cat === activeCat;
        const okKw = !kw || (it.title + ' ' + it.body + ' ' + it.cat).toLowerCase().includes(kw);
        return okCat && okKw;
      });
      listEl.innerHTML = filtered.map((it, idx) =>
        '<div class="card">' +
          '<div class="card-head">' +
            '<div><div class="cat">' + it.cat + '</div><h3 class="title">' + it.title + '</h3></div>' +
            '<button class="copy-btn" data-idx="' + idx + '">Copy mẫu</button>' +
          '</div>' +
          '<pre></pre>' +
        '</div>'
      ).join('');
      const cards = listEl.querySelectorAll('.card');
      filtered.forEach((it, idx) => {
        cards[idx].querySelector('pre').textContent = it.body;
        const btn = cards[idx].querySelector('.copy-btn');
        btn.onclick = () => {
          navigator.clipboard.writeText(it.body);
          btn.textContent = '✓ Đã chép!';
          setTimeout(() => btn.textContent = 'Copy mẫu', 1500);
        };
      });
    }

    qEl.oninput = renderList;
    renderTabs();
    renderList();
  </script>
</body>
</html>`;
}

function buildProfitCalculatorToolkit(): string {
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Bảng Tính Giá Vốn, Phí Sàn Shopee/TikTok & Điểm Hòa Vốn Ads — CashKit Studio</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #090d16; color: #e2e8f0; }
    .wrap { max-width: 960px; margin: 0 auto; padding: 28px 18px 70px; }
    .hero { background: linear-gradient(135deg, #065f46, #0f172a); border: 1px solid rgba(16,185,129,.35); border-radius: 24px; padding: 24px; margin-bottom: 20px; }
    h1 { margin: 6px 0 6px; font-size: 25px; color: #fff; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 18px; }
    .panel { background: #0f172a; border: 1px solid #1e293b; border-radius: 20px; padding: 20px; }
    label { display: block; font-size: 12px; font-weight: 700; color: #94a3b8; margin: 10px 0 4px; }
    input { width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid #334155; background: #020617; color: #fff; font-size: 14px; font-weight: 600; }
    .kpi { background: #020617; border: 1px solid #1e293b; border-radius: 14px; padding: 14px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center; }
    .kpi strong { font-size: 18px; }
    .green { color: #34d399; }
    .red { color: #fb7185; }
    .amber { color: #fbbf24; }
    .btn { width: 100%; margin-top: 12px; padding: 12px; border: 0; border-radius: 12px; background: #10b981; color: #022c22; font-weight: 800; font-size: 14px; cursor: pointer; }
    .btn:hover { filter: brightness(1.1); }
    table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; }
    th, td { border-bottom: 1px solid #1e293b; padding: 10px 8px; text-align: right; }
    th:first-child, td:first-child { text-align: left; }
    .footer { margin-top: 30px; text-align: center; font-size: 12px; color: #94a3b8; }
    .footer a { color: #34d399; font-weight: 700; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <div style="font-size:11px;font-weight:800;color:#6ee7b7;text-transform:uppercase;">Công Cụ Tài Chính Chủ Shop · Chạy Offline & Xuất Excel CSV</div>
      <h1>Bảng Tính Giá Vốn, Phí Sàn Shopee / TikTok Shop & Điểm Hòa Vốn Ads</h1>
      <p style="margin:0;font-size:13px;color:#cbd5e1;">Không còn cảnh bán ngàn đơn vẫn lỗ! Nhập thông số sản phẩm bên trái để xem ngay lợi nhuận ròng, ngưỡng chạy quảng cáo tối đa và tải file Excel (.csv).</p>
    </div>

    <div class="grid">
      <div class="panel">
        <h3 style="margin:0 0 8px;color:#fff;">1. Nhập Thông Số Sản Phẩm</h3>
        <label>Tên sản phẩm</label>
        <input id="name" value="Đèn Livestream Studio 150W" />
        <label>Giá bán niêm yết cho khách (VNĐ)</label>
        <input id="sell" type="number" value="299000" />
        <label>Giá vốn nhập hàng (VNĐ)</label>
        <input id="cost" type="number" value="115000" />
        <label>Chi phí đóng gói, hộp, băng keo (VNĐ/đơn)</label>
        <input id="pack" type="number" value="7000" />
        <label>Tổng phí sàn (Phí cố định + Thanh toán + Freeship/Voucher Xtra %)</label>
        <input id="feePct" type="number" step="0.5" value="13.5" />
        <label>Thuế khoán / VAT dự phòng (%)</label>
        <input id="taxPct" type="number" step="0.5" value="1.5" />
        <label>Chi phí quảng cáo / Affiliate dự kiến (% doanh thu)</label>
        <input id="adsPct" type="number" step="0.5" value="15" />
        <label>Tỷ lệ hoàn hàng / bom hàng (%)</label>
        <input id="returnPct" type="number" step="0.5" value="5" />
      </div>

      <div class="panel">
        <h3 style="margin:0 0 12px;color:#fff;">2. Phân Tích Lợi Nhuận Ròng</h3>
        <div class="kpi"><span>Tổng phí sàn & thuế / đơn</span><strong id="outFee" class="amber">0đ</strong></div>
        <div class="kpi"><span>Chi phí Ads + Dự phòng hoàn đơn</span><strong id="outAds" class="amber">0đ</strong></div>
        <div class="kpi"><span>LỢI NHUẬN RÒNG / ĐƠN</span><strong id="outProfit" class="green">0đ</strong></div>
        <div class="kpi"><span>Biên lợi nhuận ròng (%)</span><strong id="outMargin" class="green">0%</strong></div>
        <div class="kpi"><span>ROAS Hòa Vốn Tối Thiểu (Chạy Ads)</span><strong id="outRoas" class="amber">0x</strong></div>
        <div class="kpi"><span>Giá bán tối thiểu để lãi 25%</span><strong id="outSuggest" class="green">0đ</strong></div>
        <button class="btn" id="exportCsv">📥 Xuất Bảng Báo Cáo Excel (.CSV)</button>
      </div>
    </div>

    <div class="panel" style="margin-top:18px;">
      <h3 style="margin:0;color:#fff;">3. Dự Báo Dòng Tiền Lợi Nhuận Theo Sản Lượng Tháng</h3>
      <table>
        <thead><tr><th>Mốc Sản Lượng</th><th>Doanh Thu Tháng</th><th>Tổng Chi Phí & Phí Sàn</th><th>Lợi Nhuận Ròng Bỏ Túi</th></tr></thead>
        <tbody id="forecast"></tbody>
      </table>
    </div>

    <div class="footer">
      Bản quyền bộ công cụ CashKit Studio — Hỗ trợ trực tiếp tại <a href="${SUPPORT_FB}" target="_blank">Facebook Trần Thành Công</a>
    </div>
  </div>
  <script>
    const ids = ['name','sell','cost','pack','feePct','taxPct','adsPct','returnPct'];
    const el = id => document.getElementById(id);
    const vnd = n => Math.round(n).toLocaleString('vi-VN') + 'đ';
    let lastCalc = {};

    function calc() {
      const sell = +el('sell').value || 0;
      const cost = +el('cost').value || 0;
      const pack = +el('pack').value || 0;
      const feePct = +el('feePct').value || 0;
      const taxPct = +el('taxPct').value || 0;
      const adsPct = +el('adsPct').value || 0;
      const returnPct = +el('returnPct').value || 0;

      const feeAndTax = sell * ((feePct + taxPct) / 100);
      const adsCost = sell * (adsPct / 100);
      const returnLoss = (pack + 15000) * (returnPct / 100);
      const totalCost = cost + pack + feeAndTax + adsCost + returnLoss;
      const netProfit = sell - totalCost;
      const margin = sell > 0 ? (netProfit / sell) * 100 : 0;

      const profitBeforeAds = sell - (cost + pack + feeAndTax + returnLoss);
      const breakEvenRoas = profitBeforeAds > 0 ? sell / profitBeforeAds : 99;
      const denom = 1 - (feePct + taxPct + adsPct + 25) / 100;
      const suggestPrice = denom > 0 ? (cost + pack + returnLoss) / denom : 0;

      el('outFee').textContent = vnd(feeAndTax);
      el('outAds').textContent = vnd(adsCost + returnLoss);
      el('outProfit').textContent = vnd(netProfit);
      el('outProfit').className = netProfit >= 0 ? 'green' : 'red';
      el('outMargin').textContent = margin.toFixed(1) + '%';
      el('outMargin').className = margin >= 15 ? 'green' : (margin >= 0 ? 'amber' : 'red');
      el('outRoas').textContent = breakEvenRoas >= 99 ? 'Không khả thi' : breakEvenRoas.toFixed(2) + 'x';
      el('outSuggest').textContent = suggestPrice > 0 ? vnd(suggestPrice) : 'Giảm chi phí';

      const vols = [100, 300, 500, 1000, 3000];
      el('forecast').innerHTML = vols.map(v =>
        '<tr><td>' + v.toLocaleString('vi-VN') + ' đơn/tháng</td><td>' + vnd(sell*v) + '</td><td>' + vnd(totalCost*v) + '</td><td class="' + (netProfit>=0?'green':'red') + '"><strong>' + vnd(netProfit*v) + '</strong></td></tr>'
      ).join('');

      lastCalc = { name: el('name').value, sell, cost, pack, feeAndTax, adsCost, returnLoss, netProfit, margin, breakEvenRoas };
    }

    el('exportCsv').onclick = () => {
      const c = lastCalc;
      const rows = [
        ['San Pham','Gia Ban','Gia Von','Dong Goi','Phi San & Thue','Ads','Hoan Don','Loi Nhuan Rong/Don','Bien Loi Nhuan %','ROAS Hoa Von'],
        [c.name, c.sell, c.cost, c.pack, Math.round(c.feeAndTax), Math.round(c.adsCost), Math.round(c.returnLoss), Math.round(c.netProfit), c.margin.toFixed(1)+'%', c.breakEvenRoas.toFixed(2)]
      ];
      const csv = '\\ufeff' + rows.map(r => r.map(x => '"' + String(x).replace(/"/g,'""') + '"').join(',')).join('\\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      a.download = 'bang-tinh-loi-nhuan-shopee-cashkit.csv';
      a.click();
    };

    ids.forEach(id => el(id).oninput = calc);
    calc();
  </script>
</body>
</html>`;
}

function buildChecklist30Days(): string {
  const tasks = [
    'Ngày 1-2: Chọn 1 ngách hẹp có nhu cầu trả tiền ngay (Chủ shop Shopee, Freelancer, Sinh viên IT, Dân văn phòng).',
    'Ngày 3-4: Tạo tài liệu mồi miễn phí (Checklist / 10 Mẫu Prompt) để tặng cộng đồng và thu danh sách Zalo/Email.',
    'Ngày 5-7: Đóng gói Sản phẩm số trả phí đầu tiên giá 99.000đ - 149.000đ (File bảng tính, Bộ Prompt, Template Canva/Notion).',
    'Ngày 8-9: Thiết lập Bio-Store trên CashKit Studio, nhập số tài khoản ngân hàng VietQR & tải sản phẩm lên.',
    'Ngày 10-12: Dùng CashKit Photo Studio đóng khung ảnh sản phẩm đẹp mắt + tạo 3 link Affiliate Shopee liên quan gắn kèm.',
    'Ngày 13-15: Quay 3 video màn hình 30 giây chứng minh kết quả thật của tài liệu/công cụ, đăng lên TikTok, Reels & Facebook.',
    'Ngày 16-20: Chia sẻ giá trị thực vào 10 hội nhóm đúng tệp khách hàng, gắn link Bio-Store dưới bình luận đầu tiên.',
    'Ngày 21-24: Bật mã giảm giá LAUNCH50 giới hạn 48 giờ để tạo cú hích ra 10 đơn hàng đầu tiên.',
    'Ngày 25-27: Chăm sóc lại danh sách khách hàng tiềm năng đã để lại Zalo/Email bằng mẫu tin nhắn ưu đãi.',
    'Ngày 28-30: Tối ưu sản phẩm bán chạy nhất, tạo Combo Upsell và mời 10 bạn CTV Affiliate 35% cùng mở rộng doanh thu!',
  ];
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Checklist 30 Ngày Xây Hệ Thống Bán Sản Phẩm Số — CashKit Studio</title>
  <style>
    body { margin: 0; font-family: Inter, system-ui, sans-serif; background: #090d16; color: #e2e8f0; }
    .wrap { max-width: 760px; margin: 0 auto; padding: 32px 18px 60px; }
    .hero { background: linear-gradient(135deg, #064e3b, #0f172a); border: 1px solid rgba(16,185,129,.35); border-radius: 24px; padding: 26px; margin-bottom: 20px; }
    h1 { margin: 8px 0; font-size: 26px; color: #fff; }
    .item { display: flex; gap: 12px; align-items: flex-start; background: #0f172a; border: 1px solid #1e293b; border-radius: 16px; padding: 14px 16px; margin-bottom: 10px; cursor: pointer; }
    .item input { margin-top: 4px; width: 18px; height: 18px; accent-color: #10b981; }
    .item.done { opacity: .65; text-decoration: line-through; border-color: #065f46; }
    .cta { margin-top: 24px; background: linear-gradient(135deg, #78350f, #0f172a); border: 1px solid rgba(251,191,36,.4); border-radius: 20px; padding: 22px; text-align: center; }
    .cta a { display: inline-block; margin-top: 10px; background: #fbbf24; color: #090d16; font-weight: 800; padding: 11px 22px; border-radius: 12px; text-decoration: none; font-size: 14px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <div style="font-size:11px;font-weight:800;color:#6ee7b7;text-transform:uppercase;">Quà Tặng Miễn Phí Từ CashKit Studio</div>
      <h1>Checklist 30 Ngày Xây Hệ Thống Kiếm Tiền Sản Phẩm Số (Từ 0đ)</h1>
      <p style="margin:0;color:#cbd5e1;font-size:14px;">Tích vào từng mốc bạn đã hoàn thành (trình duyệt tự lưu tiến độ của bạn).</p>
    </div>
    <div id="tasks"></div>
    <div class="cta">
      <h3 style="margin:0;color:#fde68a;">Muốn rút ngắn 30 ngày xuống còn 1 buổi chiều?</h3>
      <p style="margin:8px 0 0;font-size:13px;color:#e2e8f0;">Sở hữu ngay Bộ 500+ Prompt AI Bán Hàng & Bảng Tính Lợi Nhuận Shopee hoặc nhắn tin để được hỗ trợ setup Bio-Store trọn gói!</p>
      <a href="${SUPPORT_FB}" target="_blank" rel="noreferrer">Nhắn Facebook Hỗ Trợ Trực Tiếp →</a>
    </div>
  </div>
  <script>
    const TASKS = ${JSON.stringify(tasks)};
    const KEY = 'cashkit_checklist_30d_v1';
    let state = {};
    try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
    const root = document.getElementById('tasks');
    function render() {
      root.innerHTML = TASKS.map((t, i) =>
        '<label class="item ' + (state[i] ? 'done' : '') + '"><input type="checkbox" ' + (state[i] ? 'checked' : '') + ' data-i="' + i + '" /><span>' + t + '</span></label>'
      ).join('');
      root.querySelectorAll('input').forEach(cb => {
        cb.onchange = () => {
          state[cb.dataset.i] = cb.checked;
          try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
          render();
        };
      });
    }
    render();
  </script>
</body>
</html>`;
}

export function getDigitalProductFile(rawDeliveryUrl: string): DigitalProductFile | null {
  const key = rawDeliveryUrl.replace(/^internal:\/\//i, '').trim().toLowerCase();
  if (key === 'prompts-masterbook') {
    return {
      filename: 'CashKit-500-Prompt-AI-Kich-Ban-TikTok-Shopee.html',
      contentType: 'text/html; charset=utf-8',
      content: buildPromptsMasterbook(),
    };
  }
  if (key === 'shopee-profit-toolkit') {
    return {
      filename: 'CashKit-Bang-Tinh-Gia-Von-Loi-Nhuan-Shopee-TikTok.html',
      contentType: 'text/html; charset=utf-8',
      content: buildProfitCalculatorToolkit(),
    };
  }
  if (key === 'checklist-30-ngay-mmo') {
    return {
      filename: 'CashKit-Checklist-30-Ngay-MMO.html',
      contentType: 'text/html; charset=utf-8',
      content: buildChecklist30Days(),
    };
  }
  return null;
}
