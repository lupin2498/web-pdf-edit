# Sổ tay kiểm thử: web-pdf-edit
<!-- Agent test-fix-bug tự cập nhật sau mỗi lần chạy. -->

## Đợt 2 đang ở đâu
<!-- Cập nhật sau mỗi cụm việc để lần chạy sau (kể cả agent khác) tiếp tục được. Xóa mục này khi đợt 2 kết thúc và chuyển nội dung còn giá trị xuống các mục dưới. -->
Cập nhật: 2026-11-20 14:40 UTC, HEAD d1472a1 (đã push). Lời giao việc: phản biện đợt 1 (A), lấp chỗ thiếu (B), 10 hạng mục mới (C1–C10), trước khi chạy thật có thu tiền.
- **Lỗi lọt đợt 1 (làm đúng hướng dẫn thì máy chủ không khởi động)**: XONG, 9300164..d67fcb5. `.env.example` dùng được ngay, giá trị mẫu bị bỏ qua kèm cảnh báo, lỗi cấu hình thoát mã 78 bằng tiếng Việt, README có mục triển khai đã diễn tập, `tests/server/deploy.test.mjs` đọc README.
- **A – phản biện đợt 1**: phía máy chủ XONG (53 đột biến ở chốt tính tiền/thanh toán, bổ sung test cho 4 chốt chưa ai canh, d1472a1). Phía trình duyệt: ĐANG DỞ — đã rà mã các đường xuất tệp; CHƯA chạy đột biến "bỏ `ticket.commit()`" cho 11 đường xuất (tải xuống, tên khác, ảnh, văn bản, Word, HTML, in, nén, trích xuất, tách, gộp).
- **B**: test đồng thời + giết máy chủ XONG (998d562). E2E chuyển HTML/Word khi mất mạng: CHƯA.
- **C1 triển khai/vận hành**: XONG (systemd 255 thật trong container, Caddy 2.6.2, cron sao lưu, khôi phục, nâng cấp từ DB của b64bd33, đĩa đầy, DB bị khóa, nhật ký). Còn: ghi vào README rằng đơn trả sau bản sao lưu cuối phải cộng lại bằng tay.
- **C2 PDF độc hại**: đã viết `tests/fixtures/hostile.mjs`; e2e CHƯA viết. Rà mã: giao diện dựng bằng text node, pdf.js lọc `javascript:`; cần test canh.
- **C3 "tệp không rời máy"**: ĐANG DỞ trong cây làm việc (tên thẻ không mang tên tệp khi có mã bên thứ ba, liên kết trong PDF, liên kết tải xuống trong shadow root, cờ `thirdParty`); còn thiếu e2e với "thẻ giả" ghi lại tiêu đề/URL/liên kết bấm.
- **C4 PDF hỏng/cực lớn**: CHƯA.
- **C5 quét bundle tìm API/CSS mới hơn đích build**: CHƯA.
- **C6 máy chủ**: XONG phần dò khóa (dba9422), phình DB (fe6add5), nhật ký (81249ba). CHƯA: test fuzz JSON/SQL injection/open redirect/chèn header, quản trị với 10.000+ đơn.
- **C7 đối chiếu tài liệu SePay/PayPal**: proxy chặn `docs.sepay.vn`, `developer.paypal.com`; chưa thử công cụ WebFetch.
- **C8 trình duyệt nhúng**: ĐANG DỞ (mã + unit test xong; `tests/e2e/17-inapp-browser.test.mjs` phải chờ lưu xong mới nhân bản trang).
- **C9 engine khác Chromium**: CHƯA (apt có `webkit2gtk-driver`; Firefox không tải được qua proxy).
- **C10**: test đủ khóa/tham số hai ngôn ngữ đã viết (`tests/unit/locales.test.mjs`, chưa commit); bàn phím, phóng to 200%, vùng chạm: CHƯA.
- **Phát hiện chưa sửa xong**: (1) sửa tài liệu trong lúc lệnh trừ trang đang chờ máy chủ thì thay đổi đó mất khi tệp tải xong (đã có bản sửa trong cây làm việc: `changeStamp()` ở `session.js`, cần e2e); (2) dò `ADMIN_TOKEN`/khóa SePay đã chặn nhưng quản trị viên gõ sai 20 lần bị khóa 1 giờ (ghi vào báo cáo); (3) thẻ đang mở trước lúc triển khai bản mới có thể không nạp được chunk cũ (chưa kiểm).
- **Hạ tầng thử** (dockerd, container systemd, Caddy, người dùng `pdfedit`) đã mất sau lần ngắt lúc 09:34 UTC; dựng lại theo mục "Ghi nhanh" khi cần.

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
- [2026-11-19] Các test trong một tệp e2e dùng chung một trang: test đổi thẻ ribbon (Chuyển đổi, Công cụ) phải bấm lại thẻ "home" ở cuối, không thì test sau không thấy nút (`addImage`...). (a3dbb1a)
- [2026-11-19] Đẩy đồng hồ máy chủ trong e2e: `startServer(env, { clock: () => Date.now() + late })` rồi `launchApp({ server })` (đơn hết hạn, giới hạn theo giờ). (a891a56)
- [2026-11-19] Giới hạn canvas của Safari iOS giả lập bằng `IOS_CANVAS_LIMIT` trong `tests/e2e/15-images.test.mjs`; mọi canvas vẽ ảnh/trang cỡ gốc dùng `drawableCanvas()` của `image-tools.js`, JPEG lấy từ PDF đi qua `jpegAsStored()`. (40f0a63, a3dbb1a)
- [2026-11-19] Tạo PDF có lớp chữ NFD bằng pdf-lib không được (fontkit ghép dấu kể cả khi tắt `ccmp`); sửa ToUnicode thủ công thì pdf.js tính độ rộng mục chữ khác → tìm kiếm NFD chỉ có unit test.

## Bản đồ phủ
- Tính trang phía client (`src/web/billing.js`): unit `billing-client` (kể cả mất câu trả lời rồi thêm trang); e2e 10, 13, 14 (mất mạng, bản sao trang, in, lệnh In của trình duyệt, hook test, lỗi máy chủ).
- Máy chủ: API 134 test. Đồng thời: 20 lệnh trừ song song → đúng 5 thành công, 5 lần hoàn tất cùng một đơn thử → cộng 1 lần (đã thử tay, chưa thành test).
- Ảnh: unit `image-orientation`, `image-shrink`; e2e 15 (EXIF khi nhúng và JPEG EXIF nằm sẵn trong PDF khi nén/xuất HTML, thiếu OffscreenCanvas, giới hạn canvas iOS cho ảnh lớn/nén/chuyển ảnh/in, ảnh hỏng ở 3 nút chọn ảnh, toast). Đã thử tay: CMYK, 16 bit, xen kẽ, bảng màu trong suốt, RGBA, GIF, WebP, BMP đều đúng; TIFF chỉ Safari đọc được.
- Tìm kiếm/biên tập: unit `search` (NFD, hoa/thường, nguyên từ, hai mục chữ); e2e 05.
- Khả năng truy cập: e2e 16 (tên điều khiển, tương phản sáng/tối của trình chỉnh sửa và trang công khai, giữ focus trong hộp thoại).
- Giao diện điện thoại: e2e 12 (kể cả vùng an toàn ngang/dọc); xoay màn hình khi mở tài liệu và hộp thoại mua đã thử tay (không lỗi).
- Trang công khai: e2e 11 kiểm tiêu đề, mô tả, h1, JSON-LD, canonical, hreflang hai chiều, liên kết nội bộ của mọi trang; CSS dự phòng cho trình duyệt thiếu `color-mix()` có unit `css-fallbacks`.
- Thanh toán: e2e 10 (SePay, đơn hết hạn rồi tiền về muộn, mã khôi phục ở màn hình thành công, cảnh báo khi khôi phục mã khác), 11 (PayPal giả lập kèm mã khôi phục, quản trị xác nhận tay); API 134.
- Còn thiếu: e2e chuyển HTML/Word khi mất mạng (logic chung đã có unit); Firefox/Safari thật.

## Việc còn treo
- [ ] Safari/iOS (nhất là iOS 15–16.1), Firefox và trình duyệt trong Zalo/Messenger thật chưa chạy (chỉ Chromium và giả lập).
- [ ] Thanh toán thật SePay/PayPal sandbox chưa thử (chỉ giả lập).
- [ ] iPhone thật: "Ảnh sang PDF" với ảnh 24/48 MP chụp dọc, nén bản quét 600 dpi, chuyển trang A1 sang ảnh (giới hạn canvas mới chỉ giả lập).
- [ ] Đề xuất cho chủ dự án (quyết định kinh doanh, chưa làm): giới hạn trang miễn phí theo IP mặc định 100/ngày cho phép mở cửa sổ ẩn danh để lấy thêm trang; chuyển khoản thiếu rồi bù không tự cộng dồn; chuyển thừa không được đánh dấu cần xem; tìm kiếm không dấu; hướng dẫn mở bằng Chrome/Safari khi chạy trong Zalo/Messenger; chính sách bảo mật nói "nếu bạn bật" ghi nhớ tệp gần đây trong khi tùy chọn bật sẵn, chưa nhắc Google Analytics và nội dung chuyển khoản lưu kèm đơn; webhook PayPal cho capture `PENDING`.

## Ghi nhanh
- [2026-11-20] Máy cloud: `apt-get update` + `apt-get install -y caddy sqlite3` chạy được (Caddy 2.6.2, đúng bản của Ubuntu 24.04). Docker daemon bật tay được: `nohup dockerd > <scratchpad>/dockerd.log 2>&1 &` (nhớ tắt cuối phiên); `docker pull` qua proxy được, nhưng `docker build` có bước `npm ci` thì không (container build không có CA của proxy) → dựng image chỉ gồm tầng runtime của Dockerfile từ `dist/` build sẵn (`-f <scratchpad>/Dockerfile.runtime`, kèm `.dockerignore` riêng không loại `dist`).
- [2026-11-20] systemd thật để thử unit, `systemctl status`, journal, cron: image `ubuntu:24.04` + `systemd systemd-sysv cron caddy sqlite3`, chạy `docker run -d --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw --tmpfs /run --tmpfs /run/lock -v /opt/node22:/opt/node22:ro <image>` (CMD `/sbin/init`); Node gắn từ máy ngoài, `node_modules` chép bằng tar (container không có mạng cho npm).
- [2026-11-20] Thử qua reverse proxy: Caddyfile của hướng dẫn + `tls internal`, tên miền thử ghi vào `/etc/hosts`; curl phải có `--noproxy '*' -k` (không thì đi qua proxy của phiên và bị 403), Chromium của Playwright cần `args: ['--no-proxy-server']` và `ignoreHTTPSErrors`. IP nguồn khác: `curl --interface 127.0.0.2`.
- [2026-11-20] Proxy của phiên chặn `deb.nodesource.com`, `developer.paypal.com`, `docs.sepay.vn`, `sepay.vn` (403): không kiểm được lệnh cài Node của hướng dẫn và tài liệu SePay/PayPal bằng curl.
- [2026-11-20] Repo GitHub đang riêng tư và nhánh mặc định là `ccr-27255c8e-9intxm` (bản trước đợt 1): `git clone` trên máy chủ cần token; mã đã sửa nằm ở `ccr-fb72b1a3-sbp81b`.
- [2026-11-20] Test chạy máy chủ như tiến trình con (`tests/server/deploy.test.mjs`): khi bộ test chạy bằng root (máy cloud), tiến trình con chạy bằng uid 65534 để quyền tệp có ý nghĩa; trên CI (không phải root) chạy bằng chính người dùng đó. SQLite tạo `-wal`/`-shm` với quyền của tệp chính: sửa quyền phải làm cho cả thư mục.

## Nhật ký
- 2026-11-19 (tiếp) | nhánh ccr-fb72b1a3-sbp81b | phạm vi: SEO/trang công khai, Docker, cấu hình, vòng đời, biểu mẫu, ảnh trong PDF, giới hạn canvas iOS, thanh toán hết hạn | unit 56, API 134, e2e 148 | sửa thêm 7 lỗi (2 cao) + 1 test cấu trúc trang | 0 lần đỏ do môi trường | ~1 giờ
- 2026-11-19 | nhánh ccr-fb72b1a3-sbp81b | phạm vi: 3 lỗi lọt (mất mạng, nhân bản, window.__app) + đợt mở rộng toàn bộ danh mục (tính tiền, thanh toán, bảo mật, ảnh, trình duyệt cũ, truy cập, điện thoại, CI) | unit 52, API 134, e2e 140+ đều xanh | sửa 25 lỗi (2 nghiêm trọng, 6 cao) | 1 lần đỏ do test chập chờn (quảng cáo, đã làm bền), 0 do môi trường | ~2 giờ
