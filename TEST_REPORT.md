# Báo cáo kiểm thử

Đợt mới nhất: 19/11/2026 (trước khi chạy thật có thu tiền) · Node.js 22.23 · Chromium (Playwright 1.63) · Linux · CI GitHub Actions (ubuntu-latest).
Đợt trước: 12/11/2026 (xem cuối báo cáo).

```bash
npm test            # unit + API
npm run test:e2e    # build rồi chạy test giao diện
```

## Kết quả

| Bộ test | Số test | Trên máy (19/11) | Trên CI |
|---|---|---|---|
| Unit – lõi PDF và tính trang phía trình duyệt (`tests/unit`) | 45 (+7) | ✅ 45/45 | ✅ (các test cần LibreOffice bị bỏ qua vì runner không có `soffice`) |
| API máy chủ (`tests/server`) | 133 (+4) | ✅ 133/133 | ✅ |
| Giao diện end-to-end (`tests/e2e`) | 130 (+11) | ✅ 130/130 | ✅ (1 test cần LibreOffice bị bỏ qua) |
| Build image Docker + chạy thử | — | không có Docker daemon | ✅ |

Mọi bộ test giao diện đều kiểm tra không có lỗi JavaScript nào trong console. Đã chạy trên mã cũ để thấy đỏ rồi xanh sau khi sửa: các test của lỗi 1–4 (mất mạng, nhân bản, hook test, vùng in), webhook có `/` cuối, thông báo lỗi bằng tiếng Việt và hai test LibreOffice bị bỏ qua oan. Các test header/cấu hình (HSTS, CSP, cảnh báo proxy, chặn chế độ thử khi chạy thật) kiểm thứ mà mã cũ không có. Các test "chèn/thay/gộp" và "lệnh In của trình duyệt" là test canh giữ (mã cũ đã đúng ở các đường này).

### Test mới đợt này
| Tệp | Nội dung |
|---|---|
| `unit/billing-client` (7) | Mất mạng: không trừ, không giao tệp, không xếp hàng "đồng bộ sau"; số dư bị sửa trong localStorage không cho tải; mất kết nối đúng lúc trừ: không tệp, lần sau gửi lại cùng `opId` nên chỉ trừ một lần; trang đã trả vẫn xuất được khi mất mạng; mỗi bản sao trang là một trang, xoay/sắp xếp không tính; đóng hộp thoại mua thì không đánh dấu đã trả |
| `e2e/13-editor-web` (viết lại) | Chặn `/api` rồi tải xuống: hiện thông báo, không có tệp, không trừ; sửa số dư trong localStorage rồi tải lại trang khi vẫn mất mạng: vẫn không tải được; có mạng lại thì tải và trừ đúng một lần; khi mất mạng vẫn tải được tài liệu chưa đổi và tài liệu chỉ gồm trang đã trả |
| `e2e/14-billing-guards` (10) | Nhân bản trang 2 lần trong trình sắp xếp trang → tệp 5 trang trừ thêm 2; xoay, di chuyển, tải lại không trừ; bản sao đưa về bằng hoàn tác/làm lại vẫn bị tính, tách tệp chỉ tính bản sao mới; chèn cùng một tệp hai lần, thay một trang bằng trang của cùng tệp, gộp một tệp với chính nó: mỗi bản sao một trang; in: vùng in (`#print-container`) không nhận trang nào khi lệnh trừ thất bại, chỉ nhận sau khi trừ; lệnh In của trình duyệt (print media) không in được gì của tài liệu; máy chủ từ chối trừ (429) thì không có tệp và thông báo bằng tiếng Việt; lỗi cổng thanh toán hiện bằng tiếng Việt; máy chủ không bật hook test (kể cả với `?e2e=1`) thì không có `window.__app`, `window.api.test` mà mở và tải tệp vẫn chạy |
| `server/static` (+2), `server/config` (+1), `server/sepay` (+1), `server/security` (thêm kiểm) | Cấu hình trang chỉ có `testHooks` khi mã khởi động máy chủ yêu cầu, không bao giờ với `NODE_ENV=production`; máy chủ từ chối `PAYMENTS_TEST_MODE` khi `NODE_ENV=production`; webhook SePay nhận cả địa chỉ có `/` ở cuối; HSTS trên HTTPS; CSP chặt cho `/admin/` và `/pay/` cả khi bật quảng cáo; cảnh báo khi có proxy mà `TRUST_PROXY=0` |

## Lỗi tìm thấy và đã sửa (đợt 19/11/2026)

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

Đã rà mọi đường xuất tệp: tải xuống, tải xuống với tên khác, trích xuất (một tệp và từng trang), tách, chuyển ảnh/văn bản/Word/HTML, nén, in của ứng dụng đều gọi `authorize()` trước và `ticket.commit()` ngay trước khi giao tệp. Gộp tệp và tạo PDF từ ảnh mở tài liệu mới (tải xuống thì tính toàn bộ trang). Lưu ảnh nhúng và tệp đính kèm chỉ lấy nội dung gốc của tệp người dùng. Trên trang tài liệu, chuột phải không trúng `<canvas>` (lớp chữ/lớp thao tác nằm trên) nên trình duyệt không cho "Lưu hình ảnh". Những chỗ còn đọc số dư lưu trong trình duyệt (kiểm nhanh trước khi dựng tệp, hộp thoại mua, số trang trên thanh tiêu đề, ẩn quảng cáo) chỉ để hiển thị: số dư bị sửa chỉ làm hộp thoại mua hiện muộn hơn, lệnh trừ ở máy chủ vẫn quyết định (test `unit/billing-client`).

## Lỗi còn lại, hạn chế và đề xuất

Không đổi vì là quyết định kinh doanh hoặc kiến trúc; ghi lại để chủ dự án cân nhắc:

- **Xử lý phía trình duyệt**: người rành JavaScript vẫn sửa được mã trên máy mình (breakpoint, ghi đè tệp) để bỏ qua bước trừ hoặc gửi số trang nhỏ hơn. Đợt này chỉ nâng độ khó (không còn đường mất mạng, không còn `window.__app`).
- **Trang miễn phí theo cookie**: mở cửa sổ ẩn danh hoặc xóa cookie là có thêm 5 trang, chỉ bị chặn bởi `FREE_IP_DAILY_PAGES` (mặc định 20 × `FREE_PAGES` = 100 trang/IP/ngày). Muốn chặt hơn thì hạ giá trị này (đánh đổi với mạng di động dùng chung IP).
- **Trang đã trả sửa tiếp vẫn miễn phí** (đúng yêu cầu "tải lại cùng trang sau khi sửa thêm không bị trừ lại"): một trang đã trả có thể bị che trắng toàn bộ rồi viết nội dung mới và tải lại không mất phí. Nếu cần, có thể giới hạn số lần tải lại miễn phí hoặc tính lại khi nội dung trang thay đổi nhiều.
- **Chuyển khoản**: chuyển thiếu rồi chuyển bù không tự cộng dồn (cả hai vào "Giao dịch cần xem", quản trị viên xác nhận tay); chuyển thừa được ghi "Khớp đơn" mà không cảnh báo; một lần chuyển ghi hai mã đơn chỉ thanh toán đơn đầu tiên.
- **Giới hạn theo IP** cho tạo đơn (40/giờ) và nhập mã khôi phục (12/giờ) có thể chặn nhầm nhiều người sau cùng một IP (CGNAT, trường học).
- Chặn `/api` và sửa số dư trong localStorage vẫn làm ẩn được quảng cáo trong trình chỉnh sửa (không xuất được tệp); trình chặn quảng cáo cũng làm được việc này.
- Chụp màn hình hoặc chọn và sao chép chữ trên trang đang xem là tính năng xem thông thường, không tính trang.

## Chưa kiểm tra được trong môi trường này

- Thanh toán thật với SePay/PayPal (kể cả sandbox) và AdSense thật: dùng chế độ giả lập có sẵn của bộ test, không gọi dịch vụ thật.
- Safari/iOS, Firefox và Chrome Android thật: test chạy trên Chromium (giả lập iPhone 13). Nên thử tay trên điện thoại thật: tải xuống, in, hộp thoại mua, hộp thoại mất mạng.
- In ra máy in thật và hộp thoại in của điện thoại (test chỉ kiểm vùng in và print media của Chromium headless).
- Build image Docker trên máy (không có Docker daemon); CI build và chạy thử image thành công.
- Chạy sau reverse proxy thật (nginx, Caddy, Cloudflare) với `TRUST_PROXY`; tải nhiều người dùng đồng thời (đã thử 20 lệnh trừ song song trên một tài khoản 5 trang: đúng 5 thành công).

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
