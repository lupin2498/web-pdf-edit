# Sổ tay kiểm thử: web-pdf-edit
<!-- Agent test-fix-bug tự cập nhật sau mỗi lần chạy. -->

## Lệnh và môi trường
- Cài: `npm ci` (Node 22.13+; máy cloud có Node 22.23). Không chạy `playwright install`: `tests/e2e/launch.mjs` tự dùng `/opt/pw-browsers/chromium` (hoặc `PW_CHROMIUM`).
- Unit + API: `npm test` (~25 giây). E2E: `npm run test:e2e` = build (~35 giây) + 140+ test (~3 phút).
- Chạy riêng: `node --test tests/unit/<tệp>.test.mjs`; `node --test --test-concurrency=1 tests/server/<tệp>.test.mjs`; e2e một tệp: `npm run build` rồi `node --test --test-concurrency=1 tests/e2e/<tệp>.test.mjs` (thêm `--test-name-pattern=...` để chạy một test).
- Đừng `npm run build` khi một lượt e2e khác đang chạy: build xóa và tạo lại `dist/`.
- Máy cloud có sẵn `pdftotext`, `pdftoppm` (poppler; không có cờ `-ppm`, PPM là mặc định), `soffice` (LibreOffice), Python PIL (chỉ để tạo dữ liệu khám phá, không dùng trong test).
- CI: `.github/workflows/ci.yml` chạy khi push nhánh `ccr-*` (job `test` 4–8 phút, job `docker` ~1 phút). Xem bằng GitHub MCP: `mcp__github__actions_list` (list_workflow_runs, lọc branch), `mcp__github__actions_get` (get_workflow_run), `mcp__github__get_job_logs` (`failed_only` + `tail_lines`; log dài bị lưu ra tệp, đọc bằng python rồi tìm "not ok").
- Kho artifact của repo đầy (CI run 9): bước upload để `continue-on-error`, giữ 3 ngày.
- Script khám phá (Playwright) đặt ở scratchpad, import bằng đường dẫn tuyệt đối `/home/user/web-pdf-edit/tests/e2e/launch.mjs`; gói npm thì import đường dẫn tuyệt đối vào `node_modules/.../dist/*.esm.js` (fontkit: `dist/browser-module.mjs`).
- Client test API (`tests/server/helpers.mjs`): `client.post(path, body)` nhận body trực tiếp; kết quả có `.json` (thuộc tính, không phải hàm).
- Repo có hook đòi không để tệp untracked: commit sổ tay cùng đợt, tệp tạm để ở scratchpad.

## Bẫy của dự án
- [2026-11-19] Hook test (`window.__app`, `window.api.test`) chỉ có khi `createApp(config, { testHooks: true })`; `launchApp`/`startServer` tự truyền. Muốn thử như bản thật: `launchApp({ serverOptions: { testHooks: false } })` (launchApp chờ `.home-card` thay vì `__app`). (8609586)
- [2026-11-19] Tính tiền phía client: số dư trong localStorage chỉ để hiển thị; mọi thao tác xuất tệp có trang chưa trả phải qua `authorize()` → `ticket.commit()` trước khi giao tệp; khóa trang là `entry.uid`. (1c229d9, 779e6f7)
- [2026-11-19] Tải lại trang khi tài liệu đang có thay đổi sẽ bật hộp hỏi beforeunload: đặt `window.__app.skipLeaveGuard = true` trước `page.reload()`.
- [2026-11-19] `node --test` đánh giá `{ skip }` lúc nạp tệp; fixture `libreoffice.pdf` chỉ sinh khi `ensureFixtures()` chạy → kiểm điều kiện trong thân test. (68c255d, aea0a4d)
- [2026-11-19] Mở tệp qua `fileUrl()` (`/__fixtures/...`) làm tên tab bị mã hóa phần trăm nếu tên có dấu — chỉ là hiện tượng của đường test.
- [2026-11-19] Tải xuống ghi đè bản giữ trong bộ nhớ (vfs) của chính đường dẫn tệp (giống "lưu đè" bản Windows): sau khi tải tệp mở từ `fileUrl(x)`, đọc lại `fileUrl(x)` trả về bản đã tải. Test cần tệp gốc thì dùng fixture chưa tải trong cùng tệp test.
- [2026-11-19] Lỗi chủ ý (route trả 429/502) làm app ghi `console.error` và trình duyệt ghi "status of 429": test "no errors were logged" phải lọc đúng các dòng đó.
- [2026-11-19] `pageBox()` của launch.mjs lấy `.page` đầu tiên trong DOM, kể cả của thẻ đang ẩn: khi mở nhiều tài liệu dùng `${ACTIVE} .page`.
- [2026-11-19] Site có `scroll-behavior: smooth`: test cuộn phải dùng `behavior: 'instant'` và chờ khung hình. (0ac9d1a, 60e1be9)
- [2026-11-19] Đích build Chrome 100 / Firefox 100 / Safari 15.4: không dùng `new OffscreenCanvas()` (dùng `createCanvas()`), `color-mix()` chỉ trong `@supports`. (dee0d17, 48b8b0d)
- [2026-11-19] Giả lập vùng an toàn: CDP `Emulation.setSafeAreaInsetsOverride` chạy được trên Chromium của máy cloud. (a709fea)
- [2026-11-19] Tạo PDF có lớp chữ NFD bằng pdf-lib không được (fontkit ghép dấu kể cả khi tắt `ccmp`); sửa ToUnicode thủ công thì pdf.js tính độ rộng mục chữ khác → tìm kiếm NFD chỉ có unit test.

## Bản đồ phủ
- Tính trang phía client (`src/web/billing.js`): unit `billing-client`; e2e 10, 13, 14 (mất mạng, bản sao trang, in, lệnh In của trình duyệt, hook test, lỗi máy chủ).
- Máy chủ: API 134 test. Đồng thời: 20 lệnh trừ song song → đúng 5 thành công, 5 lần hoàn tất cùng một đơn thử → cộng 1 lần (đã thử tay, chưa thành test).
- Ảnh: unit `image-orientation`; e2e 15 (EXIF, thiếu OffscreenCanvas, ảnh hỏng ở 3 nút chọn ảnh, toast). Đã thử tay: CMYK, 16 bit, xen kẽ, bảng màu trong suốt, RGBA, GIF, WebP, BMP đều đúng; TIFF chỉ Safari đọc được.
- Tìm kiếm/biên tập: unit `search` (NFD, hoa/thường, nguyên từ, hai mục chữ); e2e 05.
- Khả năng truy cập: e2e 16 (tên điều khiển, tương phản sáng/tối của trình chỉnh sửa và trang công khai, giữ focus trong hộp thoại).
- Giao diện điện thoại: e2e 12 (kể cả vùng an toàn ngang/dọc); xoay màn hình khi mở tài liệu và hộp thoại mua đã thử tay (không lỗi).
- Trang công khai: 35 trang, liên kết nội bộ, JSON-LD, h1, lang đã quét bằng script (chưa thành test); CSS dự phòng cho trình duyệt thiếu `color-mix()` có unit `css-fallbacks`.
- Còn thiếu: e2e chuyển HTML/Word khi mất mạng (logic chung đã có unit); Firefox/Safari thật.

## Việc còn treo
- [ ] Safari/iOS (nhất là iOS 15–16.1), Firefox và trình duyệt trong Zalo/Messenger thật chưa chạy (chỉ Chromium và giả lập).
- [ ] Thanh toán thật SePay/PayPal sandbox chưa thử (chỉ giả lập).
- [ ] Đề xuất cho chủ dự án (quyết định kinh doanh, chưa làm): giới hạn trang miễn phí theo IP mặc định 100/ngày cho phép mở cửa sổ ẩn danh để lấy thêm trang; chuyển khoản thiếu rồi bù không tự cộng dồn; chuyển thừa không được đánh dấu cần xem; tìm kiếm không dấu; hướng dẫn mở bằng Chrome/Safari khi chạy trong Zalo/Messenger.

## Ghi nhanh
- (trống)

## Nhật ký
- 2026-11-19 | nhánh ccr-fb72b1a3-sbp81b | phạm vi: 3 lỗi lọt (mất mạng, nhân bản, window.__app) + đợt mở rộng toàn bộ danh mục (tính tiền, thanh toán, bảo mật, ảnh, trình duyệt cũ, truy cập, điện thoại, CI) | unit 52, API 134, e2e 140+ đều xanh | sửa 25 lỗi (2 nghiêm trọng, 6 cao) | 1 lần đỏ do test chập chờn (quảng cáo, đã làm bền), 0 do môi trường | ~2 giờ
