# Novel Translator Web Client

Bản Web Client chạy hoàn toàn trong trình duyệt. Dữ liệu dự án được lưu bằng IndexedDB và chỉ rời thiết bị khi người dùng gửi nội dung đến Gemini, DeepSeek hoặc OpenRouter hoặc tự xuất bản sao.

## Chức năng chính

- Nhập truyện từ EPUB theo thứ tự spine hoặc từ TXT có tiêu đề chương phổ biến.
- Thêm chương vào truyện đang mở bằng EPUB/TXT, dùng chương trùng làm điểm neo để đề xuất phần mới và cho duyệt range trước khi nhập.
- Lưu ảnh EPUB dạng Blob trong IndexedDB và hiển thị ngay trong Preview của chương.
- Biên tập song song bản gốc và bản dịch bằng CodeMirror.
- Dịch theo pipeline: tiêu đề và nội dung, hiệu đính, sửa chữ ngoại ngữ còn sót, cập nhật xưng hô và review.
- Dùng ba chương dịch gần nhất làm ngữ cảnh và chỉ gửi glossary liên quan đến chương hiện tại hoặc chương kế tiếp.
- Kiểm tra marker đầu ra, retry tối đa ba lượt và tự luân phiên nhiều API key riêng cho từng nhà cung cấp.
- Trong **Thiết lập → AI & Model**, nhập mỗi khóa một dòng vào đúng ô Gemini, DeepSeek hoặc OpenRouter. Mặc định khóa chỉ được giữ trong phiên của tab. Chọn ghi nhớ để lưu các danh sách trong IndexedDB.
- Chọn nhà cung cấp, model, Thinking, nhiệt độ và giới hạn token mặc định. Có thể nhập tên model thủ công. Với DeepSeek, tắt Thinking để chỉnh nhiệt độ.
- Khi chọn OpenRouter, web tự tải danh mục công khai và chỉ liệt kê model văn bản miễn phí có đuôi `:free`. Chọn một model cố định để giữ văn phong hoặc chọn `openrouter/free` cho phép OpenRouter tự chọn. Dùng **Tải lại model** để cập nhật danh mục. Khi mất kết nối, lựa chọn đã lưu vẫn được giữ.
- Mở từng tác vụ và bỏ chọn **Dùng cấu hình mặc định** để đặt riêng cho dịch, hiệu đính, glossary, hồ sơ nhân vật, xưng hô hoặc AI Review. System prompt luôn riêng theo tác vụ. Bấm **Lưu thiết lập** để giữ cấu hình.
- Trong **Thiết lập → Nâng cao → Gemini API**, bật **Streaming thử nghiệm** để xem từng phần khi dịch và hiệu đính qua Interactions API. Mặc định dùng `generateContent` và nhận kết quả trọn vẹn. DeepSeek và OpenRouter vẫn hỗ trợ streaming.
- Với cấu hình cũ, các tác vụ giữ model Gemini trước đây. Bật **Dùng cấu hình mặc định** cho những tác vụ muốn chuyển sang model chung.
- Hồ sơ nhân vật chạy incremental theo batch tùy chỉnh 1–100 chương (mặc định 10), kiểm tra marker, merge theo tên và bảo toàn trường cũ.
- Glossary chạy incremental theo batch tùy chỉnh 1–100 chương (mặc định 30), yêu cầu START/END, merge theo nguyên văn và vẫn cho phép tìm/thêm/sửa/xóa thủ công.
- Sao lưu và khôi phục bằng ZIP tương thích dự án app local (`raw`, `translated`, `image`, `characters.md`, `char_index.yaml`, `context.yaml`, `pronouns.yaml`, `review.yaml`).

## Chạy cục bộ

```powershell
npm install
npm run dev
```

## Build

```powershell
npm run build
```

Thư mục phát hành là `dist`.

## Netlify

Kết nối repository với Netlify. File `netlify.toml` ở gốc repo đã đặt base directory là `web-client`, build command là `npm run build`, và publish directory là `dist`.

## API key

Mặc định API key chỉ tồn tại trong `sessionStorage` cho đến khi đóng tab. Nếu người dùng bật ghi nhớ, key được lưu trong IndexedDB trên thiết bị. Không nhúng API key chung vào mã client.
