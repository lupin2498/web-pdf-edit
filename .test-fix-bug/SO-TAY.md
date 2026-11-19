# Sổ tay kiểm thử: web-pdf-edit
<!-- Agent test-fix-bug tự cập nhật sau mỗi lần chạy. -->

## Lệnh và môi trường
- Cài: `npm ci` (Node 22.13+; máy cloud có Node 22.23). Không chạy `playwright install`: `tests/e2e/launch.mjs` tự dùng `/opt/pw-browsers/chromium` (hoặc `PW_CHROMIUM`).
- Unit + API: `npm test` (~20 giây). E2E: `npm run test:e2e` = build (~35 giây) + 130 test (~2 phút 30 giây).
- Chạy riêng: `node --test tests/unit/billing-client.test.mjs`; `node --test --test-concurrency=1 tests/server/static.test.mjs`; e2e một tệp: `npm run build` rồi `node --test --test-concurrency=1 tests/e2e/14-billing-guards.test.mjs`.
- Máy cloud có sẵn `pdftotext` và `soffice` (LibreOffice): mọi test unit đều chạy, không bỏ qua.
- CI: `.github/workflows/ci.yml` chạy khi push nhánh `ccr-*` (job `test` ~8 phút, job `docker` ~1 phút). Xem bằng GitHub MCP: `mcp__github__actions_list` (list_workflow_runs, lọc branch), `mcp__github__actions_get` (get_workflow_run), `mcp__github__get_job_logs`.
- Script khám phá (Playwright) đặt ở scratchpad, import bằng đường dẫn tuyệt đối `/home/user/web-pdf-edit/tests/e2e/launch.mjs`; gói npm thì import đường dẫn tuyệt đối vào `node_modules/.../dist/*.esm.js` (script ngoài repo không thấy node_modules).
- Client test API (`tests/server/helpers.mjs`): `client.post(path, body)` nhận body trực tiếp; kết quả có `.json` (thuộc tính, không phải hàm).

## Bẫy của dự án
- [2026-11-19] Hook test (`window.__app`, `window.api.test`) chỉ có khi `createApp(config, { testHooks: true })`; `launchApp`/`startServer` tự truyền. Muốn thử như bản thật: `launchApp({ serverOptions: { testHooks: false } })` (launchApp chờ `.home-card` thay vì `__app`). (bằng chứng: 8609586)
- [2026-11-19] Tính tiền phía client: số dư trong localStorage chỉ để hiển thị; mọi thao tác xuất tệp có trang chưa trả phải qua `authorize()` → `ticket.commit()` trước khi giao tệp; khóa trang là `entry.uid`. (1c229d9, 779e6f7)
- [2026-11-19] Tải lại trang khi tài liệu đang có thay đổi sẽ bật hộp hỏi beforeunload: đặt `window.__app.skipLeaveGuard = true` trước `page.reload()`.
- [2026-11-19] `node --test` đánh giá `{ skip }` lúc nạp tệp; fixture `libreoffice.pdf` chỉ sinh khi `ensureFixtures()` chạy → kiểm điều kiện trong thân test. (68c255d)
- [2026-11-19] Mở tệp qua `fileUrl()` (`/__fixtures/...`) làm tên tab bị mã hóa phần trăm nếu tên có dấu — chỉ là hiện tượng của đường test, tệp chọn thật (`/local/...`) hiển thị đúng.
- [2026-11-19] Tải xuống ghi đè bản giữ trong bộ nhớ (vfs) của chính đường dẫn tệp (giống "lưu đè" bản Windows): sau khi tải tệp mở từ `fileUrl(x)`, đọc lại `fileUrl(x)` trả về bản đã tải chứ không phải fixture gốc. Test cần tệp gốc thì dùng fixture chưa tải trong cùng tệp test.
- [2026-11-19] Lỗi chủ ý (route trả 429/502) làm app ghi `console.error` và trình duyệt ghi "status of 429": test "no errors were logged" phải lọc đúng các dòng đó.

## Bản đồ phủ
- Tính trang phía client (`src/web/billing.js`): unit `tests/unit/billing-client.test.mjs` (mất mạng, số dư giả trong localStorage, opId gửi lại, bản sao trang, paywall đóng); e2e 10, 13, 14.
- Các đường xuất tệp: tải xuống, tải với tên khác, trích xuất, tách, ảnh/văn bản/Word/HTML, nén, in (app) có e2e trừ trang; lệnh In của trình duyệt (`page.pdf()`) có e2e 14; bản sao trang qua nhân bản, chèn lại, thay thế, gộp có e2e 14. Còn thiếu: e2e cho chuyển HTML/Word khi mất mạng (logic chung đã có unit).
- Máy chủ: API 133 test (usage, orders, SePay, PayPal, admin, security, static, config, db). Đồng thời: 20 lệnh trừ song song → đúng 5 thành công, 5 lần hoàn tất cùng một đơn thử → cộng 1 lần (đã thử tay, chưa thành test).
- Giao diện: điện thoại (iPhone 13 giả lập), tối/sáng, vi/en có e2e 11, 12; hộp thoại mất mạng đã xem ảnh chụp.

## Việc còn treo
- [ ] Safari/iOS và Firefox thật chưa chạy (chỉ Chromium).
- [ ] Thanh toán thật SePay/PayPal sandbox chưa thử (chỉ giả lập).
- [ ] Đề xuất cho chủ dự án (chưa làm vì là quyết định kinh doanh): giới hạn trang miễn phí theo IP mặc định 100/ngày cho phép mở cửa sổ ẩn danh để lấy thêm trang; chuyển khoản thiếu rồi bù không tự cộng dồn; chuyển thừa không được đánh dấu cần xem.

## Ghi nhanh
- Đợt mở rộng (không giới hạn thời gian): lỗi mới tìm thấy và đã sửa: ảnh EXIF xoay (dc430d8), thiếu OffscreenCanvas trên Safari < 16.4 (dee0d17), giá trị mẫu .env trong production (d2ffe86), nút chỉ có biểu tượng không có tên (b16940a), vùng an toàn tai thỏ (a709fea), tìm kiếm chữ tổ hợp NFD (003582c), ảnh không đọc được (f4647fe), cộng trang hai lần ở trang quản trị (3caf1cc).
- CI run 9 đỏ vì test quảng cáo AdSense nhảy thẳng xuống cuối trang (site có `scroll-behavior: smooth`): cuộn từng đoạn bằng `scrollTo({ behavior: 'instant' })` (0ac9d1a). Kho artifact của repo đã đầy: bước upload để `continue-on-error`, giữ 3 ngày.
- Giả lập vùng an toàn: CDP `Emulation.setSafeAreaInsetsOverride` chạy được trên Chromium của máy cloud.
- Ảnh thử (CMYK, 16 bit, xen kẽ, bảng màu trong suốt, GIF, WebP, BMP) đều ra đúng màu; TIFF thì Chromium không đọc được (chỉ báo lỗi rõ).
- Sinh PDF có lớp chữ NFD bằng pdf-lib không được (fontkit tự ghép dấu); sửa ToUnicode thủ công thì pdf.js tính độ rộng mục chữ khác → chỉ giữ unit test cho tìm kiếm NFD.

## Nhật ký
- 2026-11-19 | nhánh ccr-fb72b1a3-sbp81b | phạm vi: 3 lỗi lọt (mất mạng, nhân bản, window.__app) + săn lỗi tính tiền/thanh toán/bảo mật | unit 45/45, API 133/133, e2e 130/130 | sửa 11 lỗi (2 nghiêm trọng, 3 cao) | 0 lần đỏ do môi trường | ~1 giờ
