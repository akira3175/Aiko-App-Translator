# Novel Translator Studio - bản portable Windows

**Aiko App Translator · Tác giả: Akira Satoh (@akira3175) · Copyright © 2026**

Thông tin tác giả: GitHub https://github.com/akira3175 · Hako https://docln.sbs/thanh-vien/21133

Ứng dụng chính thức luôn miễn phí và chỉ được phát hành tại
https://github.com/akira3175/Aiko-App-Translator. Không trả tiền cho bên thứ ba để tải bản chính thức. Việc sử dụng và phân phối thương mại cần có sự cho phép bằng văn bản của tác giả. Xem `LICENSE`.

## Khởi động & Cập nhật

1. Mở `Aiko-Launcher.exe` được phát hành riêng.
2. Lần đầu, chọn **Tải và cài Aiko** để launcher tải và giải nén bản portable (không cần cài Python hay Chrome). Những lần sau, launcher tự kiểm tra cập nhật và mở app.
3. App mở tại `http://127.0.0.1:8765`.

Bảng điều khiển launcher cho phép mở app, khởi động lại, kiểm tra cập nhật, tạo shortcut Desktop/Start Menu hoặc tắt server. Đóng bảng điều khiển chỉ ẩn cửa sổ; server vẫn tiếp tục chạy. Gói ZIP app không kèm launcher; nếu cài thủ công, giải nén toàn bộ ZIP vào thư mục có quyền ghi và chạy `start_app.bat`.

Không cần cài Python, package, Chrome hoặc ChromeDriver riêng. Mọi phụ thuộc đã nằm trong thư mục `runtime`.

## Cấu hình AI mặc định & 7 Nguồn AI

Mặc định ban đầu, cả **7 công đoạn** (*Dịch, Hiệu đính, Xuất xưng hô, Review, Tạo Context, Hồ sơ nhân vật, Tách TXT bằng AI*) đều cấu hình sẵn **Gemini Web** tại `https://gemini.google.com/app`, model **`4 Hydrogen`**, mức thinking **`medium`** (Trung bình). Nếu tài khoản Google của bạn chưa có `4 Hydrogen`, app tự dự phòng chọn model Thinking (`4 Argon` / `Thinking` / `Tư duy`).

> Nếu máy đã lưu cấu hình từ phiên bản trước, bấm **Khôi phục mặc định** trong **Cài đặt** để áp dụng ngay bộ mặc định mới (không làm mất truyện hay API key).

### 1. Nhóm trình duyệt Web (Gemini Web, Google AI Studio Web, ChatGPT Web)

Vào **Cài đặt → Chung → Chrome của ứng dụng → Mở Chrome** (hoặc chờ trình duyệt mở ở lần chạy đầu) để đăng nhập tài khoản Google / ChatGPT. Hồ sơ trình duyệt được lưu riêng tại:

```text
%LOCALAPPDATA%\NovelTranslatorStudio\profiles
```

Không chia sẻ thư mục profile này cho người khác.
- **Gemini Web**: Tự đính kèm `prompt.md` nếu prompt vượt ngưỡng ký tự (mặc định 15.000), hỗ trợ chế độ **Cuộc trò chuyện** / **Nhiệm vụ** và xoay vòng danh sách link.
- **Google AI Studio Web**: Có thể dán link prompt đã lưu để dùng sẵn System instructions hoặc để trống để mở chat mới; tự chọn model và mức thinking trong Run settings.
- **ChatGPT Web**: Hỗ trợ chuyển chế độ **Chat** / **Work**, chọn model và mức thinking mặc định.

### 2. Nhóm tài khoản / CLI (ChatGPT Plan, Antigravity CLI)

- **ChatGPT Plan**: Kết nối tài khoản ChatGPT trong **Cài đặt → Nguồn AI → ChatGPT Plan** để dùng trực tiếp qua Responses API không cần mở trình duyệt khi dịch.
- **Antigravity CLI (`agy`)**: Dùng gói thuê bao và hạn mức từ lệnh `agy` đã đăng nhập trên máy (`Cài đặt → Nguồn AI → Antigravity CLI`).

### 3. Nhóm API Key (Gemini API, OpenAI API)

- **Gemini API**: Mở **Cài đặt → Nguồn AI → Gemini API** để thêm/quản lý key (lưu trong `data/apikeys.txt`, mỗi key một dòng), hoặc bấm **Thử key**. Hỗ trợ tự xoay key khi gặp giới hạn, streaming bản dịch trực tiếp vào editor (Interactions) và review đa luồng.
- **OpenAI API**: Nhập API key, endpoint Responses API, model và reasoning effort cho từng công đoạn trong **Cài đặt → Nguồn AI → OpenAI API**.

Khi cập nhật từ bản cũ, ứng dụng tự chuyển `apikeys.txt` và `r19_words.txt` ở thư mục gốc vào `data/`.

## Nhập truyện, Dịch & Biên tập

- **Thư viện & Nhập truyện**: Mỗi truyện nằm riêng trong `truyen/<tên-truyện>`. Hỗ trợ nhập **EPUB** hoặc **TXT** (mặc định tách segment 5.000 ký tự với Hàn/Trung/Nhật; 5.000 từ với Anh/Việt). Với file TXT khó nhận diện tiêu đề, chọn **Tách bằng AI (Beta)** để AI xác định dòng tiêu đề trong khi vẫn giữ nguyên 100% nội dung gốc. Trong **Thư viện**, mặc định hiển thị mục **Đang hiện**; ẩn truyện chỉ bỏ khỏi danh sách chọn, không xóa file.
- **Quy trình AI & Dịch thủ công**: Chạy **Dịch truyện** để thực hiện nối tiếp Dịch → Hiệu đính → Sửa ký tự ngoại ngữ → Xuất xưng hô → Review nền; hoặc dùng **Dịch thủ công** để sao chép prompt đầy đủ gửi AI ngoài rồi dán kết quả có `###TITLE###` / `###CONTENT###` để lưu và hậu xử lý.
- **Không gian dịch**: Hỗ trợ đọc song song, chế độ Tập trung, tự động lưu (Autosave), tìm/thay trong chương (`Ctrl+F`, `Ctrl+H`), **Tìm trong truyện (`Ctrl+Shift+F`)**, Markdown (`**in đậm**`, `*in nghiêng*`), **Kho ảnh**, đổi kiểu dấu câu, nút **Dịch lại** (tự sao lưu và khôi phục bản cũ nếu lỗi) và **Hiệu đính** với khung diff trực tiếp (dòng đỏ giữ/bỏ, dòng xanh đề xuất có thể sửa ngay).
- **Bộ nhớ truyện & R19**:
  - **Thuật ngữ**: Glossary `Raw = Dịch`, ghi chú phong cách, chỉnh an toàn prompt dịch và prompt hiệu đính (`context.json`, tự sao lưu `.bak`).
  - **Hồ sơ nhân vật**: Lưu có cấu trúc trong `characters.json` theo từng mốc chương (`vX_cY_sZ.md`), hỗ trợ **🔒 Đã khóa** chống AI ghi đè, **Xem dữ liệu gửi AI** và khôi phục `.bak`.
  - **Xưng hô**: Lưu theo từng chiều người nói → người nghe trong `pronouns.json`, mặc định đưa 10 cặp liên quan gần nhất cùng các cặp đã khóa vào prompt.
  - **Từ điển R19**: Danh sách toàn cục trong `data/r19_words.txt`, thay cụm nhạy cảm bằng mã giữ chỗ trước khi gửi AI và dịch tự động các dòng chưa có dấu `=`.
- **Review & Nhật ký AI**: Xem điểm và lỗi chi tiết ngay cạnh editor, sắp xếp **Kho chương** theo **AI review: điểm thấp trước**, hoặc mở **Nhật ký AI** để kiểm tra prompt/response và xuất JSON.

## Xuất file, Chia sẻ & Xuất bản Hako

- **Xuất truyện**: Xuất bản dịch, bản gốc hoặc song ngữ sang **EPUB**, **DOCX** hoặc **Markdown** trong **Kho chương**.
- **Chia sẻ bản đọc riêng (R2 Private)**: Tạo bản đọc có tên người nhận/watermark, hạn ngày xem và thu hồi chương bất kỳ lúc nào qua Cloudflare R2 + Share Worker.
- **Đăng & Edit chương Hako**: Gán Book ID cho từng volume (dán số hoặc nguyên link tạo chương Hako) trong **Cài đặt → Xuất bản & Chia sẻ → Xuất bản**; dùng **Edit Hako** để đối chiếu và cập nhật hàng loạt chương đã đăng.
- **Tự động thiết lập Cloudflare**: Trong cài đặt Xuất bản và Chia sẻ, chỉ cần nhập Cloudflare Account ID + API Token (dùng một lần, không lưu token gốc) để tự tạo bucket R2 và Share Worker.
- **Chú thích `(note: ...)` cho Hako**: Viết `(note: nội dung)` ngay trong bản dịch (không lồng ngoặc tròn bên trong). Khi đăng hoặc edit qua app, app tự tạo ghi chú trên Hako và thay bằng mã ghi chú đúng vị trí.

### Ảnh EPUB & Ảnh SFACG khi đăng Hako

Khi đăng Hako, app tự tải và upload ảnh nhúng từ EPUB lẫn thẻ `[img=536,887]https://…[/img]` / `[img]https://…[/img]` (kể cả URL bị escape thành `https\://…`) vào thư mục `image` của truyện rồi đẩy lên Cloudflare R2, giữ nguyên vị trí trong nội dung. Nếu tải ảnh hoặc upload R2 thất bại, chương đó dừng đăng để tránh thiếu ảnh.

### Tự chuyển link Gemini Web / Google AI Studio Web

Trong tab cài đặt của từng dịch vụ, bật **Tự chuyển link**, nhập mỗi link trên một dòng và đặt ngưỡng phút hoặc số chương. Nhập `0` để bỏ qua một ngưỡng; cần ít nhất một ngưỡng lớn hơn `0`. Nếu đặt cả hai, ngưỡng nào đạt trước sẽ kích hoạt chuyển. Danh sách chỉ nhận link HTTPS của đúng dịch vụ, có thể là link tài khoản, cuộc trò chuyện, Gem hoặc prompt đã lưu.

Quy trình dịch bắt đầu từ link đầu, giữ link trong các bước xử lý chương và chỉ chuyển trước chương tiếp theo sau khi lưu thành công. Không tính chương bị lỗi lưu hoặc bị bỏ qua. Bật **Quay vòng danh sách** để trở về link đầu; tắt để giữ link cuối. Mỗi dịch vụ có bộ đếm riêng và bộ đếm bắt đầu lại mỗi lần chạy tác vụ. Các tác vụ riêng ngoài quy trình dịch dùng link đầu, không tự chuyển theo số chương hay thời gian.

Lưu cài đặt trước khi bắt đầu tác vụ mới. Hãy đăng nhập sẵn các tài khoản trong trình duyệt mà app sử dụng. App mở nguyên link đã nhập và tiếp tục gửi prompt/ngữ cảnh theo luồng hiện có; không tự tạo cuộc trò chuyện mới nếu link trỏ đến một cuộc trò chuyện đã lưu.

**Chuyển link khi gặp lỗi** là tùy chọn riêng trong mỗi tab Gemini Web / Google AI Studio Web, mặc định tắt. Có thể bật chỉ tùy chọn này và nhập danh sách link, không cần đặt ngưỡng phút/chương. Khi nhận diện thông báo hết usage/quota, app chuyển ngay; upload hoặc kết nối bị lỗi sẽ thử lại trên link hiện tại trước khi chuyển. App gửi lại nguyên prompt và tài liệu của bước đang chạy, không chạy lại những bước trước đó. Link thành công được giữ cho bước tiếp theo.

Trong mỗi đợt lỗi, mỗi URL chỉ được thử một lượt (với số lần thử lại nội bộ), kể cả khi bật quay vòng định kỳ. Hết danh sách thì dừng tác vụ và báo lỗi. Lỗi định dạng nội dung và lỗi lưu file không kích hoạt đổi link. Nhận diện quota dựa trên thông báo giao diện có thể đọc được; nếu dịch vụ đổi cách hiển thị, app có thể chỉ chuyển sau khi hết thời gian chờ. Kết quả bước trước được giữ trong lần chạy hiện tại; đây không phải chức năng lưu checkpoint để tiếp tục sau khi đóng app.

## Dùng trên điện thoại cùng Wi-Fi

1. Trên máy tính, mở **Cài đặt → Chung**.
2. Chọn **Bật trong mạng LAN** tại mục truy cập điện thoại.
3. Nhập PIN 6–12 số, hoặc để trống để app tự sinh PIN, rồi **Lưu cấu hình**.
4. Mở bảng điều khiển launcher và chọn **Khởi động lại** (hoặc chạy lại `start_app.bat`).
5. Nếu Windows Firewall hỏi, chỉ cho phép trên **Private networks**.
6. Trên điện thoại cùng Wi-Fi, mở địa chỉ LAN hiển thị trong Cài đặt và nhập PIN.

Chế độ LAN mặc định tắt. Không chuyển tiếp cổng 8765 trên router và không public app trực tiếp ra Internet.

## Giao diện & Tùy biến

Trong **Cài đặt → Chung**, có thể chọn **23 bảng màu** (bao gồm *Aiko Midnight*, *Sakuga Paper*…), điều chỉnh phông/cỡ chữ trình soạn thảo, và bật/tắt **Hiệu ứng Sakuga VFX**, **Minh họa Aiko**, **Nút bấm Pastel dễ thương** hay **Con trỏ bút lông**. Khung đọc/soạn truyện luôn giữ tĩnh để không gây xao nhãng khi dịch.

## Yêu cầu & Dữ liệu

- Windows 10/11 64-bit, có kết nối internet khi dùng AI hoặc Google Translate.
- Giải nén trước khi chạy, không chạy trực tiếp bên trong file ZIP.
- Sao lưu định kỳ bằng cách sao chép thư mục `truyen` và `data` (chứa `apikeys.txt`, `r19_words.txt`); gói phát hành mới không bao giờ chứa hoặc ghi đè dữ liệu truyện cá nhân.

## Aiko Reader trên điện thoại

Reader dùng một Worker, một bucket R2 riêng và một cơ sở dữ liệu D1 trong tài khoản Cloudflare của bạn. Chỉ bật cho truyện bạn muốn đưa lên Cloudflare. Khác với chia sẻ bản đọc, người ghép nối được quyền sửa toàn bộ bản dịch của truyện đó.

1. Chạy Aiko trên PC, vào **Cài đặt → Xuất bản & Chia sẻ → Aiko Reader** bằng địa chỉ 127.0.0.1 của app.
2. Trên Cloudflare, kích hoạt R2 và tạo tên miền workers.dev trước. Chuẩn bị Account ID và API token giới hạn trong tài khoản đó với quyền sửa Workers Scripts, Workers R2 Storage và D1. Nhập vào màn hình thiết lập trên PC. Không gửi token cho người khác. Có thể phát sinh phí sử dụng Cloudflare.
3. Chọn **Thiết lập Reader**. App tạo tài nguyên riêng và lưu khóa quản lý trong thư mục AikoReader thuộc LocalAppData của máy này. Giữ riêng tư thư mục này. API token triển khai không được lưu trong cấu hình. Khi cập nhật Reader, dùng mục cập nhật trong cùng màn hình trên đúng máy và đường dẫn cài đặt.
4. Mở truyện, vào **Đồng bộ thiết bị** và bấm **Bật đồng bộ truyện này**. Đợi báo số chương đã gửi và kiểm tra các chương tạm bỏ qua trước khi tắt PC. App gửi bản dịch, bản gốc tương ứng và ảnh theo tùy chọn. Glossary, prompt, tài khoản AI và lịch sử không được tải lên.
5. Chọn **QR truyện này** cho cộng tác viên hoặc **QR thư viện** cho máy cá nhân, dùng camera điện thoại quét mã và xác nhận tên thiết bị. Mỗi mã có hiệu lực 5 phút, chỉ dùng một lần. Dùng lại đúng trình duyệt đã ghép nối. Nếu biểu tượng trên màn hình chính mở một vùng lưu trữ riêng, cần ghép nối lại trong vùng đó.
6. Mở chương khi có mạng để tải về. Chạm một đoạn để sửa hoặc chọn **Sửa cả chương**. Bấm **Lưu bản dịch** trước khi thoát. Chỉ các chương đã mở mới đọc được khi ngoại tuyến. Dữ liệu chờ được lưu trong trình duyệt. Mở lại Reader và kiểm tra trạng thái đồng bộ khi có mạng, trước khi xóa dữ liệu trình duyệt.
7. PC kiểm tra đồng bộ khi mở truyện và sau khi lưu bản dịch trong editor. Nếu PC vẫn mở hoặc vừa dịch hàng loạt, chọn **Đồng bộ ngay**. Chương đang hiệu đính sẽ được bỏ qua. Chỉnh sửa khác dòng có thể tự gộp. Nếu cùng sửa một đoạn, đối chiếu rồi chọn bản cần giữ. PC tạo mốc lịch sử trước khi thay đổi bản dịch.

**Tạm dừng tự động** chỉ ngừng đồng bộ tự động trên PC. Trong **Thiết bị cá nhân** hoặc **Thiết bị của truyện**, thu hồi từng quyền đã cấp để chặn các yêu cầu tiếp theo. Bản đã tải xuống vẫn còn trên điện thoại. Xóa dữ liệu trong mục lục trên điện thoại sau khi đã đồng bộ. Xóa hoặc đổi tên một chương trên PC không xóa bản cũ trên Cloudflare. Không dùng Reader thay cho bản sao lưu.

### Đọc truyện, ảnh và sao chép

- Nếu đã thiết lập Reader phiên bản cũ, vào **Cài đặt → Xuất bản & Chia sẻ → Aiko Reader → Cập nhật Worker**. Dùng lại đúng tài khoản đã thiết lập. Đóng các tab Reader cũ và mở lại để cập nhật giao diện.
- Trong **Đồng bộ thiết bị → Ảnh minh họa**, mặc định chỉ đồng bộ ảnh được nhắc đến trong bản gốc hoặc bản dịch của chương đã dịch. Có thể chọn toàn kho hoặc tắt. Bấm **Lưu tùy chọn ảnh → Đồng bộ ngay**. Ảnh có URL R2 công khai được dùng lại khi bật tùy chọn tương ứng. Ảnh cục bộ khác được gửi đến bucket riêng, tối đa 32 MB mỗi ảnh. Tắt đồng bộ không xóa các tệp đã tải lên hay bản đã lưu trên điện thoại.
- Trên điện thoại, chọn **Đồng bộ**. Nhấn **Aa** để đổi nền, phông, cỡ chữ và khoảng cách dòng. Khi đọc, chạm trang để ẩn thanh công cụ. Chạm ảnh để mở lớn. Ảnh được tải khi cuộn đến gần nên hãy mở những ảnh cần đọc trước khi ngoại tuyến.
- Bật **Biên tập** rồi chạm một đoạn hoặc chọn **Sửa cả chương**. Bấm **Chèn ảnh** để đặt mã ảnh ở vị trí con trỏ và lưu bản dịch. **Kho ảnh** có bộ lọc theo chương và nút chép mã.
- **Sao chép** hỗ trợ bản dịch có định dạng, Markdown và bản gốc. Trong bảng sửa có **Chép đoạn**. Trình duyệt hỗ trợ clipboard HTML sẽ nhận ảnh công khai dưới dạng ảnh, văn bản thuần dùng BBCode. Ảnh riêng giữ mã Markdown. URL HTTPS ngoài truyện được tải trực tiếp từ nguồn khi hiển thị.

### Thư viện cá nhân và biên tập trên điện thoại

- **QR thư viện** cấp quyền đọc và sửa mọi truyện đã bật đồng bộ trên PC này, bao gồm cả truyện được bật sau này. Chỉ quét bằng thiết bị cá nhân. **QR truyện này** chỉ cấp quyền cho truyện đang chọn. Nếu một máy đã nhận cả hai loại quyền, hãy thu hồi cả hai để ngừng hoàn toàn truy cập. Tạm dừng đồng bộ tự động không thu hồi quyền.
- Quét QR cá nhân một lần. Mở **Thư viện** hoặc bấm **Đồng bộ** tại đó để lấy danh sách mới. Mỗi thẻ có số chương, trạng thái bản nháp hoặc thay đổi chờ gửi, và nút đọc tiếp nếu đã mở. Ảnh bìa dùng ảnh có tên chứa cover, bia hoặc bìa, nếu thiếu dùng ảnh đầu tiên đã đồng bộ. Không có ảnh thì hiện chữ cái đầu.
- Chạm hai lần vào đoạn để sửa nhanh, nhấn giữ để chép hoặc xem bản gốc cả chương. Trong **Biên tập**, chạm một đoạn hay chọn **Sửa cả chương**. Bôi đen rồi bấm B, I hoặc S để thêm hoặc bỏ định dạng Markdown. Dòng đang sửa có bản xem trước trực tiếp. Dùng ↶, ↷ để hoàn tác và làm lại. **Tìm & thay** phân biệt hoa thường và chỉ tác động lên nội dung đang mở trong editor.
- Mỗi chương có một nháp lưu tự động trên trình duyệt. Chỉ khi bấm **Lưu** thì thay đổi mới được đưa vào hàng chờ đồng bộ. **Hủy** và xác nhận sẽ xóa nháp. Mở lại chương để tiếp tục nháp. Nếu bản trên PC đã đổi, sao chép phần cần giữ từ nháp cũ trước khi bỏ nháp và sửa bản mới.
