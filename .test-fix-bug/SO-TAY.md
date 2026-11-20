# Sổ tay kiểm thử: web-pdf-edit
<!-- Agent test-fix-bug tự cập nhật sau mỗi lần chạy. -->

## Đợt 2 đang ở đâu
<!-- Cập nhật sau mỗi cụm việc để lần chạy sau (kể cả agent khác) tiếp tục được. Xóa mục này khi đợt 2 kết thúc và chuyển nội dung còn giá trị xuống các mục dưới. -->
Cập nhật: 2026-11-20 20:09 UTC, HEAD 46c7dfb (đã push, cây làm việc sạch). Lời giao việc: phản biện đợt 1 (A), lấp chỗ thiếu (B), 10 hạng mục mới (C1–C10), trước khi chạy thật có thu tiền. Mọi việc xong đều đã commit + push; phần dưới ghi cái gì còn lại.
- **Lỗi lọt đợt 1 (làm đúng hướng dẫn thì máy chủ không khởi động)**: XONG (9300164..d67fcb5).
- **A – phản biện đợt 1**: XONG. Máy chủ: 53 đột biến (d1472a1). Trình duyệt: lỗi mất thay đổi khi sửa trong lúc đang trừ trang (354782c); 26 đột biến ở các chốt tính trang: 16 đỏ sẵn bởi e2e, 2 đỏ bởi unit `billing-client`, 7 sống sót (Word, nén, trích một tệp, trích tệp riêng, ảnh→PDF không coi là mới, làm phẳng không đánh dấu đã sửa, tải miễn phí đánh dấu mọi trang đã trả) → `tests/e2e/21-export-gates.test.mjs` (d4262f5) làm đỏ cả 7; 1 tương đương (`paidKeys` khi số trang lệch: uid mới nên không khớp).
- **B**: XONG (998d562 đồng thời + giết máy chủ; 2585c45 HTML/Word/văn bản khi mất mạng).
- **C1 triển khai/vận hành**: XONG. Còn: ghi vào README rằng đơn trả sau bản sao lưu cuối phải cộng lại bằng tay; các chỉnh sửa cho hướng dẫn 15 bước nằm ở cuối mục này.
- **C2 PDF độc hại**: XONG (b523af2, `tests/e2e/19-hostile-pdf.test.mjs`, `tests/fixtures/hostile.mjs`). Mã vốn an toàn; test canh giữ.
- **C3 "tệp không rời máy"**: XONG (e5143e0, `tests/e2e/18-third-party.test.mjs` với thẻ giả thay GA/AdSense).
- **C4 PDF hỏng/cực lớn**: XONG (4516d08..3fc7d27, `tests/e2e/22-odd-files.test.mjs`, `tests/fixtures/odd-pdfs.mjs`). Sửa: rò bộ nhớ khi đóng tài liệu (ô quảng cáo giữ cả khung xem + byte của tệp: +20 MB mỗi lần mở/đóng tệp 20 MB), worker pdf.js sống mãi sau tệp bị từ chối, tab dở dang khi lỗi ở trang đầu, tệp 0 trang mở ra trình soạn trống, thông báo thư viện bằng tiếng Anh, xoay trang có /Rotate 45. Không sửa (giới hạn thư viện): trang có 50.000 lệnh `q` lồng nhau pdf.js vẽ mất ~1 phút (tab vẫn phản hồi); tệp 576 MB vẫn mở/lưu được trên máy tính nhưng đỉnh bộ nhớ ~7 lần cỡ tệp → điện thoại sẽ không kham nổi tệp >100 MB (chưa kiểm trên máy thật).
- **C5 quét bundle**: XONG (bd91af5, `tests/e2e/20-browser-support.test.mjs`); tìm ra worker pdf.js có khối `static {}` (Safari < 16.4 không mở được PDF nào), đã cho build hạ cú pháp.
- **C6 máy chủ**: XONG. Dò khóa (dba9422), phình DB (fe6add5), nhật ký (81249ba), đầu vào thù địch (a0b4acc), trang quản trị với 30.000 đơn (2d49371: tìm đơn theo mã, báo khi danh sách bị cắt; `tests/server/admin-scale.test.mjs`, `fillBusyShop()` trong `tests/server/helpers.mjs`).
- **C7 tài liệu SePay/PayPal**: XONG trong giới hạn — `docs.sepay.vn`, `developer.sepay.vn`, `developer.paypal.com` nằm ngoài mạng cho phép (curl 403, WebFetch ENOTFOUND); đối chiếu qua kết quả tìm kiếm web: SePay khớp (Authorization: Apikey, HMAC `timestamp.body`, `{"success":true}`, gửi lại tối đa 8 lần trong ~33 phút khi không nhận 2xx); PayPal mới xác nhận được một phần. Thêm eb80619 (SePay gửi không phải JSON thì báo ở trang quản trị).
- **C8 trình duyệt nhúng**: XONG (2e4aefe), chưa kiểm trên app thật.
- **C9 engine khác Chromium**: CHƯA THỬ (apt có `webkit2gtk-driver` 2.52; Firefox không tải được). Giới hạn ~45 phút; không chạy `playwright install`. Kết quả ghi vào TEST_REPORT.md mục "Chưa kiểm được".
- **C10**: XONG. Hai ngôn ngữ (8391bc1); chỉ bàn phím: thẻ tài liệu (fac98ef), hộp thoại và focus (2512fa2), menu (b2b48c9), viền vùng tài liệu (b733622), tệp gần đây (6db38ad); phóng to 200 % (3d35c28, không cần sửa); vùng chạm (d820326). Chưa làm được: tạo chú thích/chữ ký bằng bàn phím (cần thiết kế lại, ghi ở báo cáo U12).
- **Được phép làm thêm (b)**: trang quản trị thấy chuyển thừa và PayPal PENDING: XONG (0ff8ad3).
- **Đã viết** (46c7dfb): `TEST_REPORT.md` đợt 2 (bảng lỗi tách nhóm, phát hiện chưa sửa, câu chữ đề xuất cho chính sách/điều khoản/bảng giá, chỉnh sửa hướng dẫn 15 bước), `CLAUDE.md`, README (việc làm tay sau khôi phục). **Còn lại**: thử C9; cập nhật báo cáo theo kết quả; bước 8 của sổ tay + `KINH-NGHIEM-CHUNG.md`; lượt chạy đầy đủ cuối và đọc CI của commit cuối.
- **Chỉnh sửa cho hướng dẫn 15 bước** (để báo chủ dự án): bước 6 clone nhánh `ccr-fb72b1a3-sbp81b` (nhánh mặc định còn là bản cũ; repo riêng tư nên cần token GitHub), thêm `chmod 600 .env`, sửa dòng `HOST=` có sẵn (không còn bị chú thích), chạy thử bằng tay `NODE_ENV=production node server/index.mjs`; bước 7 thêm `RestartSec=3` và `RestartPreventExitStatus=78`, xem `systemctl status pdfedit --no-pager -l` sau mỗi lần restart; bước 9 ba dòng `BANK_*` nay để trống sẵn, khóa SePay từ 16 ký tự, chọn kiểu dữ liệu webhook là `application/json`; bước 11 không dùng SePay thì dòng nhắc "xác nhận thủ công" vẫn còn (không phải lỗi); bước 12 `ADSENSE_CLIENT` phải có `ca-`, sai thì dịch vụ dừng với mã 78; bước 15 khôi phục phải `chown pdfedit` tệp DB, cập nhật nên `systemctl stop` trước khi build, `/healthz` trả 503 khi DB không ghi được hoặc đĩa còn dưới 8 MB; gõ sai mã quản trị 20 lần bị khóa 1 giờ theo IP.
- **Test chập chờn đã sửa**: `sitemap and robots` đỏ khi cổng thử chứa "404" (68e3584); test trang quản trị chờ nhầm khung cũ (50dc979).
- **Tự gây rồi tự bắt**: b39a4ee (dọn tab khi mở lỗi) gỡ nhầm tab cuối khi người dùng đóng tab đang mở → bbed35c. fba728e (đầu trang quản trị) vừa khít theo phông máy thử, CI đỏ 3 lượt (41–43) vì thừa 1 px → 50dc979. **Sau mỗi lần push phải đọc CI**, đừng để dồn.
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
- [2026-11-20] Đột biến phía trình duyệt: `<scratchpad>/mut/client-mut2.py <worktree> <phần> <số phần> [tên...]` (build `--dev`, chạy từng tệp e2e theo thứ tự dễ đỏ nhất, dừng ở tệp đầu tiên đỏ; hai worktree chạy song song): 24 đột biến hết ~20 phút thay vì ~6 phút mỗi cái. Đột biến ở `src/web/billing.js` phải chạy cả unit `billing-client` rồi mới kết luận "sống sót".
- [2026-11-20] Tìm rò bộ nhớ: CDP `HeapProfiler.collectGarbage` rồi `Performance.getMetrics` (Nodes, JSEventListeners) và `Runtime.getHeapUsage().backingStorageSize` (bộ nhớ ArrayBuffer = byte của tệp). Tìm ai giữ: build `--dev` (giữ tên lớp) ở worktree riêng, `HeapProfiler.takeHeapSnapshot`, BFS từ gốc bỏ cạnh weak tới đối tượng `DocView` (script `<scratchpad>/c4/retainers.mjs`, ~60 dòng).
- [2026-11-20] Tệp thử >100 MB: `route.fulfill` của Playwright làm sập trang; mở bằng hộp chọn tệp `chooser.setFiles(<đường dẫn>)`. `window.api.test.downloads()` chỉ giữ 50 mục cuối.

- [2026-11-20] Mã dọn dẹp sau `await` phải kiểm đối tượng còn thuộc về mình: `this.tabs.splice(this.tabs.indexOf(tab), 1)` với `indexOf` = -1 gỡ phần tử CUỐI. Tái hiện chắc chắn việc "đóng tab khi đang mở" trong e2e: bọc `app.activate` rồi `queueMicrotask(() => app.closeTab(tab))` (lúc đó trang đầu đang được đọc, worker chưa thể trả lời).
- [2026-11-20] Test bố cục không được phụ thuộc phông của máy: chạy thêm một lượt với phông rộng hơn hẳn (`Courier New, monospace`) — phông của runner CI khác máy cloud. Chờ phần tử sau khi đổi khung phải dùng bộ chọn riêng của khung mới (`.panel:has(h2:has-text(...)) ...`), bộ chọn chung khớp ngay với khung cũ.
- [2026-11-20] Đo vùng chạm/hộp thoại: đợi `getAnimations()` xong (hộp thoại có hiệu ứng `scale(0.97)` làm kích thước đo được nhỏ đi 3 %).
- [2026-11-20] Diễn tập khôi phục từ bản sao lưu cũ: tài khoản có trước bản sao lưu giữ mã, mất số trang mua sau đó; người mua lần đầu sau bản sao lưu mất cả tài khoản, mã khôi phục, mã đơn (trình duyệt của họ chưa có tài khoản cho tới lần xuất tệp/tạo đơn kế tiếp) → cách cứu ghi ở README bước 6.
- [2026-11-20] Khi tách commit: chỉ dùng `git add`, `git restore --staged`, công cụ ở `<scratchpad>/wip/`; không bao giờ `git stash`/`checkout --`/`reset --hard` khi cây làm việc còn việc chưa commit (một lần gõ nhầm `git stash … drop` đã bị hệ thống quyền chặn, nếu không sẽ mất toàn bộ phần đang làm).

## Nhật ký
- 2026-11-19 (tiếp) | nhánh ccr-fb72b1a3-sbp81b | phạm vi: SEO/trang công khai, Docker, cấu hình, vòng đời, biểu mẫu, ảnh trong PDF, giới hạn canvas iOS, thanh toán hết hạn | unit 56, API 134, e2e 148 | sửa thêm 7 lỗi (2 cao) + 1 test cấu trúc trang | 0 lần đỏ do môi trường | ~1 giờ
- 2026-11-19 | nhánh ccr-fb72b1a3-sbp81b | phạm vi: 3 lỗi lọt (mất mạng, nhân bản, window.__app) + đợt mở rộng toàn bộ danh mục (tính tiền, thanh toán, bảo mật, ảnh, trình duyệt cũ, truy cập, điện thoại, CI) | unit 52, API 134, e2e 140+ đều xanh | sửa 25 lỗi (2 nghiêm trọng, 6 cao) | 1 lần đỏ do test chập chờn (quảng cáo, đã làm bền), 0 do môi trường | ~2 giờ
