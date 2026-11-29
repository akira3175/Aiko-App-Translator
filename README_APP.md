# Novel Translator Studio

**Aiko App Translator · Tác giả Akira Satoh (@akira3175) · Copyright © 2026**

Thông tin tác giả: GitHub https://github.com/akira3175 · Hako https://docln.sbs/thanh-vien/21133

Bản chính thức được phát hành miễn phí tại https://github.com/akira3175/Aiko-App-Translator. Dự án sử dụng PolyForm Noncommercial License 1.0.0; xem `LICENSE`.

Web app cục bộ điều phối pipeline dịch, biên tập, bộ nhớ truyện và xuất bản tiểu thuyết.

Mỗi truyện nằm trong thư mục riêng: `truyen/<ten-truyen>/raw` và `truyen/<ten-truyen>/translated` (kèm `context.json`, `characters.json`, `pronouns.json`, `review.json`, `image/`). Cấu hình chung và khóa cá nhân nằm trong `data/` và thư mục dữ liệu người dùng.

## Mở app

Tải và chạy `Aiko-Launcher.exe`. Launcher duy nhất này cài hoặc cập nhật gói portable, xác minh SHA-256, mở ứng dụng tại `http://127.0.0.1:8765`, khởi động lại, tạo shortcut và tắt server. Python và dữ liệu runtime được đóng gói kèm bản portable.

Khi chạy trực tiếp từ mã nguồn (Python 3.10+), dùng `start_app.bat` hoặc:

```powershell
python -m pip install -r requirements-portable.txt
python app.py
```

## Kiến trúc chức năng

- **7 Nguồn AI & 7 Công đoạn độc lập**: Hỗ trợ `gemini-web`, `google-ai-studio-web`, `chatgpt-web`, `chatgpt-plan`, `antigravity-cli`, `gemini-api`, và `openai-api` cho từng công đoạn (`import`, `translate`, `polish`, `pronouns`, `context`, `characters`, `review`). Mặc định ban đầu của cả 7 công đoạn là **`gemini-web`** tại `https://gemini.google.com/app`, model **`4 Hydrogen`**, thinking **`medium`** (có fallback sang model Thinking hiện có).
- **Thư viện & Nhập/Xuất chương**: Tách EPUB và TXT (nhận diện tiêu đề hoặc **Tách bằng AI** chỉ đánh dấu ranh giới chương và cắt từ file gốc); lọc truyện **Đang hiện** / **Đã ẩn**; xuất bản thảo ra **EPUB, DOCX, Markdown** (bản dịch, gốc hoặc song ngữ).
- **Không gian dịch**: Editor CodeMirror 5 song song, chế độ Tập trung, tự động lưu, tìm/thay cục bộ và tìm toàn truyện (`Ctrl+Shift+F`), duyệt hiệu đính qua diff trực tiếp đỏ/xanh trong editor, **Kho ảnh**, dịch lại kèm backup tự khôi phục, và cú pháp chú thích `(note: ...)` khi đăng Hako.
- **Bộ nhớ & R19**: Glossary/Context kèm prompt editor an toàn (`context.json`), hồ sơ nhân vật theo mốc chương (`characters.json` + snapshot `characters.md`), quy tắc xưng hô theo chiều nói (`pronouns.json`), và bộ lọc từ toàn cục (`data/r19_words.txt`).
- **Review & Nhật ký AI**: Review từng chương hoặc hàng loạt, sắp xếp Kho chương theo điểm review, và ngăn **Nhật ký AI** lưu prompt/response thật từ các tác vụ.
- **Xuất bản & Chia sẻ**: Đăng chương kèm ảnh EPUB/SFACG (Cloudflare R2) lên Hako, Edit chương Hako hàng loạt, chia sẻ bản đọc riêng có watermark/hết hạn qua Share Worker, và cấu hình Cloudflare R2/Worker tự động.
- **Cài đặt & Giao diện**: Điều hướng 4 nhóm thu gọn (`Chung`, `Quy trình & Nhập truyện`, `Nguồn AI`, `Xuất bản & Chia sẻ`), xoay vòng link Web theo ngưỡng/lỗi quota, LAN + PIN cho điện thoại, 23 bảng màu (có *Aiko Midnight*, *Sakuga Paper*…) và hiệu ứng *Sakuga VFX*.
