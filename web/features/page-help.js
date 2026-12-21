export const pageHelp = {
  library: [
    ['Quản lý truyện', 'Tìm theo tên và lọc Đang hiện (mặc định), Tất cả hoặc Đã ẩn. Mở truyện để quay về Không gian dịch.'],
    ['Ẩn và hiện', 'Ẩn chỉ bỏ truyện khỏi danh sách chọn, không xóa dữ liệu trong thư mục truyen. Nếu mọi truyện khớp đang bị ẩn, app hiện nút mở nhanh danh sách Đã ẩn.'],
    ['Mở thư mục', 'Mở trực tiếp thư mục truyện trong Windows Explorer. Chức năng này dùng trên máy tính đang lưu truyện.'],
  ],
  workspace: [
    ['Đọc và biên tập', 'Chọn truyện và chương trước khi làm việc. Dùng chế độ song song để đối chiếu bản gốc với bản dịch; chuyển chế độ hoặc bật Tập trung khi muốn gọn màn hình.'],
    ['Chỉnh sửa bản gốc (raw)', 'Khung Bản gốc mặc định bị khóa chỉ đọc để tránh gõ nhầm khi bôi đen tra từ. Bấm Sửa gốc để mở khóa (kèm Tìm & Thay thế), sửa xong bấm Lưu gốc để tạo bản sao .bak và tự động chuẩn hoá cách dòng, xoá khoảng trống đầu dòng giống lúc nhập truyện; bấm Hủy để hoàn tác.'],
    ['Các công cụ', 'Dùng tìm kiếm chương và nút trước/tiếp để chuyển chương; Tìm trong truyện (Ctrl+Shift+F) tìm toàn dự án; Ctrl+F và Ctrl+H thao tác trong editor đang chọn; nút Kho ảnh quản lý ảnh chương.'],
    ['Lưu và chạy AI', 'Lưu bản dịch bằng nút Lưu bản dịch hoặc bật tự động lưu (sau 1,2 giây). Dịch lại (mặc định chọn sẵn Gemini Web, hỗ trợ cả 7 provider) tự sao lưu bản cũ trước khi chạy và khôi phục nếu gặp lỗi.'],
    ['Lịch sử bản dịch', 'Bấm biểu tượng đồng hồ cạnh Hiệu đính để so sánh với bản đang mở và lấy lại từng đoạn hoặc cả chương. App giữ 50 mốc trước khi ghi đè mỗi chương, gom các lần tự lưu trong một phút. Sau khi khôi phục, dùng Ctrl+Z để hoàn tác.'],
    ['Thay thế hàng loạt', 'Nhấn Ctrl+Shift+F, chọn phạm vi chương rồi bật Thay thế trong bản dịch. Xem trước, chọn từng chương hoặc kết quả và xác nhận. Để trống ô thay thế để xóa. Regex hỗ trợ $1, $2. Chỉ đợt gần nhất có thể hoàn tác cùng lúc, miễn là các chương chưa bị sửa tiếp.'],
    ['Review chương', 'Kiểm tra nhanh tự quét bản đã lưu khi mở chương hoặc lưu thay đổi. Bấm Đến vị trí để xem trong bản dịch. Bỏ qua dùng chung với Quét toàn truyện. Chuyển sang AI Review để xem điểm và chủ động chạy Review lại.'],
    ['Duyệt hiệu đính', 'Diff hiển thị ngay trong trình soạn thảo bản dịch: dòng đỏ là nội dung cũ chỉ đọc, dòng xanh là bản mới có thể sửa. Bạn vẫn chọn nhiều đoạn, tìm/thay thế và dùng Ctrl+Z như bình thường; dùng Trước/Sau và menu từng block để chọn giữ bản cũ hoặc nhận đề xuất AI.'],
    ['Lưu hoặc bỏ phiên duyệt', 'Bấm Lưu bản đang duyệt để áp dụng toàn bộ nội dung bản mới, hoặc dùng Bỏ toàn bộ hiệu đính để giữ bản hiện tại. Luồng duyệt thủ công giữ nguyên bộ nhớ xưng hô cho đến khi bạn lưu.'],
    ['Review và nhật ký', 'Mở Xem review để đọc lỗi và đề xuất, lưu nội dung đã sửa trước khi Review lại. Nhật ký AI ở thanh trên lưu prompt, phản hồi và file đính kèm của các lượt gọi AI.'],
    ['Chú thích (note: ...) dành riêng cho Hako', 'Trong bản dịch, viết (note: nội dung chú thích) ngay tại vị trí muốn đặt chú thích. Ví dụ: Anh khoác haori(note: Áo khoác truyền thống của Nhật Bản). Có thể thêm nhiều chú thích trong cùng chương.'],
    ['Xuất bản chú thích bằng app', 'Lưu bản dịch, rồi đăng chương qua tác vụ xuất bản Hako trong Quy trình AI hoặc cập nhật bằng Edit chương Hako. App tạo ghi chú trên Hako và thay từng đoạn (note: ...) bằng mã ghi chú tại đúng vị trí.'],
    ['Cách viết nội dung chú thích', 'Không để nội dung chú thích trống và không lồng dấu ngoặc tròn bên trong (vì app đóng chú thích ở dấu ) đầu tiên; hãy dùng gạch ngang hoặc ngoặc vuông).'],
  ],
  chapters: [
    ['Tìm, sắp xếp và mở chương', 'Nhập tên chương hoặc mã vX_cY_sZ để lọc danh sách, hoặc sắp xếp theo AI review: điểm thấp trước để xử lý các chương cần sửa.'],
    ['Thêm chương', 'Bấm + Thêm chương, chọn EPUB/TXT và phương pháp tách (Tự nhận diện hoặc Tách bằng AI Beta), sau đó kiểm tra khoảng chương nguồn, điểm neo và cách xử lý chương trùng trước khi xác nhận.'],
    ['Xuất truyện', 'Chọn EPUB, DOCX hoặc Markdown; chọn bản dịch, bản gốc hoặc song ngữ cùng phạm vi xuất. Kiểm tra phần tổng kết trước khi tải file.'],
    ['Chương trùng', 'Chọn Bỏ qua nếu muốn giữ bản hiện có. Chỉ chọn Ghi đè raw + tạo .bak khi đã kiểm tra kỹ ánh xạ nguồn và đích.'],
  ],
  terminology: [
    ['Thuật ngữ của truyện', 'Trang này quản lý glossary và ghi chú phong cách của truyện đang mở. Tìm theo nguyên văn hoặc bản dịch để định vị mục cần sửa.'],
    ['Thêm, sửa và lưu', 'Bấm + Thêm để tạo mục, hoặc sửa trực tiếp mục hiện có. Bấm Lưu thay đổi sau khi chỉnh; kiểm tra trạng thái lưu trước khi chuyển truyện.'],
    ['Nạp glossary', 'Dán mỗi thuật ngữ trên một dòng theo dạng Raw = Dịch. Mục trùng được cập nhật, vì vậy hãy kiểm tra bản dịch của các thuật ngữ đã có.'],
    ['Chỉnh context', 'Dùng các tab để sửa tiến độ context, ghi chú phong cách, prompt dịch, prompt hiệu đính hoặc glossary. Đọc chú thích từng trường; bấm Kiểm tra và lưu an toàn để xác nhận.'],
  ],
  characters: [
    ['Hồ sơ nhân vật có cấu trúc', 'Nguồn chỉnh sửa duy nhất là characters.json, giúp giữ đúng bố cục và lưu lịch sử thay đổi theo từng mã chương (vX_cY_sZ.md). File characters.md chỉ là bản xuất một chiều để xem hoặc sao chép.'],
    ['Thay đổi theo chương & khóa bảo vệ', 'Khi nhân vật đổi địa vị, phe, trạng thái, giọng điệu hoặc xưng hô, hãy bấm + Thêm mốc và chọn mã chương tiết lộ (ví dụ v7_c11_s1.md) thay vì xóa giá trị cũ. Các mục gắn 🔒 Đã khóa được bảo vệ để AI không tự ghi đè.'],
    ['Xem dữ liệu gửi AI', 'Dùng nút Xem dữ liệu gửi AI để chọn một chương bất kỳ và kiểm tra chính xác bản Markdown snapshot sẽ đính kèm cho AI (chỉ gồm trạng thái đã xác lập trước chương đó).'],
    ['Phân tích bằng AI & khôi phục', 'Nút Phân tích bằng AI sẽ trích xuất cập nhật mới theo từng chương và gộp an toàn. Mọi lần lưu đều tạo bản sao characters.json.bak và có nút Khôi phục .bak khi cần.'],
  ],
  pronouns: [
    ['Tìm cặp nhân vật', 'Tìm tên hoặc lọc tất cả, đã khóa, có thay đổi. Chọn một cặp để xem cách gọi hiện tại và lịch sử.'],
    ['Chiều nói', 'Kiểm tra người nói và người nghe trước khi sửa: cách A gọi B có thể khác cách B gọi A. Nhập cách tự xưng, gọi đối phương, quan hệ và giọng điệu cho đúng chiều.'],
    ['Khóa và lưu', 'Khóa quy tắc khi bạn đã xác nhận cách xưng hô để AI ưu tiên quy tắc đó. Bấm Lưu quy tắc trong biểu mẫu sau khi chỉnh.'],
    ['Dữ liệu nâng cao', 'Phần JSON dùng để kiểm tra hoặc sao chép. Dùng biểu mẫu chỉnh sửa để giữ đúng cấu trúc dữ liệu.'],
  ],
  pipeline: [
    ['Quét không dùng AI', 'Trong Kiểm tra chất lượng, quét các bản dịch đã lưu. Bấm Xem để mở chương. Lỗi thiếu ảnh, độ dài và thuật ngữ không có vị trí cụ thể sẽ mở ở đầu chương. Bỏ qua được ghi nhớ theo truyện và có thể hoàn tác trong mục Đã bỏ qua.'],
    ['Chọn nhóm công việc', 'Các tab chia tác vụ thành Dịch thuật (Dịch truyện, Dịch thủ công), Bộ nhớ (Tạo Context, Hồ sơ nhân vật), Kiểm tra chất lượng (Review toàn bộ) và Xuất bản (Đăng lên Hako).'],
    ['Cấu hình mặc định & trước khi chạy', 'Cả 7 công đoạn mặc định dùng Gemini Web (4 Hydrogen · medium) và có thể chỉnh riêng trong Cài đặt → Quy trình & Nhập truyện. Với engine Web, hãy đăng nhập sẵn trong Chrome của ứng dụng; với API/Plan/CLI, kiểm tra khóa hoặc trạng thái kết nối.'],
    ['Theo dõi tiến độ & Nhật ký AI', 'Nhật ký tác vụ hiển thị tiến trình trực tiếp. Bạn có thể mở ngăn Nhật ký AI ở thanh trên để kiểm tra đầy đủ prompt, response và file đính kèm.'],
    ['Dừng tác vụ', 'Dừng sau chương này cho phép lưu xong chương đang xử lý rồi mới dừng. Dừng ngay ngắt tiến trình hiện tại ngay lập tức.'],
  ],
  devices: [
    ['Đồng bộ thiết bị', 'Aiko Reader cho phép điện thoại chỉnh sửa bản dịch. Dùng mục Chia sẻ nếu bạn chỉ muốn gửi liên kết đọc.'],
    ['Ghép nối', 'Vào Cài đặt → Xuất bản & Chia sẻ → Aiko Reader để thiết lập một lần. Trở lại Đồng bộ thiết bị, bật đồng bộ cho truyện rồi chọn QR truyện này cho cộng tác viên hoặc QR thư viện cho thiết bị cá nhân. QR thư viện cấp quyền sửa cả truyện đồng bộ sau này. Mỗi mã dùng một lần trong 5 phút.'],
    ['Nhận thay đổi', 'Chọn Đồng bộ ngay để nhận các sửa đổi. Nếu cùng sửa một đoạn, bấm Đối chiếu để chọn bản giữ lại.'],
    ['Thu hồi quyền', 'Mở Thiết bị cá nhân hoặc Thiết bị của truyện và chọn Thu hồi cho từng quyền đã cấp. Các chương đã tải về vẫn còn trên điện thoại.'],
  ],
  sharing: [
    ['Chuẩn bị', 'Cài đặt R2 share mở cấu hình lưu trữ dùng cho bản đọc; có thể dùng tính năng Tự động thiết lập Cloudflare để khởi tạo nhanh từ API Token.'],
    ['Tạo bản đọc', 'Nhập tên bản share, người nhận/watermark và số ngày hết hạn. Chọn các chương đã dịch rồi bấm Tạo bản share. Chọn tất cả giúp chọn nhanh danh sách chương.'],
    ['Quản lý bản share', 'Dùng danh sách bản share để kiểm tra bản đã tạo. Khu vực chương đang share cho phép thu hồi chương hoặc đóng bản share bất kỳ lúc nào.'],
  ],
  hakoEdit: [
    ['Tải danh sách', 'Kiểm tra tài khoản trong Cài đặt tài khoản. Dán URL trang truyện Hako và bấm Tải danh sách Hako.'],
    ['Đối chiếu chương', 'Chọn khoảng chương local và chương Hako bắt đầu tương ứng. Bấm Tạo bảng đối chiếu rồi kiểm tra từng cặp tiêu đề nguồn và đích.'],
    ['Cập nhật', 'Chọn các chương cần cập nhật, xác nhận đã đối chiếu đúng rồi bấm Cập nhật các chương đã chọn. Đây là thao tác ghi nội dung lên Hako; không xác nhận khi ánh xạ còn sai.'],
  ],
  r19: [
    ['Phạm vi cấu hình', 'Trang này quản lý danh sách cụm từ dùng chung trong data/r19_words.txt. Công tắc cho biết tính năng đang bật hay tắt trên mọi truyện và mọi engine dịch.'],
    ['Dịch tự động và định dạng', 'Mỗi dòng chưa có dấu = có thể bấm Dịch các dòng chưa có để dịch bằng model R19 và ghi kết quả dạng raw = dịch. Bấm Lưu cấu hình sau khi chỉnh sửa.'],
  ],
  settings: [
    ['4 nhóm cài đặt thu gọn', 'Menu bên trái chia thành 4 mục: Chung, Quy trình & Nhập truyện, Nguồn AI (có chấm sáng chỉ engine đang dùng) và Xuất bản & Chia sẻ. Nhấp từng mục để mở hoặc thu gọn các tab con.'],
    ['Quy trình & liên kết nhanh', 'Trong Quy trình dịch và Nhập truyện, bạn chọn engine, model và mức thinking riêng cho từng công đoạn (mặc định Gemini Web · 4 Hydrogen · medium). Bấm Cấu hình → ở từng công đoạn để mở thẳng trang thiết lập của engine đó.'],
    ['Nguồn AI & xoay vòng link Web', 'Hỗ trợ 7 nguồn: Gemini Web, Google AI Studio Web, ChatGPT Web (qua nút Mở Chrome ở mục Chung), ChatGPT Plan, Antigravity CLI, Gemini API và OpenAI API. Gemini Web và AI Studio Web hỗ trợ tự chuyển link theo phút/chương hoặc chuyển ngay khi hết quota.'],
    ['Giao diện, Sakuga VFX & LAN', 'Mục Chung cho phép chọn 23 bảng màu (có Aiko Midnight, Sakuga Paper…), phông/cỡ chữ, bật tắt Hiệu ứng Sakuga VFX, Minh họa Aiko, Con trỏ bút lông, mở LAN (PIN) cho điện thoại và kiểm tra cập nhật.'],
    ['Lưu & Khôi phục mặc định', 'Bấm Lưu cấu hình sau khi chỉnh sửa. Bấm Khôi phục mặc định để đưa cài đặt về bộ mặc định mới (Gemini Web · 4 Hydrogen · medium) mà không làm mất truyện hay API key.'],
  ],
  help: [
    ['Tra cứu nhanh', 'Chọn một trong 10 chủ đề bên trái hoặc nhập từ khóa vào ô tìm kiếm (ví dụ: 4 Hydrogen, diff, R2, Book ID) để lọc nhanh.'],
    ['Đi thẳng tới tính năng', 'Các nút dưới mỗi chủ đề mở đúng trang, nhóm quy trình hoặc tab cài đặt tương ứng. Trên mọi màn hình khác, bấm nút ? cạnh tiêu đề để xem hướng dẫn tại chỗ.'],
  ],
};

const trigger = document.querySelector('#pageHelpButton');
const dialog = document.querySelector('#pageHelpDialog');
trigger.addEventListener('click', () => {
  const active = document.querySelector('.view.active');
  const key = active?.id.replace(/View$/, '');
  const sections = pageHelp[key];
  if (!sections) return;
  document.querySelector('#pageHelpTitle').textContent = 'Hướng dẫn · ' + document.querySelector('#viewTitle').textContent;
  const body = document.querySelector('#pageHelpBody');
  body.replaceChildren();
  for (const [title, text] of sections) {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    const paragraph = document.createElement('p');
    heading.textContent = title;
    paragraph.textContent = text;
    section.append(heading, paragraph);
    body.append(section);
  }
  dialog.showModal();
});
document.querySelector('#closePageHelp').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => trigger.focus());
dialog.addEventListener('keydown', event => event.stopPropagation());
