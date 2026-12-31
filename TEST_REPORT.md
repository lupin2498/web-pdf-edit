# Báo cáo kiểm thử

Đợt mới nhất: 31/12/2026 (đợt 3, soát mã mới và bản miễn phí đang chạy) · Node.js 22.23 · Chromium (Playwright 1.63), WebKitGTK · Linux · CI GitHub Actions (ubuntu-latest).
Các đợt trước, ở phần sau của báo cáo: bổ sung 30/12/2026 (bản miễn phí cho GitHub Pages; sửa chữ trên bản scan) và 23/12/2026 (cài đặt như ứng dụng); 20–21/11/2026 (đợt 2 trước khi chạy thật có thu tiền); 19/11/2026 (đợt 1); 12/11/2026.

```bash
npm test            # unit + API
npm run test:e2e    # build rồi chạy test giao diện
```

## Đợt 3 – 31/12/2026 (sau khi bản miễn phí đã lên GitHub Pages)

Soát lại khoảng 12.400 dòng mã mới chưa ai đọc lại (sửa chữ trên bản scan, biên tập xóa vĩnh viễn, ứng dụng cài đặt, bản tĩnh), chạy bản tĩnh như người dùng GitHub Pages dùng, và săn lỗi bằng thao tác ngẫu nhiên. **Sửa 28 lỗi: 4 nghiêm trọng, 8 cao, 7 trung bình, 9 thấp.** Tệp giao ra được kiểm bằng công cụ độc lập (poppler, pypdf), không chỉ bằng hàm của dự án.

**Cả 28 lỗi đều có trong bản đang chạy trên GitHub Pages** (xuất từ `af2f8f7`), và chỉ hết khi xuất lại `docs/` (README, mục GitHub Pages). Đợt này không động tới `docs/`.

### Lỗi đã sửa

| # | Mức độ | Lỗi (người dùng thấy gì) | Test hồi quy | Commit |
|---|---|---|---|---|
| D1 | Nghiêm trọng | Sửa một dòng chữ rồi biên tập một phần của chính dòng đó: chữ cũ đã thay hiện lại trong tệp | unit `redact-content` | cbfaa1c |
| D2 | Nghiêm trọng | Biên tập bỏ sót chữ và hình vẽ bằng mẫu tô (pattern), mặt nạ, đường cắt, chữ đã chuyển thành nét vẽ, form lồng nhau: nhìn thì đen, nội dung còn trong tệp. Nay xóa thật; chỗ không đọc được thì từ chối xuất | unit `redact-content` | cbfaa1c |
| D3 | Nghiêm trọng | Ghi chú, liên kết, trường biểu mẫu ghi thẳng trong danh sách của trang (không có số riêng) nằm dưới vùng biên tập vẫn còn trong tệp | unit `redact-leftovers`, e2e 33 | a54e190 |
| D4 | Nghiêm trọng | Trang scan: biên tập xong rồi sửa một dòng gần đó thì nét mực hoặc chữ vừa bị xóa trở lại | unit `scan-redact`, e2e 36 | 4905f92 |
| D5 | Cao | Với ghi chú, trường ghi thẳng như ở D3: xóa, dời, điền chỉ thấy trên màn hình, tệp tải về vẫn như cũ | e2e 33 | a54e190 |
| D6 | Cao | Tải về khi còn vùng đánh dấu chưa áp dụng: mở lại tệp thì không áp dụng được các dấu đó nữa, và không ai báo rằng nội dung còn nguyên | e2e 36 | 4905f92 |
| D7 | Cao | Sao chép hoặc dời ô đen của một lần biên tập: ô mới chỉ che, không xóa. Nay nó trở lại thành dấu chờ áp dụng | e2e 36 | 4905f92 |
| D8 | Cao | Biểu mẫu: chọn giá trị khác ở danh sách thả xuống đã có giá trị thì tệp ghi cả hai | e2e 37 | 2637d82 |
| D9 | Cao | Biểu mẫu: ô chọn có mã khác với chữ hiển thị thì lựa chọn mất im lặng, hoặc tệp hiện mã thay cho chữ | e2e 37 | 2637d82 |
| D10 | Cao | Điền biểu mẫu khi không tải được phông: vẫn giao tệp với chữ cũ, vẫn trừ trang. Nay dừng, báo rõ, không trừ trang | e2e 37 | 2637d82 |
| D11 | Cao | Đổi chữ của ô chữ đã lưu trong tệp (hoặc do phần mềm khác tạo): danh sách ghi chú đổi, chữ trên trang và trong tệp vẫn là chữ cũ | unit `free-text`, e2e 38 | 3b877e5 |
| D12 | Cao | Trang nhân bản, hoặc trang chèn hai lần: chữ, chữ ký, dấu, số trang đặt lên một trang hiện cả ở trang kia trong tệp tải về | unit `builder`, e2e 28 | 9b9b819 |
| D13 | Trung bình | Bấm "Áp dụng" ngay sau khi gõ chữ vào vùng đã đánh dấu, lúc phông chưa tải xong: chữ đó không bị xóa, nằm lại trong tệp | e2e 25 | a54e190 |
| D14 | Trung bình | "Tìm và biên tập" bỏ qua trang scan mà không nói: người dùng tưởng cái tên đã hết | e2e 36 | 4905f92 |
| D15 | Trung bình | Mạng hoặc máy chậm: bộ nhận dạng chữ bị coi là treo sau 90 giây dù vẫn đang chạy, báo lỗi sai (suy từ mã, dựng lại bằng đồng hồ giả) | unit `ocr-engine` | 1ef1e3e |
| D16 | Trung bình | Tài liệu scan dài: ảnh giải nén của mọi trang đã xem nằm lại trong bộ nhớ (60 trang: 1,7 GB, nay 1,0 GB) | e2e 22 | 15e802f |
| D17 | Trung bình | "Tìm và biên tập" không nói về trang đọc không được, và về cùng chữ đó trong trường biểu mẫu, ghi chú, liên kết, mục lục, thuộc tính, tên tệp đính kèm. Nay báo rõ ở đâu | e2e 36 | 05cc5af |
| D18 | Trung bình | Bấm đúp bằng công cụ Chọn không mở gì: chữ đã gõ, ô chữ, ghi chú, liên kết. Hồi quy từ đợt 2 (sửa lỗi kéo) | e2e 26 | e0b32bc |
| D19 | Trung bình | "Sửa ghi chú" ở bảng ghi chú mở ô trống cho ô chữ vừa đặt, bấm OK không đổi gì | e2e 38 | 3b877e5 |
| D20 | Thấp | Đổi cỡ ô chữ khi chưa tải được phông: báo lỗi và mất thay đổi | e2e 25 | 87deff6 |
| D21 | Thấp | Đang hiện "Đang xử lý" mà phím tắt vẫn chạy: hoàn tác, lưu, đổi thẻ | e2e 28 | 85efd30 |
| D22 | Thấp | "Chèn trang trắng, cùng cỡ trang hiện tại" cạnh trang ngang lại ra trang dọc | e2e 28 | 85efd30 |
| D23 | Thấp | Bấm đúp bằng công cụ ghi chú đặt hai ghi chú chồng nhau | e2e 26 | e0b32bc |
| D24 | Thấp | Sửa ghi chú nhiều dòng thì mất chỗ xuống dòng | e2e 38 | 3b877e5 |
| D25 | Thấp | Tài liệu cấm sửa: sửa và xóa ghi chú từ bảng ghi chú không bị từ chối bằng thông báo | e2e 08 | 3b877e5 |
| D26 | Thấp | Trang scan có dòng chỉ gồm vài chữ hẹp (l, i, 1) có thể làm hỏng việc đọc cả trang | unit `scan-lines` | 415874a |
| D27 | Thấp | Gõ ngay khi hộp thoại vừa mở thì mất vài chữ đầu | e2e 38 | 5bdc5ad |
| D28 | Thấp | Xoay trang đúng lúc nó đang được vẽ: lỗi trong bảng điều khiển của trình duyệt, không thấy gì trên trang | e2e 28 | 42708b4 |

Mọi lỗi được dựng lại trên mã cũ, trừ các dòng ghi "suy từ mã". Test mới đều đỏ trên mã cũ hoặc khi bỏ bản sửa.

### Test mới

| Bộ test | Thêm | Kiểm gì |
|---|---|---|
| Unit `redact-content`, `redact-leftovers`, `scan-redact` | 14 | Biên tập trên mẫu tô, mặt nạ, chữ thành nét, form lồng nhau, ghi chú ghi thẳng trong trang, dòng scan đã sửa; không đọc được thì không giao tệp |
| Unit `builder`, `free-text`, `ocr-engine`, `scan-lines` | 12 | Hai trang dùng chung nội dung; ô chữ có sẵn được viết lại; bộ nhận dạng trên mạng chậm (đồng hồ giả); dòng chỉ có chữ hẹp |
| Giao diện `36-redact-leftovers` | 7 | Sửa rồi biên tập rồi sửa tiếp trên trang scan, dấu chưa áp dụng, ô đen bị dời hoặc chép, báo về trang và chỗ chưa tìm |
| Giao diện `37-form-fields`, `38-saved-text-box` | 6 | Tệp tải về đọc lại bằng poppler: lựa chọn trong biểu mẫu, chữ mới của ô chữ có sẵn; không có phông thì không giao tệp, không trừ trang |
| Giao diện `08`, `22`, `25`, `26`, `28`, `33` | 10 | Tài liệu cấm sửa, bộ nhớ sau 60 trang scan, chữ đang lưu lúc biên tập, bấm đúp, phím lúc đang xử lý, trang nhân bản, trang xoay giữa lúc vẽ |

Tổng sau đợt 3, chạy tại máy ngày 31/12/2026: unit 197/197, API 199/199, giao diện 307/307 (299 trên Chromium, 8 trên WebKitGTK).

### Kiểm ngoài bộ test

- **Bản tĩnh:** chạy cả bộ test giao diện trên một bản xuất miễn phí phát dưới `/web-pdf-edit/`. Mọi lần đỏ đều do bản này không có phần tương ứng (tính trang, thanh toán, tài khoản, trang giới thiệu, header của máy chủ); không có lỗi riêng của bản tĩnh. Trên WebKitGTK: mở có mật khẩu, sửa chữ, ô chữ, ký, biểu mẫu, gộp, tách, in, biên tập 4 loại ảnh scan, không lỗi trang nào.
- **Thao tác ngẫu nhiên:** 56 lượt, mỗi lượt 240 thao tác có hạt giống cố định; so trạng thái trước và sau hoàn tác, mở tệp tải về bằng poppler và pypdf. 24 lượt đầu tìm ra D12 và D28; 32 lượt sau khi sửa không ra thêm lỗi.
- **Biên tập:** 11 tệp × 60 vùng ngẫu nhiên: không vùng nào còn chữ bên trong khi đọc bằng poppler. "Tìm và biên tập" trên chữ ở 20 tư thế (xoay, nghiêng, kéo giãn, lật): 18 đúng; hai tư thế còn lại ở mục giới hạn.
- **12 văn bản scan thật:** độ chính xác nhận dạng không đổi so với trước đợt này (đúng 98,3–99,3 % ký tự).
- **60 trang scan:** mở 1,1 giây; đọc một trang 3,1–3,3 giây; đổi thẻ, đóng, rời chế độ Sửa giữa lúc đọc đều không sao; tải xuống 34 MB trong 0,6 giây.

### Giới hạn và phần chưa kiểm được

- "Tìm kiếm" và "Tìm và biên tập" không thấy từ được viết giãn chữ (H Ợ P  Đ Ồ N G): phải tô vùng bằng tay. Với chữ lật gương, biên tập lấy thêm vài chữ bên cạnh.
- Chữ trùng với phần đã biên tập trong mục lục, thuộc tính tài liệu, tên tệp đính kèm, trường biểu mẫu không tự bị xóa; "Tìm và biên tập" báo còn ở đâu. Chưa xử lý và chưa báo: mã JavaScript của trang, tên điểm đến.
- Trang nhiễu nặng đọc mất 15–19 giây. Nền in chấm (halftone) có thể hiện thành vài dòng chấm sửa được.
- Trên WebKit, biên tập một trang scan JPEG 2000 mất khoảng 9,5 giây.
- Sau khi trang được cập nhật, thẻ đang mở từ trước mà chưa dùng tới bộ nhận dạng chữ phải tải lại trang mới dùng được.
- Đổi nhiều ảnh lớn thành trang không hiện "Đang xử lý".
- Vẫn chưa thử trên điện thoại thật và Safari thật; con số bộ nhớ đo trên Chromium máy tính.

### Đề xuất cho chủ dự án

1. **Nên xuất lại `docs/`:** các lỗi nghiêm trọng ở trên đang có trên trang mọi người dùng.
2. Đưa hai cách kiểm đã ra kết quả vào CI: bộ test giao diện chạy trên bản tĩnh, và thao tác ngẫu nhiên có hạt giống.

## Bổ sung 30/12/2026 – sửa chữ trên bản scan

Theo yêu cầu của chủ dự án: trước đó chỉ sửa được PDF có chữ thật (xuất từ Word...), chưa sửa được chữ trong văn bản scan. Nay trong chế độ **Sửa**, trang scan được nhận dạng ngay trên máy người dùng; bấm vào một dòng để gõ lại. Cách hoạt động và giới hạn cho người dùng: README, mục "Sửa chữ trên bản scan".

### Cách đã chọn, và những cách đã loại

| Cách | Kết luận |
|---|---|
| **Tesseract (WebAssembly) chạy trong trình duyệt + chỉ thay những từ đã sửa** | **Chọn.** Giấy phép Apache 2.0, có dữ liệu tiếng Việt, tệp không rời máy, không tốn tiền theo trang |
| PaddleOCR (mô hình Latinh) | Loại: bảng chữ của mô hình thiếu khoảng 90 chữ tiếng Việt có dấu |
| Bản Tesseract tinh chỉnh riêng cho tiếng Việt | Loại: giấy phép cấm dùng cho mục đích thương mại |
| scribe.js-ocr | Loại: giấy phép AGPL, buộc công khai mã của cả trang |
| VietOCR (chuyển sang ONNX) | Chưa thử: mô hình lớn, phải tải nhiều; là hướng xem tiếp nếu cần đọc chữ khó hơn |
| Dịch vụ OCR trên mạng | Loại: phải gửi tài liệu của khách ra ngoài, trái lời hứa "tệp không rời máy", và tốn tiền theo trang |
| Phủ ô trắng rồi gõ đè cả dòng | Loại: chữ cũ vẫn nằm trong tệp, cả dòng đổi nét chữ |

### Kết quả đo (văn bản hành chính thật, quét 200 dpi, trang đầu)

| Văn bản | Đúng ký tự | Đúng từ |
|---|---|---|
| Nghị quyết của HĐND tỉnh (đen trắng) | 98,4 % | 93,2 % |
| Công điện của Thủ tướng | 98,3 % | 92,9 % |
| Thông tư của Bộ Tài chính | 99,3 % | 96,9 % |
| Trang mẫu của bộ test | 99,5–99,7 % | – |

- Nghĩa là mỗi trang (350–480 từ) còn sai khoảng 15–35 từ. Vì vậy chỉ những từ người dùng sửa mới được viết lại, các từ khác giữ nguyên nét in cũ: từ đọc sai mà không ai động tới thì vẫn đúng trên giấy.
- Thời gian đọc một trang: 2,4–3,3 giây (4,8 giây trên trình duyệt không có SIMD); mỗi lần sửa một dòng: 0,6–1,7 giây. Đo trên máy cloud 4 nhân, điện thoại sẽ chậm hơn.
- Tải lần đầu: khoảng 1,3–1,7 MB, một lần. Tệp kết quả lớn thêm khoảng 25–50 KB cho vài chỗ sửa (phông của chữ mới).
- Đoán phông (12 kiểu phông đi kèm, dòng đứng một mình trên trang, 1.152 dòng): sai 6.
- Bảng biểu và biểu mẫu thật có dòng chấm: đã sửa thử, xuất, vẽ lại bằng poppler và xem bằng mắt; đường kẻ và dòng chấm còn nguyên.

### Lỗi có từ trước, tìm thấy và sửa trong lúc làm

Các lỗi này có trong bản chạy trên GitHub Pages trước ngày 31/12/2026; bản xuất lại ngày đó đã có mọi bản sửa.

| # | Mức độ | Lỗi (người dùng thấy gì) | Test hồi quy | Commit |
|---|---|---|---|---|
| SC1 | Nghiêm trọng | "Biên tập" (xóa vĩnh viễn) trên trang scan nén CCITT, JBIG2, JPEG 2000 hoặc JPEG nén thêm chỉ vẽ ô đen: điểm ảnh bên dưới còn nguyên trong tệp giao ra. Nay mọi loại ảnh đều bị xóa thật; ảnh không giải mã được thì từ chối xuất | e2e 31 | 609b7e8 |
| SC2 | Nghiêm trọng | Ảnh gốc và chữ gốc (trong form của trang) còn nằm trong tệp như dữ liệu không dùng tới, sau khi đã biên tập, xóa hoặc thay ảnh | unit `redact-leftovers` | 609b7e8 |
| SC3 | Nghiêm trọng | "Tìm và biên tập" đo bề rộng chữ theo số ký tự nên lệch hai, ba chữ ở dòng dài: chữ cuối của một cái tên còn đọc được | unit `search`, e2e 33 | d4d3212 |
| SC4 | Cao | Liên kết, ghi chú (cả ghi chú ẩn và câu trả lời), trường biểu mẫu, chữ và ảnh người dùng thêm, nằm dưới vùng biên tập, vẫn còn trong tệp | unit `redact-leftovers`, e2e 33 | d4d3212 |
| SC5 | Cao | Chữ thay thế của PDF có gắn thẻ (ActualText, Alt) vẫn ghi nội dung đã biên tập hoặc đã sửa | unit `redact-leftovers` | fe340d2 |
| SC6 | Cao | Trang đã xóa, hoặc không được tách ra, vẫn nằm trọn trong tệp khi còn liên kết, mục lục hay thẻ trỏ tới nó | unit `deleted-pages` | fe340d2 |
| SC7 | Cao | Biên tập trên một ảnh đã được dời chỗ thì xóa ở vị trí cũ của ảnh | e2e 31 | 609b7e8 |
| SC8 | Cao | Khi đang gõ, bấm vào ô chữ để đặt con trỏ thì ô đóng lại; bấm đúp không chọn được từ | e2e 32 | ea8e773 |
| SC9 | Cao | Đang mở một dòng chữ mà ảnh vẫn được chọn: phím Delete xóa ảnh, trên trang scan là cả trang | e2e 34 | ea8e773 |
| SC10 | Cao | Trên điện thoại, kéo ảnh bị trình duyệt chuyển thành cuộn trang thì lần chạm sau kéo tiếp, có thể dời cả ảnh của trang scan | e2e 27, 34 | a57f414 |
| SC17 | Cao | Ứng dụng đã cài, khi mất mạng: trang scan nén JBIG2 hoặc JPEG 2000 hiện trắng; tệp khác mở được nhưng chậm hơn vì pdf.js phải chạy ngay trên trang. Lỗi lọt của đợt 23/12: test lúc đó không thử trang scan và không xóa bộ nhớ đệm HTTP | unit `sw`, e2e 29, 30, 23 | d416ba0 |
| SC11 | Trung bình | Trên điện thoại, ở chế độ Sửa, vuốt bắt đầu từ một dòng chữ thì mở dòng đó thay vì cuộn | e2e 12, 34 | a57f414 |
| SC12 | Trung bình | Trang đã vẽ trước khi bật chế độ Sửa thì không sửa được khi cuộn quay lại | e2e 32 | ea8e773 |
| SC13 | Trung bình | Thẻ "Chỉnh sửa" đang sáng nhưng tài liệu vừa mở, hoặc vừa chuyển tới, không ở chế độ Sửa: bấm vào chữ không có gì xảy ra | e2e 34 | a57f414 |
| SC14 | Trung bình | Chữ đã sửa phải bấm đúp mới mở lại được; chữ thêm trên trang scan không mở được trong chế độ Sửa | e2e 25, 34 | a57f414 |
| SC15 | Trung bình | Tìm kiếm không thấy chữ trong ô chữ người dùng đã thêm | unit `search`, e2e 33 | d4d3212 |
| SC18 | Trung bình | Bản trên GitHub Pages: trong khoảng 10 phút sau khi trang được cập nhật, ứng dụng đã cài có thể khởi động bằng trang cũ trong bộ nhớ đệm trong khi tệp của bản cũ đã bị xóa | unit `sw`, e2e 30 | 3496258 |
| SC19 | Thấp | `OFFLINE_APP=0` gỡ được phần chạy khi mất mạng nhưng để lại khoảng 4 MB tệp đã giữ trong trình duyệt của khách | e2e 29 | 3496258 |
| SC16 | Thấp | Ctrl và +, −, 0 khi đang gõ phóng to cả trình duyệt thay vì trang tài liệu | e2e 34 | bfdeaab |

### Test mới

| Bộ test | Thêm | Kiểm gì |
|---|---|---|
| Unit `scan-rules`, `scan-read`, `scan-lines`, `scan-text`, `scan-ink` | 51 | Gỡ đường kẻ và dòng chấm trước khi đọc, đọc lại từng ô, đoán phông–cỡ–độ đậm, xếp lại dòng sau khi sửa, xóa và dời nét mực đúng từng điểm ảnh. Trang được vẽ trong test, bộ nhận dạng giả mắc đúng các lỗi của bộ thật |
| Unit `redact-leftovers`, `deleted-pages`, `search` | 32 | Không còn gì của nội dung đã biên tập, trang đã xóa, ảnh đã thay trong tệp giao ra |
| Giao diện `31-redact-pictures`, `33-search-and-redact` | 9 | Biên tập trên mọi loại ảnh; tìm một cái tên rồi biên tập cùng mọi thứ nằm trên nó |
| Giao diện `32-scan-edit`, `34-scan-forms` | 20 | Bộ nhận dạng thật: sửa từ, đổi kiểu chữ, xóa dòng, hoàn tác, trang nằm ngang, bảng, dòng chấm, bản scan có lớp chữ ẩn, mất mạng, điện thoại; tệp tải về được đọc lại bằng poppler |
| Giao diện `12`, `25`, `27` | 3 | Ngón tay, ô chữ và kéo ảnh trong chế độ Sửa |
| Unit `sw`, giao diện `30-static-export` | 3 | Bản tĩnh đã cài: sửa chữ trên trang scan, rồi làm lại khi máy chủ đã tắt và bộ nhớ đệm của trình duyệt đã xóa; cập nhật từ bản này sang bản khác. Các test mất mạng có sẵn (29, 30, 23) nay cũng xóa bộ nhớ đệm hoặc kiểm tệp được giữ |
| Giao diện `23-webkit` | 1 | Trên WebKit (nhân của Safari): đọc trang scan, gõ đè một từ, tệp tải về có từ mới |

Kiểm thử đột biến cho phần nhận dạng và sửa: 13 chỗ; lượt đầu lọt 6, đã siết test, lượt cuối đều bị bắt.

Tổng sau bổ sung, chạy tại máy ngày 30/12/2026: unit 170/170, API 199/199, giao diện 284/284 (276 trên Chromium, 8 trên WebKitGTK).

### Giới hạn và phần chưa kiểm được

- Chữ bị con dấu đè, chữ viết tay: đọc kém. Trang nằm ngang phải xoay lại trước.
- Chữ không tự tràn xuống dòng dưới; chữ dài hơn ô của bảng thì đè qua đường kẻ, người dùng được báo.
- Đổi phông, cỡ hay màu thì cả dòng được viết lại theo chữ đã nhận dạng: phải đọc lại dòng đó.
- Phông mới là phông gần giống (Liberation Serif/Sans/Mono).
- Đầu trang, chân trang và hình mờ do chính người dùng thêm trong phiên không bị vùng biên tập cắt.
- Chưa thử trên điện thoại thật và Safari thật (thời gian đọc trang, bộ nhớ).

## Bổ sung 30/12/2026 – bản miễn phí cho GitHub Pages

Thêm tính năng theo yêu cầu "đưa lên GitHub Pages". GitHub Pages chỉ phát tệp tĩnh nên không chạy được máy chủ đếm trang và thanh toán; chủ dự án chọn đưa lên một **bản miễn phí, không cho công cụ tìm kiếm lập chỉ mục**, đặt trong một repo công khai riêng chỉ chứa bản đã đóng gói (README, mục "GitHub Pages").

Bản miễn phí do bước build quyết định (`npm run export:pages`), không do trang, địa chỉ hay bộ nhớ trình duyệt: chỉ gồm trình sửa, không đếm trang, không bán gói, không gọi máy chủ nào; chạy được dưới một đường dẫn con (`https://<tài khoản>.github.io/<repo>/`); cài được như ứng dụng và khi mất mạng vẫn mở, sửa và tải tệp. Bản chạy bằng máy chủ không đổi: mã của bản miễn phí không có trong `dist`, bước build từ chối ghi bản miễn phí vào `dist`, và máy chủ từ chối khởi động với một bản build miễn phí.

| Bộ test | Thêm | Kiểm gì |
|---|---|---|
| Unit `tests/unit/billing-free.test.mjs` | 3 | Bản miễn phí: mọi lệnh xuất được cấp ngay, không trừ trang, không hộp mua, không một request; không tải tài khoản; cùng mã đó ở bản máy chủ thì hỏi máy chủ và từ chối khi mất mạng |
| Unit `tests/unit/out-dir.test.mjs` | 4 | Thư mục nào được phép xóa để ghi bản build: trong dự án chỉ `dist` (và không bao giờ cho bản miễn phí); ngoài dự án chỉ thư mục mới, trống hoặc của lần build trước; không bao giờ là bản sao git, tệp, thư mục có tệp khác, thư mục dự án hay thư mục bao nó (kể cả qua liên kết) |
| API `tests/server/static-export.test.mjs` | 8 | Chạy đúng lệnh ghi trong README: danh sách tệp xuất ra (không có trang quản trị, thanh toán, source map, ghi chú build), ba trang đều `noindex`, mọi địa chỉ nằm dưới đường dẫn của trang và có tệp, CSP của máy chủ nằm trong trang trước mọi script, cấu hình không có cách thanh toán nào, manifest và service worker chỉ nêu tệp của trang, tên trang được ghi an toàn, lần xuất sau thay lần trước, thư mục có tệp khác không bị đụng tới, tham số sai được nêu tên, máy chủ không khởi động với bản miễn phí |
| Giao diện `tests/e2e/30-static-export.test.mjs` | 9 | Phát bản xuất như GitHub Pages (dưới `/pdf-app/`, không có API, ghi lại mọi request): địa chỉ trang dẫn tới trình sửa; không bộ đếm trang, không nút mua, không mục tài khoản; mở, sửa, gõ chữ, tải xuống, chuyển sang văn bản và in mà không có request nào ngoài tệp của trang; khi máy chủ tệp tắt vẫn khởi động, mở và tải xuống; Chromium đọc manifest không lỗi; hướng dẫn cài đặt nói đúng điều bản này làm được; liên kết mua gói của bản kia không mở gì; CSP trong trang chặn request, ảnh và script ra ngoài; trang 404; bản build của máy chủ không chứa mã bản miễn phí |

| Giao diện `tests/e2e/23-webkit.test.mjs` | 1 | Trên WebKit (nhân của Safari): bản tĩnh dưới `/pdf-app/` khởi động, không bộ đếm trang, mở–sửa–tải xuống mà không hỏi máy chủ nào và không thiếu tệp nào, CSP ghi trong trang không chặn tệp nào của chính trang, service worker đúng phạm vi; tắt máy chủ tệp vẫn khởi động, mở và tải xuống |

Kiểm thử đột biến: 15 chỗ (bước build ghi sai cờ, vẫn tính trang, vẫn tải tài khoản, worker và manifest bỏ qua đường dẫn của trang, trang không có CSP hoặc `noindex`, còn bộ đếm trang, còn mục mua trong menu, ghi chú build bị đưa lên, máy chủ chạy với bản miễn phí...), cả 15 đều làm ít nhất một test đỏ; test WebKit được thử riêng bằng một đột biến (vẫn tính trang) và cũng đỏ.

Hai điều rút ra khi làm (đã ghi vào sổ tay):

- Cách đầu tiên để tách hai bản (một hằng số đặt ở đầu tệp hoặc lấy từ tệp khác) không khiến bộ nén bỏ nhánh miễn phí: mã đó vẫn nằm trong bản build của máy chủ. Test soát bản build phát hiện; nay cờ được xét ngay tại chỗ dùng và `dist` không còn chữ nào của nhánh miễn phí.
- Bản nháp đầu của test "lệnh xuất phải từ chối" đã trỏ lệnh xóa-rồi-ghi vào chính thư mục dự án và thư mục cha của nó. Bộ kiểm quyền của phiên làm việc chặn lệnh đó trước khi chạy. Đã đổi cách làm: phần quyết định nằm trong một hàm chỉ đọc, test hỏi hàm đó; test chạy lệnh thật chỉ dùng thư mục tạm. Chính test của hàm này lộ ra một lỗi nhỏ (gốc ổ đĩa `/` bị xếp sai lý do từ chối), đã sửa.

Tổng sau bổ sung, chạy tại máy ngày 30/12/2026: unit 84/84, API 199/199, giao diện 249/249 (242 trên Chromium, 7 trên WebKitGTK). Lượt chạy đầy đủ bộ giao diện là 248/248, trước khi thêm test WebKit của bản tĩnh; tệp `23-webkit` sau đó chạy lại riêng, 7/7.

Sau đó chủ dự án chuyển chính repo này sang công khai, nên bản xuất được đặt ở `docs/` (đường dẫn `/web-pdf-edit/`) thay cho một repo riêng; thêm 2 test unit (`tests/unit/pages-docs.test.mjs`) kiểm thư mục đó là một bản xuất trọn vẹn, đúng địa chỉ. Trước khi phát, đã soát toàn bộ lịch sử git: không có khóa thật, tệp bí mật hay email cá nhân.

Chưa kiểm được khi viết báo cáo này: trang thật trên `github.io` (chủ dự án phải bật Pages trước); Safari/iPhone thật (WebKitGTK thì đã chạy); cài thật trên điện thoại.

## Bổ sung 23/12/2026 – cài đặt như ứng dụng (PWA)

Thêm tính năng, không phải một đợt săn lỗi: trang cài được như ứng dụng, có service worker để khởi động khi mất mạng, lời mời và hướng dẫn cài đặt theo thiết bị (README, mục "Cài đặt như ứng dụng").

| Bộ test | Thêm | Kiểm gì |
|---|---|---|
| Unit `tests/unit/sw.test.mjs` | 9 | Service worker chạy trong Node với máy chủ và Cache API giả: giữ đủ tệp lúc cài (thiếu một tệp thì không giữ gì), trang lấy từ mạng trước và từ bản đã giữ khi mất mạng, máy chủ trả 5xx hoặc mạng quá chậm; không trộn trang và tệp của hai bản build; không bao giờ trả `/api/`, trang khác hay trang web khác; bản build mới chỉ xóa bộ nhớ đệm của chính ứng dụng. 16 đột biến của worker đều làm test đỏ |
| Unit `tests/unit/pwa.test.mjs` | 4 | Nhận diện thiết bị, trạng thái cài đặt (đã cài, trình duyệt cài được bằng một cú bấm, phải cài qua menu, trình duyệt nhúng) |
| API `tests/server/pwa.test.mjs` | 8 | Manifest (tên theo `SITE_NAME`, `id` không đổi, mở tệp PDF trong cửa sổ đang có), mọi biểu tượng đúng kích thước, biểu tượng maskable kín nền và hình vẽ nằm trong vùng an toàn, `/app/sw.js` không bị trình duyệt giữ lại, `OFFLINE_APP=0` trả worker tự gỡ |
| Giao diện `tests/e2e/29-pwa.test.mjs` | 7 | Chromium đọc manifest không lỗi và không nêu trở ngại cài đặt nào ngoài "cửa sổ riêng tư" của ngữ cảnh test; worker chỉ điều khiển `/app/`; tắt hẳn máy chủ: trình chỉnh sửa vẫn khởi động, mở và sửa tệp, tải xuống bị từ chối (không tệp, không trừ trang), có lại máy chủ thì tải được và trừ đúng một lần; lời mời cài đặt trên máy tính, iPhone, ứng dụng đã cài, trình duyệt của Zalo; liên kết `/app/?install=1`; `OFFLINE_APP=0` gỡ worker khỏi trình duyệt đã có |
| Giao diện `tests/e2e/23-webkit.test.mjs` | 1 | Trên WebKit (nhân của Safari): service worker giữ đủ tệp, tắt máy chủ thì trình chỉnh sửa vẫn khởi động và mở được tệp, `/api/` không được trả từ bản đã giữ |

Các tệp test giao diện khác chạy không có service worker (xem `launchApp`).

Tổng sau bổ sung, chạy tại máy ngày 23/12/2026: unit 77/77, API 191/191, giao diện 239/239 (233 trên Chromium, 6 trên WebKitGTK). Trong một lượt chạy đầy đủ trước đó, tiến trình của tệp `29-pwa` bị hệ điều hành dừng vì thiếu bộ nhớ sau khi ba test đầu đã đạt; chạy lại cả bộ có đo bộ nhớ thì không lặp lại (đỉnh khoảng 3 GB trên máy 16 GB) và chưa tìm ra nguyên nhân.

Máy cloud nay cài sẵn Chromium 159, mới hơn bản 153 mà Playwright 1.63 của dự án ghim (CI vẫn cài bản ghim). Trên bản mới, một lệnh in do mã gọi không bao giờ kết thúc khi trình duyệt không có cửa sổ, nên `page.pdf()` ở test kế tiếp bị từ chối: test "printing: the pages reach the print area only after the charge" nay đếm số lần gọi `window.print` thay vì chạy lệnh in thật (và nhờ đó kiểm thêm được rằng lệnh in chạy đúng một lần, sau khi trừ trang).

Chưa kiểm được ở môi trường này: cài thật trên Android, iPhone/iPad, Windows và macOS; hộp cài đặt thật của Chrome/Edge (test dùng sự kiện giả); mở tệp PDF bằng "Mở bằng" của ứng dụng đã cài; Safari thật với service worker (CI chạy WebKitGTK); thanh toán PayPal trong cửa sổ của ứng dụng đã cài.

## Đợt 2 (20/11/2026) – phản biện đợt 1 và mười hướng mới

Mục tiêu: trước khi chủ dự án (người chưa từng vận hành web) đưa trang lên chạy thật có thu tiền. Ba việc: (A) coi mọi bản sửa của đợt 1 là chưa được kiểm, (B) lấp chỗ sổ tay ghi còn thiếu, (C) mười hướng chưa đụng tới. Không gọi dịch vụ thanh toán thật, không dùng khóa thật, không đổi giá gói, `FREE_PAGES`, chính sách cộng/hoàn tiền hay kiến trúc xử lý phía trình duyệt.

### Kết quả

| Bộ test | Số test | Trên máy (21/11) | Trên CI |
|---|---|---|---|
| Unit (`tests/unit`) | 64 (+8) | ✅ 64/64 | ✅ |
| API máy chủ (`tests/server`), gồm test khởi động máy chủ thật theo README | 183 (+49) | ✅ 183/183 | ✅ 183/183 |
| Giao diện end-to-end (`tests/e2e`; 226 trên Chromium, 5 trên WebKit) | 231 (+83) | ✅ 231/231 (5 phút 54 giây) | ✅ (như các lượt trước, 1 bỏ qua: test sửa tài liệu LibreOffice, runner không có `soffice`; tại máy có và đạt) |
| Image Docker: build, chạy thử, và chạy đúng như README với `--env-file` chép từ `.env.example` | — | chỉ dựng được tầng runtime (bước `npm ci` trong `docker build` không qua được proxy của máy thử) | ✅ |

CI của nhánh: https://github.com/lupin2498/web-pdf-edit/actions?query=branch%3Accr-fb72b1a3-sbp81b (mỗi lần push một lượt). Số ở bảng trên là của commit `fe0412f` (commit mã cuối cùng của đợt 2): lượt chạy đầy đủ tại máy lúc 03:21 UTC ngày 21/11, và lượt CI #76 https://github.com/lupin2498/web-pdf-edit/actions/runs/44860090800 (5 test WebKit có chạy trên CI). Các commit sau đó chỉ đổi tài liệu và sổ tay; lượt CI của commit cuối nêu trong bản tóm tắt bàn giao. Trong đợt 2 có 5 lượt CI đỏ, đều đã xử lý: #41–#43 (đầu trang quản trị tràn 1 px với phông chữ của runner, sửa ở 50dc979) và #47–#48 (tên gói apt của WebKit trên runner, T5); các lượt #49–#75 đều xanh (#76 xem bản tóm tắt bàn giao).

### Cách làm

- **Diễn tập triển khai thật**: Ubuntu 24.04 trong container có systemd 255 (unit, `systemctl status`, journal, cron), Caddy 2.6.2 (đúng bản của Ubuntu 24.04) với `tls internal`, người dùng `pdfedit`, `.env`, unit và Caddyfile chép đúng từng chữ từ hướng dẫn 15 bước rồi từ README mới. Đã thử: sao lưu bằng đúng dòng cron, khôi phục (kể cả từ bản sao lưu cũ hơn hai lần mua), nâng cấp từ cơ sở dữ liệu do bản `b64bd33` tạo, `kill -9` giữa lúc trừ trang và giữa webhook (25 giây: 28 lần giết, 3.059 lần trừ, 309 đơn, số liệu khớp), đĩa đầy, thư mục dữ liệu chỉ đọc, cơ sở dữ liệu bị khóa 8 giây, đăng nhập `/admin/` qua proxy HTTPS, cookie `Secure`, HSTS, nén một lần, IP thật của khách sau proxy, webhook qua proxy, giới hạn kích thước thân yêu cầu (413, không phải 502).
- **Kiểm thử đột biến**: đổi mã ở từng chốt tính tiền rồi chạy test; chốt nào đổi mà không test nào đỏ thì viết thêm test (xem bên dưới).
- **Ghi lại mọi request** của một phiên làm việc đầy đủ khi bật Google Analytics, AdSense và một mạng quảng cáo khác (thay bằng thẻ giả gửi đi đúng những thứ thẻ thật gửi mặc định: địa chỉ trang, tiêu đề, referrer, liên kết được bấm, tên tệp tải về).
- **Tệp tự sinh**: PDF tấn công trang hiển thị nó (`tests/fixtures/hostile.mjs`), hơn 40 tệp PDF hỏng, lạ hoặc rất lớn viết từng byte (`tests/fixtures/odd-pdfs.mjs`), cơ sở dữ liệu 30.000 đơn (`fillBusyShop()`).
- **Đọc bản build** thay cho đoán: cú pháp, API JavaScript và CSS mới hơn Chrome 100 / Firefox 100 / Safari 15.4.
- **Chỉ bàn phím, phóng to 200 %, vùng chạm** đo bằng số trên Chromium (giả lập iPhone 13).
- **Thao tác như tay người**: nhấn chuột 90 ms rồi mới nhả, bấm đúp với hai cú cách nhau 120 ms, gõ rồi bấm ngay nút kế tiếp, giữ tệp phông lại để giả mạng chậm, kéo chuột từng bước nhỏ; trên điện thoại giả lập thì chạm, chạm đúp và kéo bằng sự kiện chạm thật (CDP `Input.dispatchTouchEvent`). Cú bấm tức thời và các lối tắt bằng mã của bộ test cũ che mất cả một họ lỗi (N21–N25, N28–N38).

### Lỗi đã sửa

Mức độ: Nghiêm trọng, Cao, Trung bình, Thấp. Cột cuối là commit trên nhánh `ccr-fb72b1a3-sbp81b`.

#### a) Lỗi lọt đợt 1 và chỗ bản sửa của đợt 1 chưa tới nơi

| # | Mức độ | Lỗi (người vận hành / người dùng thấy gì) | Nguyên nhân | Cách sửa | Test hồi quy | Commit |
|---|---|---|---|---|---|---|
| R1 | Nghiêm trọng | Làm đúng từng chữ hướng dẫn 15 bước thì dịch vụ không lên: systemd khởi động lại liên tục, `systemctl status` không cho biết vì sao | Bản sửa #14 của đợt 1 từ chối khởi động với `NODE_ENV=production` khi `BANK_ACCOUNT` còn là số mẫu `0123456789`, mà `.env.example` có sẵn dòng đó và hướng dẫn chưa bảo sửa ở bước ấy. Bản sửa chỉ được thử ở mức hàm `loadConfig`, không thử trên đường người vận hành thật đi | Giá trị mẫu không còn làm chết máy chủ và không bao giờ được dùng: số tài khoản mẫu ⇒ tắt chuyển khoản (không người mua nào thấy tài khoản mẫu), `SITE_URL` mẫu ⇒ bỏ qua; từng việc được nêu bằng tiếng Việt ở dòng `CẢNH BÁO` lúc khởi động và ô đỏ trong `/admin/`. `.env.example` dùng được ngay sau khi chép. Giá trị máy chủ không hiểu được ⇒ dừng với mã 78 và dòng `LỖI:` nêu tên biến, tệp `.env` và cách sửa; unit có `RestartPreventExitStatus=78` nên lỗi nằm yên trong `systemctl status`. (`server/config.mjs`, `server/index.mjs`, `.env.example`, `src/site/admin.js`) | `server/deploy` (11 test: đọc khối lệnh trong README và `.env.example`, khởi động máy chủ thật bằng đúng biến môi trường của unit) | 9300164, 086a17a, d67fcb5 |
| R2 | Cao | Docker: `docker run --env-file .env` với `.env` chép từ mẫu thì container không chạy được | `.env.example` đặt `DATA_DIR=data`, đè lên `/data` của image | `.env.example` không còn đặt `DATA_DIR`; README nói rõ giữ `PORT`, `HOST`, không dùng dấu nháy trong env-file | Bước mới trong job `docker` của CI chạy đúng lệnh của README rồi kiểm `/healthz`, `/api/me` và tệp CSDL trong volume | 9300164 |
| R3 | Cao | Chạy `npm start` (không đặt `NODE_ENV`) với `.env` còn số tài khoản mẫu: mã QR vẫn chỉ tới tài khoản mẫu | Chốt chặn của đợt 1 chỉ có tác dụng khi `NODE_ENV=production` | Số tài khoản mẫu bị vô hiệu ở mọi chế độ | `server/config`, `server/deploy` | 9300164 |
| R4 | Cao | iPhone/iPad còn ở iOS 15.4–16.3 không mở được tệp PDF nào, dù đợt 1 ghi đích build là Safari 15.4 | esbuild chỉ hạ cú pháp của những gì nó đóng gói; worker của pdf.js được chép nguyên và có khối `static {}` mà Safari trước 16.4 không đọc được | Bản build cho worker đi qua esbuild với cùng đích (`scripts/build.mjs`) | `e2e/20-browser-support` (4 test: mọi script phát ra không đổi khi hạ xuống đích; mã của trang không gọi API mới hơn đích; API của thư viện và tính năng CSS mới phải nằm trong danh sách đã rà) | bd91af5 |
| R5 | Trung bình | Ô "đồng thời" của đợt 1 chỉ là thử tay (20 lệnh trừ song song, 5 lần hoàn tất một đơn) | — | Thành test, thêm giết máy chủ giữa chừng | `server/concurrency` (9 test) | 998d562 |

#### b) Lỗi mới tìm thấy ở đợt 2

| # | Mức độ | Lỗi (người dùng / người vận hành thấy gì) | Nguyên nhân | Cách sửa | Test hồi quy | Commit |
|---|---|---|---|---|---|---|
| N1 | Cao | Sau khi khôi phục bản sao lưu bằng quyền root (hoặc khi đĩa đầy): dịch vụ vẫn "chạy", `/healthz` vẫn báo tốt, nhưng mọi lần trừ trang và tạo đơn đều lỗi 500 | Tệp CSDL thuộc root nên không ghi được; không ai kiểm việc ghi | Máy chủ thử ghi khi khởi động (không ghi được thì dừng, nêu tệp, người dùng và lệnh `chown`), `/healthz` trả 503 khi không ghi được hoặc đĩa còn dưới 8 MB, một lần ghi lỗi đánh dấu ngay | `server/static`, `server/deploy` | 0364bf2, 9d33fa0 |
| N2 | Cao | Sửa tài liệu trong lúc tệp tải xuống đang được dựng và trừ trang (mạng chậm): thay đổi biến mất lặng lẽ, không nằm trong tệp, và các trang đã trả bị tính là chưa trả | Sau khi trừ trang, trình chỉnh sửa tiếp tục trên bản vừa dựng và xóa lịch sử, không kiểm tài liệu đã đổi hay chưa | Ghi dấu trạng thái trước khi dựng; nếu đã đổi thì vẫn giao tệp đã trả tiền, giữ trạng thái mới và báo rằng thay đổi sau cùng chưa nằm trong tệp (`session.changeStamp()`) | `e2e/14` (trừ trang chậm 1,5 giây, xoay trang hai lần) | 354782c |
| N3 | Cao | "Tệp không rời máy bạn": khi bật Google Analytics/AdSense, tên tệp nằm trong tiêu đề thẻ (analytics gửi tiêu đề theo mọi sự kiện), địa chỉ liên kết trong PDF và tên tệp tải về nằm đúng chỗ các thẻ này ghi nhận lượt bấm | Tiêu đề thẻ mang tên tệp; liên kết của PDF là `<a href>` thật; mỗi lần tải là một lượt bấm vào liên kết có thuộc tính `download` | Khi trang có script bên thứ ba: tiêu đề chỉ còn tên trang, liên kết của PDF không để địa chỉ trong DOM (bấm vẫn hỏi và mở), liên kết tải xuống được bấm trong shadow root đóng | `e2e/18-third-party` (ghi mọi request của một phiên: không request nào mang tên tệp, chữ trong tệp, chữ gõ vào hay liên kết; máy chủ chỉ nhận số trang, loại thao tác và mã thao tác) | e5143e0 |
| N4 | Cao | Mở rồi đóng nhiều tài liệu: bộ nhớ của thẻ tăng mãi; mỗi tệp đã đóng vẫn nằm nguyên trong bộ nhớ (tệp 20 MB mở/đóng 5 lần để lại 100 MB) cho tới khi thẻ bị hệ điều hành đóng | Ô quảng cáo của bảng thuộc tính được ghi vào một danh sách dùng chung và không bao giờ được gỡ, giữ theo cả khung xem, các trang và byte của tệp | Khung xem gỡ ô của nó khi đóng | `e2e/22` (đo bộ nhớ đệm, số nút DOM, số listener sau khi dọn rác) | 4516d08 |
| N5 | Cao | Đoán `ADMIN_TOKEN` và khóa SePay không bị giới hạn thật: sau khi bị báo 429, lần thử đúng vẫn được chấp nhận | Giới hạn đếm sau khi đã so khóa | Từ chối trước khi so khóa: 20 lần sai mã quản trị hoặc 60 lần sai khóa SePay từ một IP thì IP đó bị khóa tới hết giờ; cảnh báo khi khóa SePay ngắn hơn 16 ký tự | `server/account-admin`, `server/sepay` | dba9422, 294f1ff |
| N6 | Cao | Không dùng chuột thì không dùng được dấu, chữ ký, hình mờ, nền, đầu/chân trang, đánh số Bates, chèn trang (chỉ có trong menu), không đổi được ngôn ngữ từ menu | Mục menu không nhận focus; menu mở bằng Enter rồi không đi tiếp được | Menu đi được bằng mũi tên, Enter, Escape, Tab; menu con bằng phải/trái; bỏ `setTimeout` khi gắn bộ nghe (làm lỡ phím bấm nhanh và để lại bộ nghe thừa) | `e2e/16` | b2b48c9 |
| N7 | Trung bình | Trong trình duyệt nhúng của Zalo, Messenger, Facebook, Instagram, TikTok, LINE: tải xuống có thể bị trừ trang mà không nhận được tệp | Các trình duyệt này thường không lưu được tệp tạo trong trang | Nhận diện qua User-Agent; ghi chú ở màn hình chính và hỏi trước khi trừ trang lần đầu ("Vẫn tiếp tục" / "Hủy", kèm cách mở bằng trình duyệt thật). Chưa thử trên ứng dụng thật | `unit/inapp`, `e2e/17` (5) | 2e4aefe |
| N8 | Trung bình | Chuyển thừa tiền và khoản PayPal đang bị giữ (PENDING) không hiện ở đâu cho người quản trị | Chuyển thừa được ghi "khớp đơn"; PENDING chỉ có một dòng log | Cả hai vào "Giao dịch cần xem" kèm mã đơn và giá đơn; không đổi việc cộng trang | `server/sepay`, `server/paypal`, `e2e/11` | 0ff8ad3 |
| N9 | Trung bình | SePay được cấu hình gửi webhook kiểu form thay vì JSON: mọi giao dịch nhận 400 trong im lặng, không đơn nào được xác nhận | Thân yêu cầu không đọc được bị bỏ | Ghi một dòng vào "Giao dịch cần xem" nói phải chọn `application/json` (một dòng cho mỗi lần gửi khác nhau) | `server/sepay` | eb80619 |
| N10 | Trung bình | Với hàng nghìn đơn, đơn cũ (người mua chuyển muộn, đơn đã hết hạn) không tìm được ở trang quản trị: danh sách chỉ có 200 dòng mới nhất và không nói là đã cắt; ô tìm tài khoản không nhận mã đơn | Không có lối tìm theo mã đơn | Ô "Tìm theo mã đơn" (nhận cả nội dung chuyển khoản dán vào), tìm tài khoản bằng mã đơn, dòng "đang hiện 200 … mới nhất" | `server/admin-scale` (5, CSDL 30.000 đơn; bảng điều khiển khoảng 90 ms, mọi yêu cầu khác dưới 15 ms), `e2e/11` | 2d49371 |
| N11 | Trung bình | Mã khôi phục của người mua và token PayPal nằm nguyên văn trong nhật ký truy cập | Nhật ký ghi cả chuỗi truy vấn | Che giá trị của `ref`, `code`, `token`, `PayerID` | `server/security` | 81249ba |
| N12 | Trung bình | Gửi liên tục lệnh trừ trang bị từ chối tạo ra vô số dòng tài khoản | Tài khoản được tạo trước khi biết lệnh có hợp lệ | Chỉ tạo tài khoản khi lệnh trừ được chấp nhận | `server/usage` | fe6add5 |
| N13 | Trung bình | Tệp bị từ chối (không phải PDF, sai mật khẩu) để lại một worker chạy mãi; tệp hỏng ở trang đầu để lại một thẻ chết "0 trang"; tệp không có trang mở ra trình chỉnh sửa trống | Tác vụ nạp của pdf.js không được hủy khi lỗi; thẻ được tạo trước khi đọc trang đầu; không kiểm số trang | Hủy tác vụ nạp khi lỗi; gỡ thẻ và khung xem khi mở lỗi; từ chối tệp 0 trang với lý do | `e2e/22` | 0edd70c, b39a4ee, a5f5c04 |
| N14 | Trung bình | Lỗi của thư viện PDF hiện nguyên văn tiếng Anh ("Expected instance of n, but got instance of undefined", "unknown encryption method", "Array buffer allocation failed") | Thông báo lấy thẳng `message` của thư viện | Một câu bằng ngôn ngữ của trang trước, chi tiết kỹ thuật sau; hết bộ nhớ có câu riêng; khi không dựng được tệp tải xuống thì nói cách thử và nói rõ chưa trừ trang | `e2e/22` | 60847d5 |
| N15 | Trung bình | Bàn phím: không chuyển được giữa các tài liệu đang mở (Ctrl+Tab là của trình duyệt); hộp thoại mua không nhận focus (Enter bấm lại nút phía sau), hộp thoại không có tên, focus mất sau mỗi lệnh ribbon | Thẻ tài liệu là `div` không nhận focus; hộp thoại chỉ focus khi có ô nhập; ribbon vẽ lại sau mỗi lệnh | Dải thẻ dùng được bằng Tab, mũi tên, Enter; hộp thoại nhận focus ngay, mang tên tiêu đề, trả focus về đúng nút kể cả khi nút đã được vẽ lại | `e2e/16` | fac98ef, 2512fa2 |
| N16 | Trung bình | Trên điện thoại: nút tìm kiếm/thuộc tính/cài đặt chỉ rộng 16 px, nút đóng thẻ 20 px, "Đã mua? Nhập mã khôi phục" cao 19 px | Bị bóp trong hàng cuộn ngang; kích thước dành cho chuột | Không gì để chạm nhỏ hơn 24 px; nút của hộp thoại mua cao 44 px | `e2e/12`, `e2e/11` | d820326 |
| N17 | Thấp | Đầu trang quản trị rộng hơn màn hình 10 px ở 381–430 px (mọi iPhone hiện nay), nút Đăng xuất bị cắt | Tên trang chỉ ẩn dưới 381 px | Khoảng cách và nút gọn hơn trên điện thoại; tên trang tự co lại trước khi nút bị đẩy ra. Bản sửa đầu (fba728e) vừa khít với phông chữ của máy thử và vẫn thừa 1 px với phông của runner CI — CI đỏ ba lượt (41–43) vì đúng test này cho tới khi sửa lại | `e2e/11` (các bề rộng 320–430 px, với phông của trang và một phông rộng hơn hẳn) | fba728e, 50dc979 |
| N18 | Thấp | Tệp vừa mở không có trong Tệp → Tệp gần đây cho tới khi quay lại màn hình chính; dòng tệp gần đây không mở được bằng bàn phím | Danh sách chỉ đọc khi hiện màn hình chính | Đọc lại mỗi khi có tệp mới; dòng nhận Tab, Enter | `e2e/16` | 6db38ad |
| N19 | Thấp | Vùng tài liệu nhận focus mà không có dấu hiệu gì; trang có `/Rotate 45` xoay xong không tải xuống được | `outline: none`; pdf-lib từ chối góc không chia hết cho 90 | Viền khi tới bằng bàn phím; xoay từ 0° như cách trang được hiển thị | `e2e/16`, `e2e/22` | b733622, 15b33fe |
| N20 | Trung bình | Sau một bản build mới, trình duyệt (hoặc CDN) đã từng tải worker của pdf.js vẫn dùng bản cũ tới một năm; iPhone cũ giữ mãi bản worker mà nó không chạy được | Thư mục `/assets/pdfjs-<phiên bản>/` được phục vụ với `immutable`, nhưng từ R4 tệp worker do bản build tạo ra nên nội dung có thể đổi dưới cùng một địa chỉ | Tên tệp worker mang mã băm nội dung (`pdf.worker-xxxxxxxx.mjs`) | `e2e/20` (+1) | dd5bd86 |
| N21 | Trung bình | Đang gõ chữ vào một ô trên trang mà bấm một nút trên ribbon (xoay, tô sáng, in…), thẻ của tài liệu khác hoặc nút đóng thẻ: cú bấm đầu tiên không có tác dụng, phải bấm lần nữa | Nhấn chuột làm ô chữ mất focus ⇒ thay đổi được ghi nhận ⇒ ribbon và dải thẻ được vẽ lại, nút bị thay giữa lúc nhấn và nhả nên không có sự kiện click. Test tự động bấm tức thời nên chưa bao giờ lộ | Việc vẽ lại rơi vào lúc chuột đang nhấn thì đợi tới khi nhả (tối đa 3 giây) | `e2e/24-first-click` (3 test, nhấn giữ 90 ms như tay người) | 9be0cf9 |
| N22 | Trung bình | Đang gõ chữ mà bấm Đậm, Nghiêng hay một nút khác trong bảng thuộc tính: ô chữ vẫn mở nhưng con trỏ biến mất, các phím gõ tiếp bị mất, Backspace/Delete tác động lên tài liệu chứ không lên chữ; chạm nhanh thì thỉnh thoảng ô chữ tự đóng | Nút vừa bấm được vẽ lại cùng bảng nên focus rơi ra ngoài; phép kiểm "focus còn trong bảng thuộc tính" chạy sau khi nút đã bị thay | Áp kiểu xong thì trả focus về ô chữ (trừ khi đang gõ vào một ô của bảng); nơi focus đi tới lấy từ chính sự kiện blur | `e2e/24-first-click` "typing goes on in the text box…" | d638ba6 |
| N23 | Trung bình | Gõ cỡ chữ (hoặc số trang) vào bảng thuộc tính rồi Enter: lỗi không bắt được (`removeChild … no longer a child`), thỉnh thoảng bảng hiện lẫn dòng của hai lần vẽ | Enter áp giá trị và vẽ lại bảng; gỡ ô đang có focus khiến trình duyệt báo `change` lần nữa, giá trị được áp lần hai và bảng bị vẽ lại ngay trong lượt đang xoá nó | Ô số chỉ áp một giá trị một lần; bảng vẽ xong lượt này mới vẽ lượt kế | `e2e/24-first-click` "a size typed into the properties panel…" (5 cỡ liên tiếp; đỏ 3/3 lượt trước khi sửa) | 7e379fb |
| N24 | Cao | Gõ chữ rồi bấm Tải xuống ngay khi phông chữ còn đang tải (dòng chữ đầu tiên của phiên, mạng chậm): tệp tải về thiếu dòng vừa gõ, hiện thông báo "tải lần nữa", và số trang bị trừ cho một tệp không giống màn hình | Chữ được đo bằng phông rồi mới ghi vào tài liệu (bất đồng bộ); tệp được dựng trong khoảng đó | Tài liệu biết phần chữ còn đang ghi; mọi đường dựng tệp (`buildBytes`) và bước quyết định trừ trang của Tải xuống chờ nó | `e2e/25-text-box` "a download started right after typing…" (giữ tệp phông lại; đỏ trước khi sửa) | ce0d9c4 |
| N25 | Trung bình | Đang gõ trong ô chữ (hoặc trong ô cỡ chữ, danh sách của bảng thuộc tính) mà nhấn Ctrl+S / Ctrl+P / Ctrl+O: trình duyệt mở "lưu trang web" hoặc in màn hình thay vì tải xuống / in tài liệu | Ô chữ giữ mọi phím cho riêng nó, kể cả phím tắt của ứng dụng | Ba phím tắt về tệp đi tới ứng dụng; các ô của bảng thuộc tính dùng hàm sẵn có `keepPlainKeys` | `e2e/25-text-box` "Ctrl+S and Ctrl+P pressed while typing…" (đỏ trước khi sửa) | b930887 |
| N26 | Trung bình | Gõ chữ thuộc hệ chữ mà các phông đi kèm không có (chữ Hán, Nhật, Hàn…): trên màn hình hiện đủ, tệp tải về thiếu đúng những chữ đó, không có thông báo nào | Trình duyệt tự lấy phông của máy để hiện chữ; tệp PDF chỉ dùng phông đi kèm | Khi chữ của ô được ghi vào tài liệu, hiện cảnh báo nêu đúng các ký tự sẽ thiếu trong tệp và cách thay thế (bộ phông không đổi, xem U16) | `e2e/25-text-box` "characters that no font of the app can draw…" (đỏ trước khi sửa) | 2dc3958 |
| N27 | Trung bình | Mua trang chỉ bằng bàn phím (hoặc trình đọc màn hình): sau mỗi lần chọn gói, chọn cách trả, bấm Tiếp tục hay Quay lại, focus rơi ra khỏi hộp thoại; phải Tab lại từ đầu hộp thoại sau mỗi phím | Phần thân hộp thoại mua trang được vẽ lại ở mỗi lựa chọn, nút vừa dùng mất theo bản vẽ cũ | Focus ở lại trên nút tương ứng của bản vẽ mới (gói, cách trả), hoặc chuyển tới nút chính của bước mới | `e2e/16-accessibility` "keyboard only: buying pages keeps the focus…" (đỏ trước khi sửa) | 9b0ba8e |
| N28 | Cao | Bấm đúp nút "Mua thêm" (hoặc ô số trang còn lại): hộp thoại mua trang nháy lên rồi biến mất; với người có thói quen bấm đúp mọi nút thì nút mua không dùng được | Cú bấm thứ hai của bấm đúp rơi vào vùng nền bên cạnh hộp thoại vừa mở, mà bấm vào nền thì đóng hộp thoại | Hộp thoại bỏ qua cú bấm vào nền nếu đó là cú thứ hai của bấm đúp hoặc tới trong 0,4 giây sau khi mở | `e2e/26-double-click` "a double click on \"Buy more\"…" (nhấn 90 ms, cách 120 ms; kèm: bấm đúp nút trả tiền chỉ tạo một đơn) | 4ed2d8d |
| N29 | Thấp | Bấm đúp Tải xuống, hoặc "sang văn bản / HTML / Word": cùng một tệp được tải về hai lần (trang chỉ bị trừ một lần) | Với tài liệu nhỏ, lượt xuất xong trước khi cú bấm thứ hai tới nên nó chạy lại | Các nút giao tệp ngay bỏ qua cú bấm thứ hai của bấm đúp; chủ động bấm lại thì vẫn tải lại | `e2e/26-double-click` "…hands over one file" | 15d3ff6 |
| N30 | Trung bình | Bấm đúp nút đóng của một thẻ tài liệu: tài liệu kế bên cũng bị đóng theo (không hỏi nếu nó không có thay đổi chưa lưu) | Thẻ kế trượt vào dưới con trỏ sau cú bấm đầu, cú thứ hai đóng luôn nó | Nút đóng thẻ bỏ qua cú bấm thứ hai của bấm đúp | `e2e/26-double-click` "…closes that document only" | f11eb50 |
| N31 | Trung bình | Bấm đúp một công cụ (Thêm chữ, Tô sáng, Bàn tay…): công cụ bật rồi tắt ngay, bấm lên trang không có gì xảy ra | Nút công cụ là nút bật/tắt, hai cú bấm làm cả hai việc | Nút công cụ bỏ qua cú bấm thứ hai của bấm đúp (bấm một lần vào công cụ đang bật vẫn tắt nó) | `e2e/26-double-click` "a double click on a tool switches the tool on" | d9cf375 |
| N32 | Trung bình | Trên điện thoại (và cửa sổ hẹp), ribbon dài hơn màn hình và phải vuốt ngang: chạm một nút ở phần đã vuốt tới thì cả dải nút nhảy đi chỗ khác; công cụ vừa chạm trượt khỏi ngón tay, chạm lần nữa trúng lệnh khác | Ribbon được vẽ lại sau mỗi lệnh; gỡ nút đang có focus khiến trình duyệt dàn trang khi dải nút mới còn một nửa (vị trí cuộn bị cắt), rồi việc trả focus lại cuộn nút mới ra giữa | Ribbon và dải thẻ giữ nguyên vị trí cuộn qua mỗi lần vẽ lại; trả focus không kèm cuộn (kể cả khi hộp thoại, menu đóng) | `e2e/12-mobile` "a tap on a ribbon button that is cut by the edge…" (chạm thật 70 ms; đỏ trước khi sửa: 506 px thành 308) | ece5305 |
| N33 | Cao | Hình vẽ, ô chữ, ảnh, con dấu, chữ ký đã đặt lên trang không kéo đi được và không đổi cỡ được, bằng chuột lẫn bằng ngón tay: đối tượng nhích một bước rồi đứng yên. Bấm nhanh (chạm touchpad) vào một đối tượng còn làm nó hiện lệch vài điểm ảnh so với vị trí thật | Trang được vẽ lại ở mỗi bước kéo; hộp chọn đang bị nhấn mất theo bản vẽ cũ, mà việc kéo lại nghe sự kiện trên chính hộp đó và giao con trỏ cho nó giữ: trình duyệt thả con trỏ khi phần tử giữ nó rời trang (Chrome 153; có từ trước đợt 1). Test cũ chỉ kéo chú thích có sẵn của tệp, đường duy nhất không vẽ lại trang | Lớp của trang giữ con trỏ, chuyển động được nghe trên cửa sổ; không bắt đầu kéo sau khi đã nhả; chuột quay lại mà không nhấn nút thì kết thúc kéo | `e2e/27-move-resize` (vẽ hình, kéo, kéo góc, hoàn tác; ô chữ; bấm nhanh rồi di chuột), `e2e/12-mobile` "a finger moves an object…" — đều đỏ trước khi sửa | ae2943c |
| N34 | Thấp | Trên trang đang hiển thị xoay 90°/180°, phím mũi tên đẩy đối tượng đang chọn sai hướng (phải thành xuống, xuống thành trái; 180° thì ngược hẳn) | Bước dịch tính theo trục của trang chứ không theo màn hình | Lấy bước trên màn hình rồi đổi sang toạ độ trang | `e2e/27-move-resize` "the arrow keys move a selected object…" (0, 90, 180, 270°) | 492b678 |
| N35 | Trung bình | Màn hình chạm: phải chạm trúng trong 5 px mới chọn được một đường kẻ hay viền của hình rỗng; một dòng chữ (cao chừng 8 px khi trang vừa bề ngang điện thoại) phải chạm đúng lên nó | Vùng bắt trúng làm theo chuột | Con trỏ không chính xác: dải bắt đường/viền rộng 24 px; dòng chữ, ảnh và vùng kéo nới thêm 8 px mỗi phía | `e2e/12-mobile` "a finger that lands a little beside…" | a445569 |
| N36 | Cao | Điện thoại, máy tính bảng: các công cụ tô sáng, gạch chân, gạch ngang, gạch lượn sóng, che chữ không làm gì cả | Chữ được đánh dấu bằng cách bôi chọn; ngón tay kéo trên chữ thì trình duyệt coi là cuộn và huỷ cử chỉ, còn giữ lâu tạo vùng chọn mà công cụ không hề nhận (nó chờ sự kiện nhả chuột) | Có công cụ đánh dấu thì ngón tay (hoặc bút) đặt xuống chữ sẽ đánh dấu phần nó kéo qua, có xem trước; đặt xuống chỗ không có chữ vẫn cuộn trang; với chuột không đổi | `e2e/12-mobile` "with the highlight tool a finger dragged over text marks it…" | aec8f7e |
| N37 | Trung bình | Bấm chuột phải lên một đối tượng ĐÃ chọn (thứ tự quen tay: chọn rồi chuột phải) hiện menu của trang thay vì menu của đối tượng: "Xóa trang" nằm đúng chỗ "Xóa", bấm nhầm là mất cả trang | Hộp chọn mở menu đối tượng, rồi sự kiện đi tiếp tới khung tài liệu và menu trang đè lên | Trên hộp chọn chỉ còn menu của đối tượng | `e2e/27-move-resize` "a right click on an object that is selected…" | d1db354 |
| N38 | Trung bình | Màn hình chạm: tay nắm đổi cỡ (18 px) nằm đè lên các góc của đối tượng đang chọn; với một dòng chữ nhỏ chúng che kín cả dòng: định kéo chữ đi hoặc chạm đúp để sửa thì thành đổi cỡ | Tay nắm đặt giữa góc, lớn hơn chính dòng chữ | Con trỏ không chính xác: tay nắm nằm ngoài hộp chọn, vùng nhận ngón tay 24 px, phần nhìn thấy là một chấm nhỏ | `e2e/12-mobile` "the handles of a selected line of text leave the text to the finger…" | 31c7054 |
| N39 | Trung bình | Trên điện thoại, khung ký tên rộng 520 px bất kể màn hình: một phần ba bên phải nằm ngoài hộp thoại, bị cắt; nét vẽ lệch khỏi ngón tay | Bề rộng cố định | Khung rộng vừa hộp thoại, nét vẽ được co theo khung; nét bị trình duyệt hủy giữa chừng không để khung "đang vẽ" mãi | `e2e/12-mobile` (khung nằm trong hộp thoại, nét từ 20 % tới 80 % bề rộng để mực đúng chỗ, xác nhận và đặt chữ ký bằng chạm; đỏ trước khi sửa: khung 520 px trong hộp thoại 374 px) | f74c723 |
| N40 | Trung bình | Đang gõ trong ô chữ mà phóng to/thu nhỏ (chụm hai ngón, Ctrl + lăn chuột, xoay điện thoại): ô chữ đứng nguyên chỗ cũ và cỡ cũ trong khi trang lớn lên dưới nó, chữ đang gõ nằm sai chỗ, sai cỡ cho tới khi đóng ô. Với mức thu phóng ban đầu của điện thoại chữ chỉ cao khoảng 7 px nên phóng to khi gõ là việc làm đầu tiên | Ô chữ chỉ được đặt chỗ khi mở | Đặt lại ô chữ mỗi khi trang của nó được vẽ lại | `e2e/25-text-box` (gõ, Ctrl + lăn: ô ở đúng chỗ trên trang, chữ lớn theo trang, gõ tiếp được, lưu đủ; đỏ trước khi sửa) | 6593ca2 |
| N41 | Trung bình | Dùng "Che trắng" để giấu số điện thoại, số tài khoản… rồi gửi tệp: chữ bên dưới vẫn nằm trong tệp, ai nhận cũng tìm và sao chép được, mà giao diện không nói gì | Che trắng chỉ vẽ một ô trắng (đúng chức năng), nhưng người dùng thường tưởng là xóa | Lần đầu một ô che trắng phủ lên chữ trong một tài liệu, hiện thông báo: chữ vẫn còn trong tệp, muốn xóa hẳn thì dùng Bảo vệ → Đánh dấu biên tập → Áp dụng biên tập. Không đổi chức năng che trắng | `e2e/28-more-tools` (ô trên vùng trống: không báo; trên dòng chữ: báo một lần; tệp tải về vẫn có chữ đó; biên tập thì chữ mất khỏi tệp) | 663a0ba |
| N42 | Thấp | Tải xuống trên mạng chậm, trong lúc chờ máy chủ trừ trang thì vẽ tay (hoặc kéo khung, bôi chọn chữ) và nhả sau khi tệp đã về: nét vẽ biến mất lặng lẽ, không có trong tệp lẫn trên màn hình. Tài liệu càng nhiều trang khoảng này càng dài (đọc lại tệp 1.500 trang mất khoảng 0,5 giây) | Sau khi giao tệp, trình chỉnh sửa đọc lại tệp vừa dựng rồi thay toàn bộ trạng thái mà không kiểm tài liệu có đổi trong lúc đọc hay không (quy tắc `changeStamp()` của N2 chỉ được kiểm trước khi giao tệp) | Trước khi thay trạng thái: chờ mọi nút chuột/ngón tay/bút được nhả, ghi nốt ô chữ đang mở, rồi so `changeStamp()`; đã đổi thì giữ trạng thái mới (như N2: báo thay đổi sau cùng chưa nằm trong tệp) | `e2e/14` "a stroke drawn while the pages are charged and ended after the file arrived is kept" (đỏ trước khi sửa: không còn nét nào) | 6fc95df |
| N43 | Thấp | Chuyển giữa các thẻ của ribbon (Trang chủ → Chỉnh sửa → Bảo vệ…): cả tài liệu nhảy xuống rồi lên 12–13 px. Đo vị trí rồi đổi công cụ là bôi/kéo trượt khỏi dòng chữ (lộ ra khi test biên tập chữ không đánh dấu được gì) | Ribbon cao theo nút cao nhất: "Đầu/chân trang" xuống hai dòng cộng mũi tên menu; cửa sổ hẹp hơn thì nút co lại và nhãn xuống ba dòng | Mọi nút cao bằng nút có nhãn hai dòng; nhãn tối đa hai dòng, nút có menu một dòng (nhãn đầy đủ ở chú thích) | `e2e/28-more-tools` "going from one tab of the ribbon to another…" (mọi thẻ, tiếng Việt và tiếng Anh, 1400/1100/900/700 px; đỏ trước khi sửa: 123 so với 111 px) | 400ac5e |
| N44 | Thấp | Gõ bằng bộ gõ có "soạn chữ" (Telex của macOS, bàn phím Trung/Nhật/Hàn): Enter dùng để chốt từ cuối trong ô "Tải xuống với tên khác" tải tệp đi ngay (và trừ trang); Escape để bỏ từ đang soạn đóng luôn ô chữ trên trang hay ghi chú | Phím được xử lý như lệnh cả khi bộ gõ đang soạn chữ (`isComposing`) | Phím trong lúc soạn chữ để lại cho bộ gõ: hộp thoại, ô chữ, ghi chú, ô tìm kiếm (`composing()`) | `e2e/25-text-box` "Enter and Escape that accept or drop a word of an input method…" (soạn chữ qua CDP `Input.imeSetComposition`; đỏ khi bỏ phép kiểm) | a0f7703 |
| N45 | Cao | Mất mạng đúng lúc gõ dòng chữ đầu tiên của lượt truy cập (điện thoại qua hầm, mạng chập chờn): đóng ô chữ là chữ vừa gõ biến mất, không có thông báo nào; từ đó không ô chữ nào dùng được nữa trong lượt truy cập đó dù mạng đã có lại | Phông chữ được tải lần đầu khi cần; đo chữ lỗi thì bỏ luôn việc ghi chữ, và lần tải lỗi được giữ lại như kết quả cuối cùng | Chữ được ghi đúng như đã gõ, tạm hiện bằng phông của trình duyệt, kèm thông báo không tải được phông và chữ vẫn được giữ; lần tải lỗi không được giữ, lần sau tải lại | `e2e/25-text-box` "text typed while the fonts cannot be fetched…" (đỏ trước khi sửa) | fe0412f |

#### c) Lỗi do chính đợt 2 gây ra, tự bắt và sửa trong đợt

| # | Mức độ | Lỗi | Nguyên nhân | Cách sửa | Test hồi quy | Commit |
|---|---|---|---|---|---|---|
| S1 | Cao | Đóng một thẻ khi tài liệu của nó còn đang mở (tệp lớn mở vài giây): thẻ cuối cùng của dải thẻ biến mất theo — màn hình chính, hoặc một tài liệu khác cùng những gì đang sửa trong đó; kèm thông báo "không thể mở" cho tệp vừa tự đóng | Phần dọn dẹp thêm ở N13 (b39a4ee) tìm lại thẻ trong danh sách, không thấy (người dùng đã đóng) và gỡ nhầm phần tử cuối. Có trên nhánh khoảng ba giờ | Nhận ra thẻ đã được đóng và dừng yên lặng | `e2e/22` (đóng ngay khi thẻ vừa hiện, khi các trang vừa dàn xong, khi trang đầu vừa vẽ; tài liệu khác và thay đổi của nó còn nguyên) | bbed35c |
| S2 | Cao | Đặt Caddy trên cùng máy mà để `TRUST_PROXY=0` (giá trị có sẵn trong `.env.example`): bất kỳ ai gửi 60 webhook sai khóa trong một giờ là SePay thật bị từ chối (429) suốt giờ đó, không đơn chuyển khoản nào được tự xác nhận; 20 lần gõ sai mã quản trị của bất kỳ ai là chủ dự án bị khóa khỏi `/admin/`. Dấu hiệu duy nhất là một dòng tiếng Anh trong nhật ký | Bản sửa N5 (dba9422) từ chối mọi khóa, kể cả khóa đúng, khi một địa chỉ đã sai quá giới hạn; mọi yêu cầu đi qua proxy cục bộ lại mang cùng địa chỉ 127.0.0.1. Trước N5 khóa đúng vẫn được nhận nên không ai bị khóa oan. Có trên nhánh khoảng 12 giờ | Kết nối từ chính máy và có `X-Forwarded-For` thì việc đếm khóa sai tính theo địa chỉ proxy ghi cuối (khách không tự viết được mục này); tình trạng thiếu `TRUST_PROXY` được báo bằng tiếng Việt trong nhật ký và ô đỏ ở `/admin/` | `server/sepay` "behind a proxy on the same machine without TRUST_PROXY…" (đỏ trước khi sửa: SePay nhận 429) | 232c9f4 |

Bài học được ghi vào sổ tay: mã dọn dẹp chạy sau một `await` phải kiểm lại đối tượng còn đó hay không, và bản sửa "dọn khi lỗi" phải được thử với cả trường hợp người dùng tự hủy. Một chốt "từ chối cả khóa đúng khi đã sai quá nhiều" phải được thử với địa chỉ mà máy chủ thật nhìn thấy sau proxy (S2), không chỉ với `TRUST_PROXY=1` của test.

#### d) Hạ tầng test

| # | Lỗi | Cách sửa | Commit |
|---|---|---|---|
| T1 | Test in đi tiếp ngay khi hộp thoại đóng (và chờ một lớp CSS không tồn tại): khi máy bận, test kế tiếp bấm vào lớp phủ "đang chuẩn bị" | Đếm lần gọi `window.print` và chờ vùng in trống | 17e8568 |
| T2 | Test sitemap tìm chuỗi "404" trong cả sitemap, nơi mọi dòng mang cổng của máy chủ thử: đỏ khi cổng ngẫu nhiên chứa "404" (khoảng 1/150 lượt) | Chỉ xét đường dẫn của các địa chỉ | 68e3584 |
| T3 | Test trang quản trị 30.000 đơn chờ dòng ghi chú của khung đang bị thay (đỏ một lần trong lượt chạy đầy đủ) | Chờ đúng khung vừa chọn | 50dc979 |
| T4 | Test triển khai đọc cảnh báo khởi động của máy chủ con trước khi chúng tới nơi (dòng địa chỉ in trước, cảnh báo in sau trên luồng khác): đỏ khoảng 1/20 lượt | Chờ tới khi máy chủ trả lời và cả hai luồng thôi tăng; lấy mã thoát ở sự kiện `close` | 2f86305 |
| T5 | Bước cài gói của CI hỏng vì runner là bản Ubuntu mới hơn máy thử (gói `webkit2gtk-driver` nay tên `webkitgtk-webdriver`): hai lượt đỏ trước khi chạy test nào | Thử cả hai tên; không cài được thì test WebKit tự bỏ qua và nói rõ | b18366e |
| T6 | Test "cú bấm đầu tiên" lấy vị trí nút ribbon qua một handle; ribbon vừa được vẽ lại nên thỉnh thoảng handle thuộc về ribbon cũ (đỏ khoảng 1/3 lượt ở bản đầu, 1 lần trong lượt chạy bốn tệp ở test cuối) | Đọc vị trí ngay trong trang, trong một lần gọi | d638ba6, 3ca0ff9 |
| T7 | Test WebKit: lệnh bấm của WebDriver gồm hai bước (tìm, rồi bấm); ribbon được vẽ lại giữa hai bước thì lỗi "stale element reference" (2 test đỏ trong một lượt chạy đầy đủ tại máy, CI cùng commit xanh) | Tìm lại phần tử rồi bấm, tối đa 2 lần, có in cảnh báo (đã thấy 1 lần trong 4 lượt chạy tệp) | 2265988 |

### Kiểm thử đột biến (hướng A)

| Phía | Số đột biến | Kết quả |
|---|---|---|
| Máy chủ: đảo điều kiện ở các chốt trừ trang, khớp số tiền, khớp đơn, chữ ký webhook, giới hạn tần suất, quyền quản trị | 53 + 15 | Mọi đột biến đều làm ít nhất một test đỏ hoặc là tương đương; các test còn thiếu được thêm trong d1472a1 |
| Trình duyệt, các chốt tương tác mới của đợt 2 (phiên tiếp nối): `holdRedraws`, `secondClick`, chặn bấm nền hộp thoại, `settled`, `refocus(still)`, `keepFocus` của hộp thoại mua, `pointersReleased`, `changeStamp` khi đọc lại tệp và khi giao tệp, `keepPlainKeys`, phím tắt tệp trong ô chữ, thông báo che trắng | 12 | 9 đỏ; 2 tương đương (`changeStamp` khi giao tệp nay được kiểm lại lúc đọc lại tệp; `keepPlainKeys` trùng với phép kiểm "đang ở ô nhập" của `onKey`); 1 sống sót: phần "không cuộn" của việc trả focus cho dải nút (N32) — Chromium không cuộn nút đã hiện, chỉ lệch vài điểm ảnh với nút bị cắt ở mép, không thêm test |
| Trình duyệt: bỏ `ticket.commit()` ở từng đường xuất (tải xuống, tải với tên khác, ảnh, văn bản, Word, HTML, in, nén, trích một tệp, trích tệp riêng, tách), coi tài liệu mới là chưa đổi, khóa trang theo trang gốc, bỏ kiểm mất mạng… | 26 | 16 đỏ sẵn bởi e2e, 2 đỏ bởi unit `billing-client`; **7 sống sót** (Word, nén, hai kiểu trích trang, ảnh→PDF không coi là mới, làm phẳng không đánh dấu đã sửa, tải miễn phí đánh dấu mọi trang đã trả) ⇒ `e2e/21-export-gates` (6 test) làm đỏ cả 7; 1 tương đương |

`e2e/21` chạy từng đường xuất trong lúc máy chủ từ chối mọi lệnh trừ: không tệp nào được tải, không lệnh in nào chạy, vùng in không nhận gì; rồi cho trừ: mỗi đường giao tệp và tính đúng số trang chưa trả.

### Đã kiểm, không cần sửa (nay có test canh giữ)

- **PDF tấn công trang** (C2): chuỗi mang mã HTML ở mọi chỗ PDF có chữ (tên tệp, tiêu đề, tác giả, dấu trang, chữ, ghi chú, tên/giá trị ô biểu mẫu, tệp đính kèm), hành động JavaScript, liên kết `javascript:`/`data:`/`vbscript:`/`file:`: không gì chạy, không liên kết xấu nào bấm được, kể cả khi trang không có CSP chặt vì bật quảng cáo (`e2e/19`, 2 test).
- **Đầu vào thù địch cho máy chủ** (C6): chèn SQL, JSON lạ, khóa `__proto__`, đường dẫn `..`, chuyển hướng mở, chèn header (`server/hostile-input`, 8 test).
- **Mất mạng** khi chuyển HTML/Word/văn bản (B): bị từ chối, có mạng lại chỉ trừ một lần (`e2e/13`).
- **Hai ngôn ngữ** (C10): mọi khóa có ở cả hai, cùng tham số (`unit/locales`, 5 test).
- **Tệp hỏng/lạ/lớn** (C4): 9 tệp không phải PDF bị từ chối có lý do; 25 tệp hỏng mà pdf.js còn đọc được (xref sai, rác trước đầu tệp, trang web dính sau cuối tệp, trang 200.000 inch, hộp trang lộn ngược, bộ lọc lạ, mảng lồng 200.000 tầng, ảnh khai 60.000 × 60.000 điểm…) mở, vẽ trên canvas không quá 4096 px, xoay và tải xuống được; 1.500 trang mở trong khoảng 1 giây và tải trong 1,5 giây; bản quét 112 MB chọn bằng hộp chọn tệp mở, sửa và tải về nguyên vẹn (thử tay tới 576 MB trên máy tính).
- **Phóng to 200 %** (C10): không trang nào phải cuộn ngang; trình chỉnh sửa và hộp thoại mua vẫn dùng được (`e2e/16`, 2 test).
- **Bấm nhanh nhiều nút khác nhau** (phiên tiếp nối): 60 cú nhấn 90 ms cách nhau 30 ms trên xoay trái/phải, hoàn tác, làm lại, thu phóng, công cụ, 5 hạt giống: góc xoay khớp mô hình từng cú bấm, hoàn tác hết về trạng thái đầu, không lỗi. Chuột phải/giữa không khởi động công cụ vẽ.
- **Gõ tiếng Việt bằng bộ gõ soạn chữ** (Telex qua CDP, máy tính và điện thoại giả lập): ô chữ trên trang, ghi chú, ô tìm kiếm, tệp tải về đều đúng chữ.
- **Bôi chọn chữ ngay sau khi tải xuống** (sau che trắng, vẽ hình, xoay trang): được, không cần chờ; lỗi lộ ra ở test là ribbon nhảy (N43).
- **Nâng cấp** từ CSDL của bản `b64bd33`: số dư giữ nguyên, lệnh trừ gửi lại không bị tính hai lần, đơn đang chờ được thanh toán một lần.

### Phát hiện chưa sửa, và vì sao

| # | Phát hiện | Vì sao chưa sửa / đề xuất |
|---|---|---|
| U1 | Repo GitHub đang riêng tư và nhánh mặc định vẫn là `ccr-27255c8e-9intxm` (bản trước đợt 1). `git clone` theo hướng dẫn 15 bước sẽ đòi đăng nhập và lấy mã cũ | Không được đổi visibility hay nhánh mặc định. Chủ dự án cần: gộp `ccr-fb72b1a3-sbp81b` vào nhánh sẽ triển khai (hoặc đổi nhánh mặc định) và dùng token chỉ-đọc (deploy key) khi clone |
| U2 | PayPal đã thu tiền nhưng máy chủ dừng trước khi ghi nhận: trang chỉ được cộng khi người mua tải lại trang quay về; không có bước đối soát | Cần webhook `PAYMENT.CAPTURE.COMPLETED` hoặc tác vụ đối soát: là tính năng mới. Hiện xử lý tay được: tìm đơn theo mã, "Xác nhận đã nhận tiền" |
| U3 | Trang kết quả cho người mua khi PayPal giữ tiền (PENDING) vẫn ghi "chưa được xác nhận", không nói là đang chờ PayPal xét | Câu chữ cho người mua thuộc chính sách thanh toán; nay quản trị viên đã thấy ca này (N8) |
| U4 | Trang đã trả chỉ được nhớ trong lần mở tài liệu đó. Đóng tệp, hôm sau mở lại bản đã tải và sửa một chữ ⇒ mọi trang của tệp bị tính lại, trong khi trang bảng giá ghi "Tải lại cùng tài liệu không bị tính lần nữa" | Quy tắc tính tiền là quyết định kinh doanh. Đề xuất câu chữ ở mục dưới; nếu muốn đổi quy tắc thì cần nhận diện tệp do chính trang này xuất ra |
| U5 | "Giao dịch cần xem" không có cách đánh dấu đã xử lý: số đếm trên bảng điều khiển chỉ tăng, dễ thành quen mắt | Là tính năng mới (trạng thái "đã xử lý" + ghi chú). Đề xuất làm trước khi có nhiều giao dịch |
| U6 | `git pull` khi cập nhật sẽ dừng nếu người vận hành đã sửa tệp được theo dõi, mà README bảo rà soát chính sách bảo mật trong `src/site/content.mjs` | Cần tách văn bản pháp lý ra tệp ngoài repo hoặc biến môi trường: thay đổi cấu trúc, để chủ dự án quyết. Tạm thời: `git stash` trước khi pull, `git stash pop` sau |
| U7 | Cập nhật làm trang ngừng khoảng một phút (dừng dịch vụ rồi mới build) | Build trong lúc dịch vụ còn chạy sẽ xóa `dist/` đang được phục vụ. Muốn không ngừng phải build ra thư mục khác rồi đổi: thay đổi quy trình, chưa làm |
| U8 | Script quảng cáo/analytics chạy ngay trong trang chỉnh sửa nên về kỹ thuật vẫn đọc được những gì đang hiển thị (lớp chữ của trang PDF). Đợt này chỉ đóng các kênh mà thẻ gửi mặc định (tiêu đề, địa chỉ, liên kết, tệp tải về) | Chặt hẳn thì không tải script bên thứ ba trong `/app/` (mất quảng cáo trong trình chỉnh sửa): quyết định kinh doanh. Nên nêu trong chính sách bảo mật (câu đề xuất bên dưới) |
| U9 | SePay khuyến nghị thêm danh sách IP được phép gọi webhook | Danh sách IP đổi theo thời gian và không đọc được tài liệu gốc từ máy thử; khóa API và chữ ký HMAC đã được kiểm |
| U10 | Trang có 50.000 lệnh đồ họa lồng nhau không đóng: pdf.js vẽ mất khoảng một phút (thời gian tăng theo bình phương) | Giới hạn của thư viện; thẻ vẫn phản hồi, đóng tài liệu thì dừng (có test) |
| U11 | Tệp trên 100 MB cần bộ nhớ gấp khoảng 7 lần kích thước tệp lúc tải xuống: máy tính chịu được (thử tới 576 MB), điện thoại nhiều khả năng không | Chưa có máy thật để đo; khi hết bộ nhớ nay có thông báo rõ (N14). Có thể thêm cảnh báo theo kích thước tệp trên điện thoại |
| U12 | Còn lại về bàn phím: tạo chú thích, vẽ, đặt chữ ký lên trang cần kéo thả bằng chuột hoặc ngón tay; không có cách bằng phím | Cần thiết kế lại công cụ; ngoài phạm vi sửa lỗi |
| U13 | Phóng to 400 % (320 × 256): không tràn, nhưng vùng tài liệu chỉ còn cao 63 px | Bố cục thanh công cụ cố định; cần chế độ thu gọn riêng |
| U14 | Bấm rất nhanh qua hai thẻ ở trang quản trị: hai lượt vẽ chồng nhau, lượt về sau thắng | Chỉ ảnh hưởng hiển thị của quản trị viên, bấm "Làm mới" là hết |
| U15 | Các đề xuất của đợt 1 vẫn chờ chủ dự án: giới hạn trang miễn phí theo IP mặc định 100/ngày; chuyển thiếu rồi bù không tự cộng dồn; tìm kiếm không dấu | Quyết định kinh doanh |
| U17 | iOS Safari hỏi "Tải xuống?" trước khi lưu tệp; địa chỉ blob của tệp bị thu hồi sau 60 giây (`downloadBytes`), nên người để hộp hỏi đó quá một phút có thể nhận lỗi tải | Không có iPhone thật để biết Safari đọc blob lúc hỏi hay lúc bấm. Nếu thấy trên máy thật: giữ địa chỉ lâu hơn (đổi lại là giữ byte của tệp trong bộ nhớ lâu hơn) |
| U16 | Chữ Hán, Nhật, Hàn… vẫn không xuất được ra tệp (nay có cảnh báo ngay khi gõ xong, xem N26) | Muốn xuất được phải đóng kèm thêm phông (mỗi bộ chữ CJK 10–20 MB) hoặc cho dùng phông trên máy người dùng: quyết định về dung lượng tải và giấy phép phông, để chủ dự án chọn |

### Chưa kiểm được ở môi trường này

- **Engine khác Chromium (C9)**: kiểm được một phần. WebKitGTK 2.52.6 của Ubuntu (engine của Safari, bản hiện hành) cài bằng apt và lái qua WebDriver chạy được các luồng chính: mở tệp bằng ô chọn tệp, vẽ trang và lớp chữ, tải xuống có trừ trang, chuyển văn bản/HTML/Word/ảnh, nén, in, hộp thoại mua, ảnh có EXIF xoay thành trang đứng, chuyển tệp từ trang chủ sang trình chỉnh sửa trong cửa sổ riêng tư (WebKit không lưu được tệp vào IndexedDB ở chế độ này: trình chỉnh sửa báo và đề nghị chọn lại, đúng như thiết kế) — `e2e/23-webkit` (5 test, chạy trên CI). **Chưa kiểm**: Safari thật trên macOS/iOS (nhất là iOS 15–16 cũ: chỉ có kiểm tĩnh bản build ở `e2e/20`), Firefox (không tải được về máy thử), và toàn bộ 190 test còn lại trên engine khác (chúng dùng Playwright với Chromium; không được cài thêm trình duyệt cho Playwright).
- **Trình duyệt nhúng thật** (Zalo, Messenger, Facebook, TikTok): chỉ giả lập User-Agent trên Chromium. Chưa biết ứng dụng nào thật sự chặn tải tệp; cảnh báo được hiện cho tất cả.
- **Thanh toán thật** SePay/PayPal (kể cả sandbox) và **tài liệu chính thức**: `docs.sepay.vn`, `developer.sepay.vn`, `developer.paypal.com` nằm ngoài mạng được phép của máy thử. Đối chiếu qua kết quả tìm kiếm web: SePay khớp ở tiêu đề `Authorization: Apikey …`, chữ ký HMAC trên `timestamp.body` trong 5 phút, trả lời `{"success": true}`, gửi lại tới 8 lần trong khoảng 33 phút khi không nhận 2xx, chống trùng theo `id`; PayPal khớp ở điểm cuối capture, trạng thái `COMPLETED`, mã capture trong `payments`, `Prefer: return=representation`. Chưa xác nhận được: `custom_id` trong trả lời capture, lỗi `ORDER_ALREADY_CAPTURED`, liên kết `payer-action`, tiêu đề `PayPal-Request-Id`.
- **Lệnh cài Node.js** của hướng dẫn (`deb.nodesource.com`) bị proxy chặn; diễn tập dùng Node 22 có sẵn.
- **Tên miền và chứng chỉ thật** (Let's Encrypt): Caddy chạy với `tls internal` và tên miền ghi trong `/etc/hosts`.
- **Google Analytics / AdSense thật**: thay bằng thẻ giả; chưa biết hết những gì thẻ thật đọc (xem U8).
- **Điện thoại thật, trình đọc màn hình thật, máy in thật**: chỉ kiểm vai trò, tên, thứ tự focus, kích thước bằng số trên Chromium.
- **Dựng image Docker đầy đủ trên máy thử** (bước `npm ci` không qua được proxy); CI dựng và chạy image thật.

### Câu chữ đề xuất cho văn bản pháp lý và bảng giá (chưa sửa trên trang)

Mỗi dòng: vị trí → câu hiện có → hành vi thật → câu đề xuất. Bản tiếng Anh đổi tương ứng.

1. **Chính sách bảo mật → "Tệp của bạn", đoạn 2.** Hiện: *"Nếu bạn bật tùy chọn "Ghi nhớ các tệp gần đây", bản sao tệp được lưu…"*. Thật: tùy chọn bật sẵn. Đề xuất: *"Để bạn mở lại nhanh, trình chỉnh sửa giữ bản sao các tệp gần đây trong bộ nhớ của trình duyệt (IndexedDB) trên chính thiết bị đó; bản sao không được gửi đi đâu. Bạn có thể tắt việc này trong Cài đặt (nên tắt khi dùng máy chung) và xóa danh sách bất cứ lúc nào."* (hoặc đổi mặc định thành tắt và giữ câu cũ).
2. **Chính sách bảo mật → "Dữ liệu chúng tôi lưu", đoạn về đơn hàng.** Hiện: *"Thông tin đơn hàng: gói đã mua, số tiền, phương thức và mã giao dịch."* Thật: máy chủ lưu thêm nội dung chuyển khoản do ngân hàng gửi (thường có tên người chuyển) và toàn bộ thông báo của SePay; với PayPal lưu toàn bộ trả lời thu tiền (có tên, email và mã người trả). Đề xuất: *"Thông tin đơn hàng: gói đã mua, số tiền, phương thức, mã giao dịch và thông báo thanh toán do ngân hàng hoặc PayPal gửi cho chúng tôi (với chuyển khoản là nội dung chuyển khoản, thường có tên người chuyển; với PayPal là tên và email tài khoản PayPal). Chúng tôi không nhận thông tin thẻ."*
3. **Chính sách bảo mật → "Dữ liệu chúng tôi lưu".** Thiếu: máy chủ lưu chuỗi nhận dạng trình duyệt (User-Agent, tối đa 200 ký tự) của mỗi tài khoản và thời điểm hoạt động gần nhất; nhật ký máy chủ ghi dòng yêu cầu (không có nội dung tệp). Đề xuất thêm: *"Loại trình duyệt (chuỗi User-Agent) và thời điểm hoạt động gần nhất của trình duyệt này."*
4. **Chính sách bảo mật → thêm mục "Thống kê truy cập"** (chỉ khi đặt `GA_MEASUREMENT_ID`). Hiện: không nhắc. Đề xuất: *"Chúng tôi dùng Google Analytics để đếm lượt truy cập. Google nhận địa chỉ trang, tiêu đề trang, loại thiết bị và địa chỉ IP của bạn. Tên tệp, nội dung tệp và các liên kết trong tệp không nằm trong những thông tin này."*
5. **Chính sách bảo mật → "Quảng cáo và cookie".** Thêm (xem U8): *"Mã của các nhà cung cấp quảng cáo chạy trên cả trang chỉnh sửa. Chúng tôi không đưa tên tệp, nội dung tệp hay liên kết trong tệp vào địa chỉ, tiêu đề trang hoặc các liên kết mà mã này ghi nhận."*
6. **Chính sách bảo mật → "Thời gian lưu trữ".** Hiện: *"…được xóa sau khoảng 13 tháng không hoạt động."* Thật: 400 ngày, chỉ với trình duyệt chưa từng mua và không còn trang mua; số trang miễn phí đã cấp theo IP giữ 7 ngày. Câu hiện có là đúng; có thể thêm *"Bản ghi giới hạn theo địa chỉ IP (đã mã hóa) được xóa sau 7 ngày."*
7. **Điều khoản → "Trang miễn phí và gói trang", đoạn 1.** Hiện: *"Mỗi trình duyệt được dùng một số trang miễn phí…"*. Thật: còn một giới hạn theo ngày cho mỗi địa chỉ mạng (mặc định 20 lần số trang miễn phí). Đề xuất thêm: *"Số trang miễn phí còn được giới hạn theo ngày cho mỗi địa chỉ mạng (IP); trên mạng dùng chung, trang miễn phí có thể tạm hết trong ngày."*
8. **Điều khoản → "Trang miễn phí và gói trang", đoạn 2.** Hiện: *"Giữ mã khôi phục để dùng trang đã mua trên thiết bị khác."* Thật: số trang gắn với cookie của trình duyệt; xóa dữ liệu trình duyệt mà không có mã khôi phục thì chỉ lấy lại được qua hỗ trợ (quản trị viên tìm theo mã đơn). Đề xuất: *"Số trang đã mua gắn với trình duyệt bạn dùng khi mua. Hãy lưu mã khôi phục: cần mã này để dùng trang đã mua trên thiết bị khác hoặc sau khi xóa dữ liệu trình duyệt. Mất mã, hãy liên hệ kèm mã đơn (ghi trong nội dung chuyển khoản)."*
9. **Điều khoản → thêm đoạn về cách tính** và **bảng giá → "1 trang = 1 trang tài liệu"** (xem U4). Hiện ở bảng giá: *"Tải lại cùng tài liệu không bị tính lần nữa."* Đề xuất: *"Trong một lần mở tài liệu, mỗi trang chỉ bị tính một lần dù bạn tải xuống, in hay chuyển đổi bao nhiêu lần và sửa thêm bao nhiêu. Đóng tài liệu rồi mở lại để sửa tiếp được tính như một tài liệu mới. Bản sao của một trang (nhân bản, chèn lại) là một trang riêng."*
10. **Bảng giá → "Thanh toán an toàn".** Hiện: *"Số trang được cộng ngay khi nhận tiền."* Thật: chỉ tự động khi đã cấu hình SePay; với PayPal, khoản bị PayPal giữ lại để xét chỉ được cộng khi hoàn tất. Đề xuất: *"Số trang được cộng khi chúng tôi nhận được xác nhận thanh toán, thường trong vòng một phút."*
11. **Điều khoản → thêm (tùy chọn) về trình duyệt trong ứng dụng**: *"Trình duyệt mở bên trong ứng dụng khác (Zalo, Messenger, Facebook, TikTok…) có thể không lưu được tệp. Hãy mở trang bằng Chrome hoặc Safari trước khi tải xuống; trang đã bị trừ mà chưa nhận được tệp có thể tải lại miễn phí khi tài liệu còn mở."*

### Chỉnh sửa cho hướng dẫn 15 bước

Các khối lệnh đã diễn tập nằm trong README, mục "Máy chủ Linux (Ubuntu 24.04, systemd + Caddy)"; có thể thay bước 5–15 bằng mục đó. Nếu giữ hướng dẫn cũ thì sửa từng chỗ sau:

| Bước | Hiện ghi | Sửa thành |
|---|---|---|
| 6 (tải mã) | `git clone -b ccr-27255c8e-9intxm …` | Dùng nhánh có bản sửa (`ccr-fb72b1a3-sbp81b`, hoặc nhánh mặc định sau khi đã gộp). Repo đang riêng tư: tạo deploy key hoặc token chỉ-đọc, nếu không `git clone` sẽ hỏi mật khẩu rồi báo lỗi |
| 6 (`.env`) | `cp .env.example .env` rồi sửa 6 biến | Thêm `chmod 600 .env`. Dòng `HOST=` nay có sẵn (không còn bị chú thích): sửa `HOST=0.0.0.0` thành `HOST=127.0.0.1`, đừng thêm dòng thứ hai. Không cần đụng `BANK_*` ở bước này (ba dòng để trống sẵn). `ADMIN_TOKEN` phải từ 12 ký tự (`openssl rand -hex 24` cho 48). Đặt **`TRUST_PROXY=1`** (`.env.example` để `0`): thiếu dòng này thì sau Caddy mọi khách dùng chung một giới hạn trang miễn phí mỗi ngày; `/admin/` hiện ô đỏ nhắc việc này (S2) |
| 6 (thêm) | — | Chạy thử bằng tay một lần trước khi tạo dịch vụ: `cd /home/pdfedit/app && NODE_ENV=production node server/index.mjs` rồi Ctrl+C. Dòng `LỖI:` nói đúng biến cần sửa; dòng `CẢNH BÁO:` là việc còn thiếu nhưng không chặn |
| 7 (systemd) | `Restart=always` | Thêm `RestartSec=3` và `RestartPreventExitStatus=78`. Sau mỗi lần `systemctl restart pdfedit`: `systemctl status pdfedit --no-pager -l`. Trạng thái `failed (Result: exit-code) status=78` nghĩa là cấu hình sai, dòng `LỖI:` ngay bên dưới nói sai gì |
| 8 (Caddy) | `reverse_proxy 127.0.0.1:3000` | Giữ nguyên; không thêm `encode` (máy chủ tự nén). Đã diễn tập với Caddy 2.6.2: HSTS, cookie `Secure`, IP thật của khách với `TRUST_PROXY=1` |
| 9 (ngân hàng, SePay) | Sửa `BANK_*`, tạo webhook "API Key" | Ba dòng `BANK_CODE=`, `BANK_ACCOUNT=`, `BANK_ACCOUNT_NAME=` có sẵn và trống: điền vào, không thêm dòng mới. Khóa `SEPAY_API_KEY` nên từ 16 ký tự (ngắn hơn có cảnh báo). Ở SePay chọn kiểu dữ liệu gửi đi là **`application/json`**; chọn kiểu form thì mỗi giao dịch hiện một dòng nhắc trong "Giao dịch cần xem" và không đơn nào được xác nhận. Địa chỉ webhook có hay không có `/` cuối đều được |
| 11 (mua thử) | "/admin/ không còn cảnh báo đỏ" | Không dùng SePay thì dòng "Chuyển khoản chưa có SePay: hãy xác nhận đơn thủ công" vẫn còn — đó là lời nhắc, không phải lỗi. `CONTACT_EMAIL` còn là địa chỉ mẫu cũng hiện ô đỏ. Gõ sai mã quản trị 20 lần trong một giờ thì IP đó bị khóa tới hết giờ (khởi động lại dịch vụ để mở ngay) |
| 12 (AdSense) | `ADSENSE_CLIENT=…` | Giá trị phải bắt đầu bằng `ca-pub-`; sai thì dịch vụ dừng với mã 78 và nói rõ. Khi bật quảng cáo hoặc analytics, tên tệp không còn hiện trên tiêu đề thẻ trình duyệt (cố ý, xem N3) |
| 15 (sao lưu) | cron `sqlite3 … ".backup …"` | Giữ dòng cron (đã thử, bản sao nhất quán). Thêm phần **khôi phục**: `systemctl stop pdfedit`, xóa `pdfedit.sqlite-wal` và `-shm`, chép bản sao lưu vào, **`chown pdfedit:pdfedit pdfedit.sqlite`**, rồi start (quên `chown` thì dịch vụ dừng ngay với thông báo nêu lệnh này). Đơn trả sau bản sao lưu phải cộng lại bằng tay (README, bước 6); khi đã có đơn thật nên sao lưu mỗi giờ |
| 15 (theo dõi) | `/healthz` | `/healthz` trả 503 `{"ok":false,"error":"database"}` khi CSDL không ghi được hoặc đĩa còn dưới 8 MB: đặt cảnh báo theo mã trả lời, không chỉ theo "có trả lời" |
| 15 (cập nhật) | `git pull && npm ci && npm run build` rồi restart | `systemctl stop pdfedit` trước, build xong mới `start` (build xóa `dist/` đang được phục vụ); trang ngừng khoảng một phút. Nếu đã sửa tệp trong repo (ví dụ chính sách bảo mật): `git stash` trước, `git stash pop` sau |
| mọi bước | — | Trang quản trị: đơn cũ tìm bằng ô "Tìm theo mã đơn" (dán cả nội dung chuyển khoản cũng được); danh sách chỉ hiện 200 dòng mới nhất |

### Test mới của đợt 2

| Tệp | Nội dung |
|---|---|
| `server/deploy` (11) | Đọc khối `.env`, unit systemd và khối ngân hàng trong README; khởi động máy chủ thật như README viết: `.env.example` nguyên bản, với các chỉnh tối thiểu, với mẫu cũ còn số tài khoản mẫu; env-file của Docker; mã 78 và thông báo; chưa build; trùng cổng; CSDL không ghi được |
| `server/concurrency` (9), `server/hostile-input` (8), `server/admin-scale` (5) | Trừ trang và thanh toán đồng thời, giết máy chủ giữa chừng; đầu vào thù địch; trang quản trị với 30.000 đơn |
| `server/*` (thêm 15) | Cảnh báo cấu hình, `/healthz`, nhật ký, giới hạn dò khóa, chuyển thừa, PENDING, webhook không phải JSON, tài khoản không tạo khi bị từ chối |
| `unit/inapp` (3), `unit/locales` (5) | Nhận diện trình duyệt nhúng; hai ngôn ngữ đủ khóa và tham số |
| `e2e/17-inapp-browser` (5), `e2e/18-third-party` (2), `e2e/19-hostile-pdf` (2), `e2e/20-browser-support` (4) | Cảnh báo trước khi trừ trang; không gì về tài liệu rời máy; PDF tấn công; bản build với trình duyệt cũ |
| `e2e/21-export-gates` (6) | Mọi đường xuất chờ lệnh trừ; tài liệu mới và tài liệu làm phẳng bị tính; tải miễn phí không đánh dấu trang đã trả |
| `e2e/22-odd-files` (12) | Tệp hỏng, lạ, 1.500 trang, 112 MB; bộ nhớ sau khi đóng; đóng tài liệu khi đang mở |
| `e2e/23-webkit` (5) | Các luồng chính trên WebKit thật qua WebDriver (tự bỏ qua, có ghi lý do, khi máy không có WebKitGTK) |
| `e2e/24-first-click` (5), `e2e/20` (+1) | Cú bấm đầu tiên sau khi gõ chữ (ribbon, thẻ, nút đóng thẻ); gõ tiếp sau khi bấm nút của bảng thuộc tính; gõ cỡ chữ rồi Enter; tên tệp worker mang mã băm nội dung |
| `e2e/25-text-box` (7) | Tải xuống ngay sau khi gõ khi phông còn đang tải; Ctrl+S / Ctrl+P trong ô chữ và trong ô cỡ chữ; hoàn tác ngay sau khi gõ; cảnh báo ký tự không phông nào vẽ được; ô chữ đang mở theo trang khi phóng to; Enter/Escape của bộ gõ soạn chữ; gõ chữ khi không tải được phông |
| `e2e/26-double-click` (4) | Bấm đúp như tay người: nút Mua thêm, nút trả tiền, Tải xuống và ba lệnh chuyển đổi, nút đóng thẻ, nút công cụ |
| `e2e/28-more-tools` (6) | Các công cụ chưa test nào đụng tới, dùng bằng chuột như tay người: tẩy, đường gấp khúc, gạch lượn sóng, che trắng (kèm thông báo chữ vẫn còn trong tệp), biên tập chữ đã chọn (chữ mất khỏi tệp), cắt trang; ribbon cùng chiều cao ở mọi thẻ, hai ngôn ngữ, 700–1400 px |
| `e2e/27-move-resize` (5) | Qua giao diện, bằng chuột: vẽ hình rồi kéo, kéo góc, hoàn tác; kéo ô chữ; bấm nhanh rồi di chuột; mũi tên trên trang xoay 0/90/180/270°; menu chuột phải của đối tượng đã chọn |
| `e2e/16-accessibility` (+6), `e2e/12-mobile` (+7), `e2e/13` (+1), `e2e/14` (+2), `e2e/11` (+1) | Chỉ bàn phím (thẻ, menu, hộp thoại, tệp gần đây, vùng tài liệu), phóng to 200 %, vùng chạm, ribbon, đối tượng và công cụ đánh dấu bằng ngón tay, khung ký tên trên điện thoại, mất mạng khi chuyển đổi, sửa và vẽ trong lúc trừ trang, trang quản trị lớn và trên điện thoại |

Lượt chạy đầy đủ cuối: commit `fe0412f`, tại máy 64 + 183 + 231 test đều đạt (xem mục Kết quả về CI).

---

## Đợt 1 (19/11/2026) – kết quả

| Bộ test | Số test | Trên máy (19/11) | Trên CI |
|---|---|---|---|
| Unit – lõi PDF, tính trang phía trình duyệt, tìm kiếm, ảnh, CSS dự phòng (`tests/unit`) | 56 (+18) | ✅ 56/56 | ✅ (các test cần LibreOffice bị bỏ qua vì runner không có `soffice`) |
| API máy chủ (`tests/server`) | 134 (+5) | ✅ 134/134 | ✅ |
| Giao diện end-to-end (`tests/e2e`) | 148 (+29) | ✅ 148/148 | ✅ (1 test cần LibreOffice bị bỏ qua) |
| Build image Docker + chạy thử | — | không có Docker daemon | ✅ |

Mọi bộ test giao diện đều kiểm tra không có lỗi JavaScript nào trong console. Đã chạy trên mã cũ để thấy đỏ rồi xanh sau khi sửa: các test của lỗi 1–4 (mất mạng, nhân bản, hook test, vùng in), webhook có `/` cuối, thông báo lỗi bằng tiếng Việt, hai test LibreOffice bị bỏ qua oan, và mọi test của đợt mở rộng (ảnh EXIF, thiếu OffscreenCanvas, tìm kiếm chữ tổ hợp, vùng an toàn, tên nút, giữ focus, toast, ảnh không đọc được, cộng trang hai lần ở trang quản trị, ảnh EXIF nằm sẵn trong PDF, giới hạn canvas của iOS, chuyển khoản về sau khi đơn hết hạn). Các test header/cấu hình (HSTS, CSP, cảnh báo proxy, chặn chế độ thử khi chạy thật) kiểm thứ mà mã cũ không có. Các test "chèn/thay/gộp" và "lệnh In của trình duyệt" là test canh giữ (mã cũ đã đúng ở các đường này).

### Test mới của đợt 1
| Tệp | Nội dung |
|---|---|
| `unit/billing-client` (8) | Mất mạng: không trừ, không giao tệp, không xếp hàng "đồng bộ sau"; số dư bị sửa trong localStorage không cho tải; mất kết nối đúng lúc trừ: không tệp, lần sau gửi lại cùng `opId` nên chỉ trừ một lần; mất câu trả lời rồi thêm trang trước khi tải lại: lệnh cũ được gửi lại với `opId` của nó, chỉ trang thêm bị tính; trang đã trả vẫn xuất được khi mất mạng; mỗi bản sao trang là một trang, xoay/sắp xếp không tính; đóng hộp thoại mua thì không đánh dấu đã trả |
| `e2e/13-editor-web` (viết lại) | Chặn `/api` rồi tải xuống: hiện thông báo, không có tệp, không trừ; sửa số dư trong localStorage rồi tải lại trang khi vẫn mất mạng: vẫn không tải được; có mạng lại thì tải và trừ đúng một lần; khi mất mạng vẫn tải được tài liệu chưa đổi và tài liệu chỉ gồm trang đã trả |
| `e2e/14-billing-guards` (10) | Nhân bản trang 2 lần trong trình sắp xếp trang → tệp 5 trang trừ thêm 2; xoay, di chuyển, tải lại không trừ; bản sao đưa về bằng hoàn tác/làm lại vẫn bị tính, tách tệp chỉ tính bản sao mới; chèn cùng một tệp hai lần, thay một trang bằng trang của cùng tệp, gộp một tệp với chính nó: mỗi bản sao một trang; in: vùng in (`#print-container`) không nhận trang nào khi lệnh trừ thất bại, chỉ nhận sau khi trừ; lệnh In của trình duyệt (print media) không in được gì của tài liệu; máy chủ từ chối trừ (429) thì không có tệp và thông báo bằng tiếng Việt; lỗi cổng thanh toán hiện bằng tiếng Việt; máy chủ không bật hook test (kể cả với `?e2e=1`) thì không có `window.__app`, `window.api.test` mà mở và tải tệp vẫn chạy |
| `unit/image-orientation` (2), `unit/search` (3) | Đọc hướng EXIF của JPEG (hai thứ tự byte, sau APP0, tệp cụt, không EXIF); tìm kiếm trong chữ có dấu tách rời (NFD): đúng chữ, đúng vị trí hộp, chữ thường/hoa, nguyên từ, khớp qua hai mục chữ |
| `e2e/15-images` (6) | Ảnh điện thoại có EXIF xoay → trang PDF đứng, đúng màu từng nửa (kiểm bằng `pdftoppm`); ảnh xoay đặt lên trang vẫn đứng trong tệp tải về; đặt ảnh ngay chỗ toast hướng dẫn đang hiện; không có OffscreenCanvas: hình thu nhỏ, ảnh vẽ lại, chuyển ảnh, nén vẫn chạy; ảnh không đọc được báo bằng tiếng Việt ở "Ảnh sang PDF", nền trang, chữ ký ảnh |
| `e2e/16-accessibility` (6) | Mọi nút, ô nhập đang hiện của trình chỉnh sửa (máy tính, điện thoại), hộp thoại mua, tài khoản, các trang công khai, trang quản trị đều có tên đọc được; Tab/Shift+Tab không ra khỏi hộp thoại; mọi chữ của trình chỉnh sửa, 5 trang công khai và trang kết quả thanh toán (kèm mã khôi phục) đạt tương phản WCAG AA ở giao diện sáng và tối |
| `unit/css-fallbacks` (2) | Nút của vùng thả tệp, thanh đầu trang, biểu tượng công cụ, vòng quay chờ không dùng `color-mix()` ngoài khối `@supports` |
| `e2e/12-mobile` (+1), `e2e/11-site` (thêm kiểm) | iPhone 13 có tai thỏ (giả lập vùng an toàn bằng CDP), ngang và dọc: mọi nút nằm trong vùng an toàn; trang quản trị: bấm đúp "Áp dụng" chỉ cộng trang một lần; test quảng cáo cuộn từng đoạn |
| `e2e/15-images` (+2), `unit/image-orientation` (+1), `unit/image-shrink` (2) | PDF chứa ảnh JPEG mang hướng EXIF: nén và xuất HTML giữ ảnh như PDF hiển thị; với giới hạn canvas 4096 × 4096 điểm ảnh của iOS Safari (giả lập trong Chromium): ảnh 17 MP có EXIF xoay thành trang đứng, nén hai bản quét lớn (JPEG và không nén) không thành trang trắng, trang A1 ở 300 dpi chuyển ảnh và in được (ít điểm ảnh hơn); thu nhỏ điểm ảnh bằng trung bình |
| `e2e/10-billing` (+2), `e2e/11-site` (thêm kiểm) | Đơn chuyển khoản hết hạn trong lúc tiền đang chuyển (đồng hồ máy chủ được đẩy tới 61 phút): hộp thoại nói đừng chuyển lại, vẫn theo dõi và báo thành công khi SePay báo tiền về; trình duyệt đang có trang đã mua nhập mã khôi phục khác: hiện mã của trang đang có và hỏi trước, hủy thì không gửi gì; màn hình mua thành công (hộp thoại và trang kết quả PayPal) hiện mã khôi phục của tài khoản |
| `e2e/11-site` (+1) | Mọi trang công khai: có tiêu đề, mô tả (40–170 ký tự), đúng một h1, JSON-LD hợp lệ, canonical là chính nó, liên kết ngôn ngữ trỏ tới trang có thật và trỏ ngược lại, mọi liên kết nội bộ và tài nguyên trả lời dưới 400 |
| `server/static` (+2), `server/config` (+2), `server/sepay` (+1), `server/security` (thêm kiểm) | Cấu hình trang chỉ có `testHooks` khi mã khởi động máy chủ yêu cầu, không bao giờ với `NODE_ENV=production`; máy chủ từ chối `PAYMENTS_TEST_MODE`, số tài khoản mẫu và `SITE_URL` mẫu khi `NODE_ENV=production`; webhook SePay nhận cả địa chỉ có `/` ở cuối; HSTS trên HTTPS; CSP chặt cho `/admin/` và `/pay/` cả khi bật quảng cáo; cảnh báo khi có proxy mà `TRUST_PROXY=0` |

## Đợt 1 – lỗi tìm thấy và đã sửa

| # | Mức độ | Lỗi (người dùng thấy gì) | Nguyên nhân | Cách sửa | Test hồi quy |
|---|---|---|---|---|---|
| 1 | Nghiêm trọng | Ngắt mạng hoặc chặn `/api` trong DevTools là tải xuống/chuyển đổi không giới hạn, không mất trang nào | `consume()` khi lỗi mạng trừ vào số dư lưu ở localStorage (người dùng sửa được), vẫn giao tệp và ghi nợ vào `pdfedit.pendingUsage` để "đồng bộ sau" | Chỉ giao tệp sau khi máy chủ xác nhận đã trừ; mất mạng thì không giao tệp (dừng ngay từ đầu nếu đã biết mất kết nối) và hiện hộp thoại "Chưa tải xuống được"; bỏ hàng đợi `flushPending`; lần gửi mất câu trả lời được gửi lại cùng `opId` (không trừ hai lần); làm mới số dư ngay khi lần gọi trước lỗi | `unit/billing-client`, `e2e/13` (2 test) |
| 2 | Nghiêm trọng | Trả 1 trang, nhân bản trang đó N lần, sửa nội dung từng bản → tải tài liệu N trang chỉ mất 1 trang | `pageKey()` lấy khóa theo trang gốc (`doc:index`), mọi bản sao dùng chung một khóa | Khóa theo từng trang của tài liệu (`entry.uid`): xoay, di chuyển, sửa thêm, tải lại vẫn miễn phí; mỗi bản sao (nhân bản, làm lại sau hoàn tác) là một trang riêng. Đã rà: chèn từ cùng tệp nhiều lần, thay thế, gộp cùng tệp hai lần đều tạo nguồn/trang mới; tách theo khoảng chồng nhau chỉ lặp lại đúng trang đã trả | `unit/billing-client`, `e2e/14` (4 test) |
| 3 | Cao | Từ DevTools gọi được `window.__app...` để xuất tệp không qua hộp thoại mua; `?e2e=1` trên URL bật chế độ test | `main.js` luôn đặt `window.__app`; `api.test` và cờ `?e2e=1`/`__PE_TEST__` có trong bản chạy thật | Hook chỉ có khi máy chủ được tạo với tùy chọn `testHooks` (bộ e2e truyền, không đọc từ biến môi trường, bị bỏ qua khi `NODE_ENV=production`); URL và script chạy trước trang không bật được gì | `server/static` (2), `e2e/14` |
| 4 | Cao | Trong lúc "In" đang dựng trang (trước khi trừ), lệnh In của trình duyệt in được các trang chưa trả, kể cả khi lệnh trừ sau đó bị từ chối | `print.js` chèn ảnh trang vào `#print-container` (vùng `@media print` cho in) trước `ticket.commit()` | Dựng trang ngoài tài liệu, chỉ chèn vào vùng in sau khi trừ thành công (rồi giải mã ảnh trước khi mở hộp thoại in) | `e2e/14` (vùng in + `page.pdf()`) |
| 5 | Cao | `PAYMENTS_TEST_MODE=1` sót lại khi chạy thật thì ai cũng "thanh toán thử" để lấy trang miễn phí; máy chủ chỉ in cảnh báo | Không có kiểm tra theo môi trường | `loadConfig` báo lỗi và máy chủ không khởi động khi bật cùng `NODE_ENV=production` (image Docker đặt sẵn) | `server/config` |
| 6 | Trung bình | Webhook SePay khai báo `.../api/pay/sepay/webhook/` (thừa `/` cuối) nhận 404: chuyển khoản không bao giờ được cộng tự động, người mua chờ quản trị viên | Định tuyến API so khớp đúng từng ký tự | Bỏ qua `/` cuối ở các địa chỉ API | `server/sepay` |
| 7 | Trung bình | Quên `TRUST_PROXY` sau nginx/Caddy/Cloudflare: sau `FREE_IP_DAILY_PAGES` trang mỗi ngày (mặc định 100) không ai còn trang miễn phí, không có dấu hiệu gì | Mọi người dùng mang địa chỉ của proxy | Ghi một cảnh báo khi yêu cầu có `X-Forwarded-For`/`CF-Connecting-IP` mà `TRUST_PROXY=0` | `server/security` |
| 8 | Trung bình | Bật AdSense/quảng cáo khác/analytics thì trang quản trị (giữ `ADMIN_TOKEN` trong sessionStorage) và trang thanh toán mất CSP chặt | CSP nới cho mọi trang | `/admin/` và `/pay/` luôn dùng CSP chặt (các trang này không tải mã bên thứ ba) | `server/static` |
| 9 | Thấp | Không có HSTS: truy cập lần đầu bằng `http://` có thể bị hạ cấp | Thiếu header | `Strict-Transport-Security: max-age=15552000` khi phục vụ qua HTTPS (trực tiếp, proxy tin cậy hoặc `SITE_URL` https) | `server/security` |
| 10 | Thấp | Máy chủ từ chối trừ trang (giới hạn tần suất, lỗi máy chủ) hoặc cổng thanh toán lỗi: giao diện tiếng Việt hiện câu tiếng Anh của máy chủ ("Too many requests…") | Hiển thị `e.message` của máy chủ | Thêm câu vi/en theo mã lỗi (`rate_limited`, `server_error`, `provider_error`, `provider_unavailable`, `unknown_pack`), dùng cả trong hộp thoại mua | `e2e/14` (2 test) |
| 11 | Hạ tầng test | Trên checkout mới, test chuyển Word dùng LibreOffice luôn bị bỏ qua với lý do "chưa cài LibreOffice" dù máy có `soffice` (cũng vậy với test e2e sửa đoạn văn LibreOffice) | Điều kiện `skip` được tính lúc nạp tệp, trước khi `ensureFixtures()` sinh `libreoffice.pdf` | Kiểm điều kiện trong thân test sau khi sinh fixture | chính các test đó (chạy được trên checkout mới) |
| 12 | Cao | "Ảnh sang PDF" và ảnh đặt lên trang từ ảnh chụp điện thoại ra bị xoay 90° và méo trong tệp tải về (màn hình vẫn hiện đúng) | Điện thoại lưu hướng xoay trong EXIF; trình duyệt áp dụng, PDF thì không, mà JPEG được nhúng nguyên bản | JPEG có hướng EXIF được vẽ lại cho đứng rồi mới nhúng | `unit/image-orientation`, `e2e/15` (2 test) |
| 13 | Cao | Trên iPhone iOS 15.4–16.3 (và Firefox < 105) hình thu nhỏ, thêm ảnh/chữ ký ảnh, chuyển trang sang ảnh, ảnh trong Word, nén đều lỗi | Mã gọi `new OffscreenCanvas()` (chỉ có từ Safari 16.4) dù bản build nhắm Safari 15.4 | Hàm `createCanvas()` dùng `<canvas>` thường khi thiếu OffscreenCanvas | `e2e/15` (xóa OffscreenCanvas trước khi tải trang) |
| 14 | Cao | `.env` chép từ `.env.example` mà quên sửa: mã QR chuyển tiền tới tài khoản mẫu `0123456789`, PayPal đưa người mua về `pdf.example.com` (không thu được tiền) | Không kiểm giá trị mẫu | Với `NODE_ENV=production` máy chủ không khởi động khi `BANK_ACCOUNT`/`SITE_URL` còn là giá trị mẫu; email và tên chủ tài khoản mẫu được cảnh báo | `server/config` |
| 15 | Trung bình | PDF có chữ lưu dấu tách rời (NFD): tìm kiếm tô sai chỗ; "Tìm và biên tập" che nhầm cuối chữ trước và để lộ phần còn lại của từ cần xóa | Tìm trên chuỗi đã ghép dấu (NFC) nhưng dùng vị trí đó trên chuỗi gốc; dấu tách rời bị tính như có bề rộng | Ánh xạ vị trí khớp về chuỗi gốc theo từng chữ-kèm-dấu; dấu không tính bề rộng | `unit/search` |
| 16 | Trung bình | iPhone có tai thỏ: logo, nút Tệp, thanh bên, điều hướng trang, thu phóng, Tải xuống nằm dưới tai thỏ khi xoay ngang; cài như ứng dụng thì thanh tiêu đề nằm dưới thanh trạng thái | Trang dùng `viewport-fit=cover` nhưng không CSS nào dùng `env(safe-area-inset-*)` | Các thanh chừa vùng an toàn (nền vẫn tràn mép) | `e2e/12` |
| 17 | Trung bình | 17 nút chỉ có biểu tượng (tìm kiếm, thuộc tính, cài đặt, thanh bên, điều hướng, thu phóng) và ô số trang không có tên cho trình đọc màn hình/điều khiển bằng giọng nói | Chỉ có tooltip tự vẽ (`data-tip`) | Phần tử có tooltip mà không có chữ nhận tooltip làm `aria-label`; ô số trang có nhãn | `e2e/16` |
| 18 | Trung bình | Trang quản trị: bấm đúp "Áp dụng" khi cộng trang thủ công cộng hai lần | Biểu mẫu không chặn gửi lặp | Khóa nút trong lúc chờ máy chủ trả lời | `e2e/11` |
| 19 | Thấp | Ảnh không đọc được (tệp hỏng, TIFF ngoài Safari): "Ảnh sang PDF" hiện thông báo tiếng Anh của trình duyệt; chọn ảnh cho chữ ký, hình mờ, nền trang thì không có phản hồi gì | Lỗi giải mã không được bắt ở các nút chọn ảnh | Báo bằng tiếng Việt/Anh, gợi ý dùng JPG/PNG | `e2e/15` |
| 20 | Thấp | Ngay sau "Thêm ảnh", toast "Nhấp vào trang để đặt ảnh" che chính trang: bấm vào chỗ đó không có tác dụng | Toast nhận mọi cú bấm | Toast không có nút để cú bấm đi xuống trang; vùng toast là live region cho trình đọc màn hình | `e2e/15` |
| 21 | Thấp | Khi một hộp thoại mở, Tab đưa focus ra trình chỉnh sửa phía sau (Enter có thể chạy lệnh) | Hộp thoại không giữ focus | Tab/Shift+Tab xoay vòng trong hộp thoại | `e2e/16` |
| 22 | Trung bình | Trên Safari 15.4–16.1 và Chrome 100–110 (vẫn nằm trong đích build): nút "Chọn tệp PDF" của mọi trang công cụ thành chữ trắng trên nền trắng, thanh đầu trang trong suốt, biểu tượng công cụ biến mất, vòng quay "đang chờ thanh toán" mất | Khai báo dùng `color-mix()` kèm `var()` mà trình duyệt không tính được thì rơi về "không có gì", không về khai báo trước đó | Các màu đó chuyển vào khối `@supports (color-mix)`, ngoài khối là màu thường | `unit/css-fallbacks` |
| 23 | Thấp | Nhãn thẻ ribbon và công cụ đang chọn có độ tương phản 4,2:1 (sáng) và 3,5:1 (tối), dưới mức 4,5:1 của WCAG AA | Dùng màu nhấn trên nền nhấn nhạt | Màu chữ nhấn riêng, đậm hơn ở nền sáng, sáng hơn ở nền tối | `e2e/16` (đo tương phản mọi chữ của trình chỉnh sửa, sáng và tối) |
| 24 | Thấp | Trang công khai: dòng xanh "Tệp được xử lý ngay trên trình duyệt" 3,3:1, chữ chân trang 4,4:1, gợi ý vùng thả tệp (giao diện tối) 3,4–4,1:1, liên kết "Bỏ qua đến nội dung" 3,5:1 — dưới mức AA | Màu chữ phụ dùng màu nhấn/xám nhạt | Sắc xanh, xám riêng cho chữ; nền liên kết bỏ qua đậm hơn | `e2e/16` (đo 5 trang, sáng và tối) |
| 25 | Hạ tầng test | CI run 9 đỏ ở test AdSense: test nhảy thẳng xuống cuối trang, trông vào hoạt ảnh cuộn mượt đi qua ô quảng cáo giữa trong 5 giây; cùng lần đó kho artifact đầy làm bước upload lỗi | Test phụ thuộc thời gian; bước upload không chịu lỗi | Cuộn từng đoạn như người đọc, chờ hai khung hình mỗi bước; bước upload `continue-on-error`, giữ 3 ngày | chính test đó |
| 26 | Cao | Nén một PDF có ảnh chụp điện thoại được đưa vào nguyên bản (nhiều ứng dụng làm vậy): ảnh bị xoay 90°, ép vào khung cũ và thêm dải trắng; "Tìm và biên tập" che một phần ảnh như thế cũng làm méo cả ảnh; xuất HTML và "Lưu ảnh" cho ảnh bị xoay so với trong PDF | Trình duyệt áp dụng thẻ hướng EXIF khi giải mã JPEG, trình xem PDF thì bỏ qua | JPEG lấy ra từ PDF được đặt hướng "như lưu" (1) trước khi giải mã hoặc giao ra | `e2e/15` (đỏ trên mã cũ: nửa phải thành trắng), `unit/image-orientation` |
| 27 | Cao | Trên iPhone (giới hạn canvas 4096 × 4096 điểm ảnh của Safari iOS): ảnh 24 MP trở lên có EXIF xoay (iPhone đời mới chụp mặc định 24 MP) không làm được "Ảnh sang PDF"; **nén PDF có bản quét lớn thay bản quét bằng ảnh trắng** (mất dữ liệu, tệp nhỏ đi nên trông như nén thành công); chuyển trang lớn (A1, A2) sang ảnh hoặc in ở 300 dpi báo lỗi kỹ thuật | Safari iOS vẫn tạo canvas lớn hơn giới hạn nhưng bỏ qua mọi thao tác vẽ; mã vẽ ảnh/trang lên canvas đúng kích thước gốc | Canvas được kiểm bằng một điểm ảnh thử, không vẽ được thì làm canvas nhỏ hơn cùng tỷ lệ (điểm ảnh được thu nhỏ bằng trung bình); nén bỏ qua ảnh không vẽ được thay vì làm trắng; thông báo rõ ràng nếu thiết bị vẫn không đủ bộ nhớ | `e2e/15` (giả lập giới hạn trong Chromium; đỏ trên mã cũ), `unit/image-shrink` |
| 28 | Trung bình | Chuyển khoản liên ngân hàng về chậm sau khi đơn hết hạn (60 phút): hộp thoại ngừng theo dõi và bảo "Hãy tạo đơn mới" — người đã chuyển tiền dễ chuyển lần thứ hai, dù máy chủ vẫn cộng trang cho khoản về muộn | Hộp thoại dừng hỏi trạng thái khi đơn hết hạn | Vẫn theo dõi khi hộp thoại còn mở (hiện "thành công" khi tiền về); thông báo nói rõ đã chuyển thì đừng chuyển lại | `e2e/10` (đỏ trên mã cũ) |
| 29 | Thấp | Chạy thật mà không đặt `SITE_URL` (README ghi là bắt buộc): trang có canonical, `og:url`, `og:image` tương đối (ảnh xem trước khi chia sẻ có thể không hiện), PayPal đưa người mua về đúng Host của yêu cầu (sau proxy không chuyển Host là địa chỉ nội bộ); lời nhắc lúc khởi động lại nói canonical dùng host của yêu cầu | Không kiểm khi chạy thật; lời nhắc sai | Cảnh báo lúc khởi động khi `NODE_ENV=production` mà thiếu `SITE_URL`; sửa lời nhắc cho đúng | `server/config` |
| 30 | Thấp | Mạng di động chập chờn: lệnh trừ đã tới máy chủ nhưng mất câu trả lời, người dùng thêm một trang rồi tải lại → các trang cũ bị tính lần nữa (thử lại ngay với cùng tài liệu thì không bị) | Lệnh mất câu trả lời chỉ được gửi lại cùng `opId` khi đúng tập trang đó; tài liệu đổi thì thành lệnh mới | Trước khi trừ, gửi lại lệnh còn treo bằng `opId` của nó (máy chủ trả kết quả cũ, hoặc trừ lúc đó nếu lần trước chưa tới), rồi chỉ trừ các trang còn lại | `unit/billing-client` (đỏ trên mã cũ) |
| 31 | Trung bình | Trình duyệt đã có trang mua, người dùng nhập mã khôi phục của tài khoản khác (mua thêm ở máy khác): trình duyệt chuyển sang tài khoản kia, các trang mua ở đây "biến mất" và chỉ lấy lại được bằng mã cũ mà họ có thể chưa lưu | Khôi phục đổi tài khoản của phiên ngay, không cảnh báo | Trình duyệt đang có trang đã mua thì hiện mã khôi phục của chúng và hỏi trước khi chuyển | `e2e/10` (đỏ trên mã cũ) |
| 32 | Trung bình | Trang giới thiệu, bảng giá hứa "sau khi mua bạn nhận một mã khôi phục" nhưng màn hình mua thành công không hiện mã (chỉ có trong mục Tài khoản): mua trong cửa sổ ẩn danh hoặc trước khi xóa dữ liệu trình duyệt là mất trang đã mua | Thiếu ở màn hình thành công | Hộp thoại mua (thành công) và trang kết quả PayPal hiện mã khôi phục, nút sao chép và lý do cần lưu | `e2e/10`, `e2e/11` (đỏ trên mã cũ) |

Đã rà mọi đường xuất tệp: tải xuống, tải xuống với tên khác, trích xuất (một tệp và từng trang), tách, chuyển ảnh/văn bản/Word/HTML, nén, in của ứng dụng đều gọi `authorize()` trước và `ticket.commit()` ngay trước khi giao tệp. Gộp tệp và tạo PDF từ ảnh mở tài liệu mới (tải xuống thì tính toàn bộ trang). Lưu ảnh nhúng và tệp đính kèm chỉ lấy nội dung gốc của tệp người dùng. Trên trang tài liệu, chuột phải không trúng `<canvas>` (lớp chữ/lớp thao tác nằm trên) nên trình duyệt không cho "Lưu hình ảnh". Những chỗ còn đọc số dư lưu trong trình duyệt (kiểm nhanh trước khi dựng tệp, hộp thoại mua, số trang trên thanh tiêu đề, ẩn quảng cáo) chỉ để hiển thị: số dư bị sửa chỉ làm hộp thoại mua hiện muộn hơn, lệnh trừ ở máy chủ vẫn quyết định (test `unit/billing-client`).

## Đợt 1 – lỗi còn lại, hạn chế và đề xuất

(Ghi ở thời điểm 19/11. Những mục đợt 2 đã xử lý: trình duyệt trong ứng dụng → N7; chuyển thừa và PayPal `PENDING` → N8; bản sửa #14 → R1, R3.)

Không đổi vì là quyết định kinh doanh hoặc kiến trúc; ghi lại để chủ dự án cân nhắc:

- **Xử lý phía trình duyệt**: người rành JavaScript vẫn sửa được mã trên máy mình (breakpoint, ghi đè tệp) để bỏ qua bước trừ hoặc gửi số trang nhỏ hơn. Đợt này chỉ nâng độ khó (không còn đường mất mạng, không còn `window.__app`).
- **Trang miễn phí theo cookie**: mở cửa sổ ẩn danh hoặc xóa cookie là có thêm 5 trang, chỉ bị chặn bởi `FREE_IP_DAILY_PAGES` (mặc định 20 × `FREE_PAGES` = 100 trang/IP/ngày). Muốn chặt hơn thì hạ giá trị này (đánh đổi với mạng di động dùng chung IP).
- **Trang đã trả sửa tiếp vẫn miễn phí** (đúng yêu cầu "tải lại cùng trang sau khi sửa thêm không bị trừ lại"): một trang đã trả có thể bị che trắng toàn bộ rồi viết nội dung mới và tải lại không mất phí. Nếu cần, có thể giới hạn số lần tải lại miễn phí hoặc tính lại khi nội dung trang thay đổi nhiều.
- **Chuyển khoản**: chuyển thiếu rồi chuyển bù không tự cộng dồn (cả hai vào "Giao dịch cần xem", quản trị viên xác nhận tay); chuyển thừa được ghi "Khớp đơn" mà không cảnh báo; một lần chuyển ghi hai mã đơn chỉ thanh toán đơn đầu tiên.
- **Giới hạn theo IP** cho tạo đơn (40/giờ) và nhập mã khôi phục (12/giờ) có thể chặn nhầm nhiều người sau cùng một IP (CGNAT, trường học).
- Chặn `/api` và sửa số dư trong localStorage vẫn làm ẩn được quảng cáo trong trình chỉnh sửa (không xuất được tệp); trình chặn quảng cáo cũng làm được việc này.
- Chụp màn hình hoặc chọn và sao chép chữ trên trang đang xem là tính năng xem thông thường, không tính trang.
- **Hộp của "Tìm và biên tập"** được ước lượng theo bề rộng trung bình ký tự của mục chữ pdf.js: với một số PDF lạ (ánh xạ ToUnicode khác thường) hộp vẫn có thể lệch một ký tự. Nên xem lại trước khi lưu tài liệu đã biên tập.
- **Tìm kiếm phân biệt dấu**: gõ "nguyen" không tìm thấy "Nguyễn". Có thể thêm tùy chọn tìm không dấu (đề xuất; cần cân nhắc với "Tìm và biên tập" vì sẽ che rộng hơn).
- **Trình duyệt trong ứng dụng (Zalo, Messenger)** có thể không hỗ trợ tải tệp kiểu blob: chưa thử được; nếu tải không được thì trang đã trả vẫn tải lại miễn phí trong phiên đó, nhưng nên hướng dẫn người dùng mở bằng Chrome/Safari.
- Ảnh TIFF chỉ đọc được trên Safari (Chrome/Firefox báo không đọc được ảnh).
- Trên trình duyệt không có `color-mix()` các trang vẫn mất vài hiệu ứng trang trí (bóng, viền nhạt khi rê chuột) — không ảnh hưởng thao tác.
- Firefox 100–120 không có `:has()`: vài quy tắc vẽ ô đánh dấu trong biểu mẫu PDF bị bỏ qua (chưa thử trên Firefox thật).
- Phần trình chỉnh sửa (`src/renderer`, `src/core`) chuyển từ bản Windows (repo `pdf-edit`): các lỗi sửa ở đây trong `image-tools.js` (ảnh EXIF khi nhúng và khi lấy ra từ PDF), `search.js` (chữ NFD), `dialogs.js` (giữ focus, toast) nhiều khả năng cũng có ở bản Windows — nên mang sang (repo đó không nằm trong phiên này). Giới hạn canvas là chuyện của Safari iOS, không ảnh hưởng bản Windows.
- **Chính sách bảo mật** (nội dung pháp lý, không sửa): câu "Nếu bạn bật tùy chọn Ghi nhớ các tệp gần đây" trong khi tùy chọn này bật sẵn (gợi ý trong Cài đặt: bỏ chọn khi dùng máy chung) — nên sửa câu chữ hoặc đổi mặc định; khi đặt `GA_ID` (Google Analytics) chính sách chưa nhắc tới analytics; nội dung chuyển khoản lưu kèm đơn (thường có tên người chuyển) chưa được nêu trong mục "Dữ liệu chúng tôi lưu".
- **PayPal**: lần capture có trạng thái `PENDING` (PayPal giữ lại để xét) được coi là chưa thanh toán và không có webhook để cộng trang về sau — người mua thấy trang "chưa hoàn tất" (đã ghi: nếu bị trừ tiền thì liên hệ kèm mã đơn). Nên thêm webhook `PAYMENT.CAPTURE.COMPLETED` nếu dùng PayPal nhiều.
- **Chuyển thiếu tiền hoặc quên ghi mã đơn**: hộp thoại vẫn "đang chờ" mà không giải thích; quản trị viên thấy ở "Giao dịch cần xem". Có thể thêm lời nhắc liên hệ sau một khoảng thời gian.
- Trên iPhone, ảnh/bản quét/trang lớn hơn 16,7 triệu điểm ảnh được xử lý ở độ phân giải thấp hơn (ví dụ trang A1 ở "300 dpi" thành khoảng 147 dpi); trên máy tính không đổi.
- **Sao lưu**: README trước đây chỉ bảo chép thư mục dữ liệu; chép khi máy chủ đang chạy có thể ra bản sao hỏng (SQLite WAL). Đã thêm lệnh sao lưu nhất quán bằng `VACUUM INTO` (đã thử: bản sao có đủ dữ liệu còn trong `-wal`).

## Đợt 1 – chưa kiểm tra được trong môi trường này

(Đợt 2 đã kiểm thêm: chạy sau reverse proxy thật (Caddy), nhiều yêu cầu đồng thời, xem mục "Cách làm" ở trên.)

- Thanh toán thật với SePay/PayPal (kể cả sandbox) và AdSense thật: dùng chế độ giả lập có sẵn của bộ test, không gọi dịch vụ thật.
- Safari/iOS, Firefox và Chrome Android thật: test chạy trên Chromium (giả lập iPhone 13). Nên thử tay trên điện thoại thật: tải xuống, in, hộp thoại mua, hộp thoại mất mạng.
- In ra máy in thật và hộp thoại in của điện thoại (test chỉ kiểm vùng in và print media của Chromium headless).
- Build image Docker trên máy (không có Docker daemon); CI build và chạy thử image thành công.
- Chạy sau reverse proxy thật (nginx, Caddy, Cloudflare) với `TRUST_PROXY`; tải nhiều người dùng đồng thời (đã thử 20 lệnh trừ song song trên một tài khoản 5 trang: đúng 5 thành công; 5 lần hoàn tất cùng một đơn thử: cộng một lần).
- iPhone có tai thỏ thật và iOS 15–16 thật: vùng an toàn được giả lập bằng CDP, thiếu OffscreenCanvas được giả lập bằng cách xóa API, giới hạn canvas 4096 × 4096 của Safari iOS được giả lập bằng một context không vẽ gì cho canvas lớn hơn. Nên thử trên iPhone thật: "Ảnh sang PDF" với ảnh 24/48 MP chụp dọc, nén một bản quét 600 dpi, chuyển trang A1 sang ảnh.

Đã thử thêm (không thấy lỗi): ảnh CMYK, 16 bit, xen kẽ, bảng màu trong suốt, RGBA, GIF, WebP, BMP; PDF 0 trang, trang 200 × 200 inch, trang xoay sẵn; PDF 300 trang có chữ tiếng Việt (tải xuống 0,5 giây, 300 trang); cài đặt lưu trong trình duyệt bị hỏng; xoay điện thoại khi đang mở tài liệu và hộp thoại mua; giá trị biểu mẫu tiếng Việt hiển thị đúng ở trình xem khác (poppler); 35 trang công khai: mọi liên kết nội bộ đều tới được, JSON-LD hợp lệ, mỗi trang một thẻ h1, `lang` đúng (nay thành test `e2e/11`); gộp hai bản của cùng một biểu mẫu (ô trùng tên được đổi tên `name_2`, giá trị từng bản giữ đúng); đóng thẻ đang tải xuống (lệnh trừ chậm) rồi chọn "Không tải", đóng tài liệu 300 trang ngay khi đang vẽ: không lỗi; trang HTML được gửi với `no-cache` và bundle mang hash nên bản mới đến ngay sau khi triển khai; trình duyệt cũ: `dvh`, lồng CSS, `:has()` đều có dự phòng hoặc được hạ cấp khi build; `npm audit`: 0 lỗ hổng; không có khóa bí mật trong repo.

## Đợt trước (12/11/2026)

Kết quả: unit 38, API 129, e2e 119, đều đạt. Lỗi đã sửa trong đợt đó:

- Bấm Tải xuống hai lần, hoặc tải xuống trong lúc đang chuyển đổi, bị trừ trang hai lần; bấm lặp khi đang tải tạo hai bản tải.
- Hộp thoại mua nháy lên rồi tắt khi số dư đã đủ; công cụ (tách, nén…) mở từ trang giới thiệu làm chậm phần còn lại của lúc khởi động.
- Trình duyệt không lưu được tệp chuyển từ trang giới thiệu thì trình chỉnh sửa mở trống, không báo.
- Sau một lần xem trang tiếng Anh, trang tiếng Việt mở trình chỉnh sửa bằng tiếng Anh.
- Phím thu phóng không hoạt động khi đang gõ trong ô biểu mẫu (trình duyệt tự phóng to cả trang).
- Máy chủ: giới hạn theo IP bị qua mặt bằng `X-Forwarded-For` tự đặt hoặc đổi địa chỉ IPv6 trong cùng /64; PayPal được cộng khi `custom_id` không phải đơn của mình; số tài khoản > 19 ký tự làm hỏng mã QR; `SITE_URL` sai làm mọi POST lỗi 500; thân yêu cầu chunked quá lớn bị ngắt kết nối thay vì 413; ETag dùng chung cho mọi kiểu nén; chuyển hướng thư mục tên có dấu bị lỗi.
- Giao diện: nút Tải xuống bị mờ đè lên thanh thẻ trên điện thoại; quảng cáo nội bộ lặp 3 lần một trang; quảng cáo cố định 300×250 tràn bảng thuộc tính; mã gradient logo trùng nhau trong trang; tiêu đề trang chủ xuống dòng lẻ chữ.
- Giới hạn trang miễn phí theo IP mặc định quá chặt với mạng di động dùng chung IP (nay mặc định 20 × `FREE_PAGES`).

Kiểm tra bằng mắt (đợt trước): trang chủ (sáng, tối, iPhone), trang công cụ, bảng giá, menu di động, trình chỉnh sửa, hộp thoại mua trang, mã QR, tài khoản/mã khôi phục, trang quản trị, trang kết quả thanh toán, 404, ảnh chia sẻ. Đợt này xem thêm hộp thoại "Chưa tải xuống được" trên máy tính, điện thoại (tối, tiếng Việt và sáng, tiếng Anh): vừa màn hình, không tràn ngang.
