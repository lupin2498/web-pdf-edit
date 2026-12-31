# PDF Edit Online

Trang web chỉnh sửa PDF trực tuyến, xây dựng từ ứng dụng [pdf-edit](https://github.com/lupin2498/pdf-edit) cho Windows: cùng bộ máy chỉnh sửa, chạy ngay trên trình duyệt. Trang kiếm tiền bằng **quảng cáo** và **bán gói trang**: mỗi người dùng có **5 trang miễn phí**, sau đó mua gói trang để tiếp tục tải xuống, in và chuyển đổi.

Tệp PDF được xử lý hoàn toàn trên máy người dùng (không tải lên máy chủ). Máy chủ chỉ phục vụ trang web, đếm số trang đã dùng và xử lý thanh toán.

## Tính năng

**Trình chỉnh sửa** (`/app/`, giống bản Windows)
- Sửa trực tiếp văn bản (giữ phông, cỡ chữ, màu, tiếng Việt) và hình ảnh có sẵn; thêm chữ, ảnh, liên kết, che trắng, cắt trang.
- **Sửa chữ trên PDF scan** (ảnh chụp văn bản): chữ được nhận dạng ngay trên máy, bấm vào từng dòng để sửa; từ không sửa giữ nguyên nét in, từ mới viết bằng phông, cỡ và màu gần giống. Dùng được với bảng và biểu mẫu có dòng chấm (xem [Sửa chữ trên bản scan](#sửa-chữ-trên-bản-scan)).
- Chú thích: tô sáng, gạch chân/ngang, ghi chú, bút vẽ, hình khối, con dấu, chữ ký (vẽ, gõ bằng phông viết tay, ảnh).
- Trang: sắp xếp kéo thả, xoay, xóa, chèn, nhân bản, trích xuất, tách tệp (tải về dạng ZIP).
- Gộp nhiều PDF và ảnh; tạo PDF trống hoặc từ ảnh.
- Mật khẩu AES-256, giới hạn quyền, biên tập (redaction) xóa thật nội dung.
- Biểu mẫu, chuyển sang Word (giữ bố cục), ảnh, văn bản, HTML; nén; in.
- Giao diện tiếng Việt/tiếng Anh, sáng/tối; dùng được trên điện thoại (chạm, kéo, thu phóng hai ngón).

**Trang công khai** (song ngữ, chuẩn SEO)
- Trang chủ, 11 trang công cụ (chỉnh sửa, gộp, tách, nén, PDF sang Word, PDF sang ảnh, ảnh sang PDF, ký, sắp xếp trang, chú thích, bảo mật), bảng giá, chính sách bảo mật, điều khoản, trang 404.
- Thả tệp ngay trên trang công cụ → trình chỉnh sửa mở sẵn tệp và chạy đúng công cụ.
- Sitemap, robots.txt, ads.txt, thẻ Open Graph, JSON-LD, hreflang vi/en.
- Cài được như ứng dụng trên điện thoại và máy tính (PWA): biểu tượng trên màn hình chính, cửa sổ riêng, khởi động được khi mất mạng, mở tệp PDF từ máy (xem [Cài đặt như ứng dụng](#cài-đặt-như-ứng-dụng-pwa)).

**Kiếm tiền**
- Trang miễn phí theo tài khoản ẩn danh (cookie) và giới hạn theo IP mỗi ngày.
- Gói trang mua một lần, không hết hạn; mã khôi phục để dùng trên thiết bị khác.
- Thanh toán **chuyển khoản VietQR** (xác nhận tự động qua SePay hoặc thủ công) và **PayPal**.
- Quảng cáo **Google AdSense** hoặc mạng khác ở 5 vị trí; quảng cáo nội bộ giới thiệu gói trang; tự ẩn quảng cáo khi người dùng còn trang đã mua.
- Trang quản trị `/admin/`: doanh thu, đơn hàng, giao dịch cần xem, tra cứu tài khoản, cộng/trừ trang.

## Cách tính trang

| Thao tác | Tính phí |
|---|---|
| Xem, chỉnh sửa, chú thích | Miễn phí, không giới hạn |
| Tải xuống tệp đã chỉnh sửa | Số trang của tệp |
| In, chuyển sang Word/ảnh/văn bản/HTML, nén, trích xuất, tách | Số trang được xuất |
| Tải lại cùng tài liệu (kể cả sau khi sửa thêm, xoay, sắp xếp trang), tải tệp chưa thay đổi | Không tính |
| Trang nhân bản, chèn thêm, thay thế | Mỗi bản sao là một trang riêng |

Trang miễn phí được dùng trước, sau đó đến trang đã mua. Thiếu trang thì hộp thoại mua gói hiện ra, gợi ý gói đủ cho tài liệu đang xuất; mua xong, tệp được tải xuống tiếp.

Trang chỉ được trừ khi máy chủ xác nhận, và tệp chỉ được giao sau đó. Mất kết nối tới máy chủ thì thao tác có trang chưa trả dừng lại kèm thông báo (không trừ, không giao tệp); tài liệu chưa thay đổi hoặc chỉ gồm trang đã trả vẫn tải xuống được.

## Chạy thử

Yêu cầu Node.js 22.13 trở lên (dùng `node:sqlite` có sẵn, máy chủ không cần thư viện ngoài).

```bash
npm install
npm run build                     # đóng gói trình chỉnh sửa và tạo các trang vào dist/
PAYMENTS_TEST_MODE=1 npm start    # http://localhost:3000 (có phương thức "thanh toán thử nghiệm")
```

`npm run dev` build bản chưa nén (dễ gỡ lỗi) rồi chạy máy chủ. Khi máy chủ chạy ngoài môi trường `production`, các trang được nạp lại sau mỗi lần build.

## Cấu hình

Sao chép `.env.example` thành `.env` và sửa. Các nhóm chính:

| Biến | Ý nghĩa |
|---|---|
| `SITE_URL`, `SITE_NAME`, `CONTACT_EMAIL` | Địa chỉ trang (bắt buộc khi chạy thật), tên thương hiệu, email hỗ trợ |
| `FREE_PAGES`, `FREE_RESET_DAYS`, `FREE_IP_DAILY_PAGES` | Số trang miễn phí, chu kỳ cấp lại, giới hạn theo IP mỗi ngày |
| `PACKS` | Danh sách gói (JSON: số trang, giá VND, giá USD, gói nổi bật) |
| `BANK_CODE`/`BANK_BIN`, `BANK_ACCOUNT`, `BANK_ACCOUNT_NAME`, `ORDER_PREFIX` | Tài khoản nhận chuyển khoản VietQR |
| `SEPAY_API_KEY` hoặc `SEPAY_WEBHOOK_SECRET` | Xác nhận chuyển khoản tự động qua SePay |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV` | Thanh toán PayPal (live/sandbox) |
| `ADSENSE_CLIENT`, `ADSENSE_SLOT_*`, `ADS_HTML_*`, `ADS_HOUSE`, `ADS_HIDE_FOR_PAID` | Quảng cáo |
| `ADMIN_TOKEN` | Mật khẩu trang quản trị (≥ 12 ký tự) |
| `TRUST_PROXY` | `0`, số reverse proxy phía trước (`1`, `2`...) hoặc `cloudflare` |
| `DATA_DIR` | Thư mục cơ sở dữ liệu SQLite |
| `OFFLINE_APP` | `1` (mặc định): trình chỉnh sửa cài được như ứng dụng và khởi động được khi mất mạng; `0`: tắt và gỡ khỏi trình duyệt của khách (xem [Cài đặt như ứng dụng](#cài-đặt-như-ứng-dụng-pwa)) |

Giá trên trang bảng giá, số trang miễn phí trong nội dung và tên thương hiệu đều lấy từ cấu hình khi máy chủ khởi động, không cần build lại.

### Thanh toán chuyển khoản (VietQR + SePay)

1. Đặt `BANK_CODE`, `BANK_ACCOUNT`, `BANK_ACCOUNT_NAME`. Người mua quét mã QR (số tiền và nội dung là mã đơn, ví dụ `PEAB12CD34`, được điền sẵn) bằng bất kỳ ứng dụng ngân hàng nào.
2. Xác nhận tự động: đăng ký [SePay](https://sepay.vn), liên kết tài khoản ngân hàng, tạo webhook tới `https://<tên miền>/api/pay/sepay/webhook`, chọn xác thực **API Key** và đặt cùng khóa vào `SEPAY_API_KEY`. Máy chủ tìm mã đơn trong nội dung chuyển khoản, kiểm tra số tiền và cộng trang (gửi lặp lại không bị cộng hai lần; chuyển thiếu hoặc không khớp đơn được đưa vào mục "Giao dịch cần xem").
3. Không dùng SePay: mở `/admin/`, mục **Đơn hàng → Chờ thanh toán**, bấm **Xác nhận đã nhận tiền** khi thấy tiền về. Danh sách chỉ hiện 200 đơn mới nhất của mỗi trạng thái; đơn cũ hơn (người mua chuyển muộn, đơn đã hết hạn) tìm bằng ô **Tìm theo mã đơn** — dán cả nội dung chuyển khoản cũng được.

### PayPal

Tạo ứng dụng REST trên developer.paypal.com, đặt `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` (thử trước với `PAYPAL_ENV=sandbox`). Người mua được chuyển sang PayPal ở thẻ mới; khi quay về, máy chủ thu tiền (capture), kiểm tra số tiền/đơn rồi cộng trang, thẻ trình chỉnh sửa tự cập nhật. Giao dịch PayPal ở trạng thái chờ (PENDING) không được cộng tự động — xác nhận trong `/admin/` khi PayPal báo hoàn tất.

### Quảng cáo

- **AdSense**: đặt `ADSENSE_CLIENT=ca-pub-…` và mã đơn vị quảng cáo cho từng vị trí: `ADSENSE_SLOT_LANDING_TOP`, `…_LANDING_MID`, `…_LANDING_BOTTOM` (trang công khai), `ADSENSE_SLOT_APP_HOME` (màn hình chính trình chỉnh sửa), `ADSENSE_SLOT_APP_SIDE` (bảng thuộc tính khi không chọn gì). `ads.txt` được tạo tự động. Quảng cáo chỉ được tải khi vị trí cuộn vào màn hình. Nếu bật **Quảng cáo tự động** (Auto ads) trong AdSense, hãy loại trừ đường dẫn `/app/` để quảng cáo không chèn vào giao diện chỉnh sửa.
- **Mạng khác**: `ADS_HTML_<VỊ_TRÍ>` chứa mã HTML của đơn vị quảng cáo, `ADS_CUSTOM_HEAD` cho mã đặt trong `<head>`, `ADS_TXT` cho dòng ads.txt bổ sung.
- **Quảng cáo nội bộ** (`ADS_HOUSE=1`): khi chưa có quảng cáo mạng, một số vị trí giới thiệu gói trang.
- Khi có mã quảng cáo/analytics bên thứ ba, chính sách bảo mật nội dung (CSP) được nới để các mã đó chạy; nếu không, trang dùng CSP chặt (chỉ mã của chính trang).

## Sửa chữ trên bản scan

Trang scan là một tấm ảnh, bên trong không có chữ. Trong chế độ **Sửa**, trình chỉnh sửa tự nhận ra trang như vậy và làm ba việc, tất cả ngay trên máy người dùng:

1. **Nhận dạng chữ** bằng Tesseract (WebAssembly, dữ liệu tiếng Việt, đọc được cả chữ Latinh và số). Lần đầu tải thêm khoảng 1,3–1,7 MB; mỗi trang mất vài giây. Đường kẻ bảng và dòng chấm được gỡ khỏi ảnh trước khi đọc.
2. **Đoán phông, cỡ, độ đậm, màu mực** của từng dòng để chữ mới giống chữ cũ.
3. Khi người dùng sửa một dòng: **chỉ những từ đã sửa** bị xóa khỏi ảnh và viết lại thành chữ thật; các từ khác giữ nguyên nét in, được dời dọc theo dòng nếu cần.

Giới hạn nên biết:
- Nhận dạng có thể sai một vài chữ: hãy đọc lại dòng đã sửa, nhất là khi đổi phông hay cỡ (lúc đó cả dòng được viết lại theo chữ đã nhận dạng).
- Chữ không tự tràn xuống dòng dưới: dòng dài hơn chỗ trống thì người dùng được báo.
- Chữ viết tay, chữ bị con dấu đè lên và trang nằm ngang chưa đọc tốt (trang nằm ngang: xoay lại rồi sửa).
- Phông mới là phông gần giống (Liberation Serif/Sans/Mono), không phải đúng phông của bản gốc.

Bộ nhận dạng và giấy phép của nó: `src/assets/ocr/README.md`.

## Cài đặt như ứng dụng (PWA)

Trang cài được như một ứng dụng trên Android, iPhone/iPad và máy tính, không qua cửa hàng ứng dụng. Điều kiện duy nhất là trang chạy bằng **HTTPS** (Caddy trong phần triển khai lo việc này; `localhost` cũng được khi chạy thử).

- **Liên kết cài đặt** để gửi cho người dùng: `https://<tên miền>/app/?install=1`. Liên kết mở trình chỉnh sửa kèm hướng dẫn cho đúng loại thiết bị; trên Chrome, Edge và Samsung Internet có thêm nút **Cài đặt**, bấm một lần là xong. Chân mọi trang công khai có sẵn liên kết này (mục "Cài đặt ứng dụng").
- **Trong trình chỉnh sửa**: lời mời ở màn hình chính (khi trình duyệt cho cài bằng một cú bấm, và trên iPhone/iPad) và mục **Tệp → Cài đặt ứng dụng...**. Người dùng ẩn lời mời thì nó không hiện lại.
- Ứng dụng đã cài có biểu tượng trên màn hình chính và chạy trong cửa sổ riêng. Trên máy tính (Chrome, Edge) còn mở được tệp PDF bằng mục "Mở bằng" của trình quản lý tệp.
- **Khi mất mạng**, ứng dụng vẫn khởi động, mở và sửa được tệp; sửa chữ trên bản scan cũng được, nếu đã dùng một lần lúc có mạng (bộ nhận dạng được tải ở lần đầu). Tải xuống, in và chuyển đổi các trang chưa trả vẫn cần mạng, vì trang chỉ được trừ ở máy chủ.
- **Cập nhật**: không phải làm gì. Có mạng thì trình chỉnh sửa luôn lấy bản mới nhất từ máy chủ; bản giữ trong trình duyệt để dùng lúc mất mạng được thay khi mọi cửa sổ của ứng dụng đã đóng.
- **Tắt**: đặt `OFFLINE_APP=0` rồi khởi động lại máy chủ. Ở lần truy cập kế tiếp, trình duyệt của khách tự xóa bản đã giữ. Trang vẫn cài được, chỉ không còn khởi động được khi mất mạng.
- Trình duyệt nằm trong ứng dụng khác (Zalo, Messenger, Facebook...) không cài được: trang nhắc mở bằng Chrome hoặc Safari.

Về kỹ thuật: manifest do máy chủ tạo (`/manifest.webmanifest`, mang tên trong `SITE_NAME`). Service worker `src/web/sw.js` được build thành `/app/sw.js`, nên chỉ điều khiển được trang `/app/`, không bao giờ là trang công khai, trang thanh toán, trang quản trị hay `/api/`. Nó giữ trang trình chỉnh sửa, các gói mã, phông giao diện, worker của pdf.js và bộ giải mã ảnh scan (khoảng 4,3 MB, tải về nén còn 1,4–1,7 MB) ngay khi được cài, và giữ thêm các tệp dưới `/assets/` và `/app/worker/` khi chúng được dùng lần đầu. Biểu tượng nằm ở `src/public/`; hai tệp `icon-maskable-*.png` (cho Android) được vẽ lại từ logo bằng `node scripts/make-icons.mjs`.

## Triển khai

### Máy chủ Linux (Ubuntu 24.04, systemd + Caddy)

Các bước dưới đây đã được chạy thử đúng từng lệnh trên Ubuntu 24.04 (systemd 255, Caddy 2.6 của Ubuntu, Node.js 22); bộ test `tests/server/deploy.test.mjs` đọc chính các khối cấu hình trong mục này để chúng không lệch với mã. Thay `tenmien.com` bằng tên miền của bạn (bản ghi A đã trỏ về máy chủ, tường lửa mở cổng 80 và 443).

**1. Cài phần mềm** (quyền root):

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs git sqlite3 caddy
node -v        # phải từ v22.13 trở lên
```

**2. Mã nguồn, build, cấu hình** (bằng một người dùng riêng, không dùng root):

```bash
useradd -m -s /bin/bash pdfedit
su - pdfedit
git clone https://github.com/lupin2498/web-pdf-edit.git app
cd app && npm ci && npm run build
cp .env.example .env && chmod 600 .env
openssl rand -hex 24      # chuỗi dùng làm ADMIN_TOKEN
nano .env
```

Repo đang để riêng tư thì `git clone` hỏi tên đăng nhập và mật khẩu: mật khẩu là một *fine-grained personal access token* của GitHub (Settings → Developer settings; chỉ cần quyền *Contents: Read-only* cho repo này). Chạy `git config --global credential.helper store` trước khi clone để `git pull` về sau không hỏi lại. Mã chưa nằm ở nhánh mặc định thì thêm `-b <tên nhánh>` vào lệnh clone.

Trong `.env` sửa đúng các dòng sau (đều có sẵn trong tệp, các dòng khác để nguyên):

<!-- deploy:env -->
```ini
SITE_URL=https://tenmien.com
SITE_NAME=Tên trang của bạn
CONTACT_EMAIL=hotro@tenmien.com
HOST=127.0.0.1
TRUST_PROXY=1
ADMIN_TOKEN=<chuỗi vừa tạo>
```

Chạy thử bằng tay trước khi tạo dịch vụ:

```bash
NODE_ENV=production node server/index.mjs
```

Phải thấy dòng `… đang chạy tại http://127.0.0.1:3000`. Mỗi dòng `CẢNH BÁO` là một việc còn phải điền trong `.env` (máy chủ vẫn chạy, phần liên quan tạm tắt). Nếu thấy `LỖI: máy chủ không khởi động được.` thì dòng ngay dưới nêu biến nào sai và cần sửa gì. Bấm Ctrl+C để dừng, rồi `exit` để trở về root.

**3. Dịch vụ systemd** – tạo tệp `/etc/systemd/system/pdfedit.service`:

<!-- deploy:unit -->
```ini
[Unit]
Description=PDF Edit Online
After=network.target

[Service]
User=pdfedit
WorkingDirectory=/home/pdfedit/app
Environment=NODE_ENV=production
ExecStart=/usr/bin/node server/index.mjs
Restart=always
RestartSec=3
RestartPreventExitStatus=78

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload && systemctl enable --now pdfedit
systemctl status pdfedit --no-pager -l     # phải là "active (running)"
curl -s http://127.0.0.1:3000/healthz      # {"ok":true}
```

`systemctl restart pdfedit` không in gì kể cả khi máy chủ không khởi động được: sau mỗi lần sửa `.env` hãy chạy lại lệnh `systemctl status` ở trên. Lỗi cấu hình hiện ngay trong đó (`status=78/CONFIG` kèm dòng `LỖI: …`; nhờ `RestartPreventExitStatus=78` dịch vụ dừng hẳn thay vì thử lại liên tục). Các lỗi khác (cổng đang bị chiếm, không ghi được thư mục dữ liệu, chưa build) được thử lại sau mỗi 3 giây và tự hết khi nguyên nhân được sửa. Xem toàn bộ nhật ký: `journalctl -u pdfedit -n 50 --no-pager`.

**4. Caddy (HTTPS tự động)** – ghi đè `/etc/caddy/Caddyfile`:

```
tenmien.com {
	reverse_proxy 127.0.0.1:3000
}
www.tenmien.com {
	redir https://tenmien.com{uri} permanent
}
```

```bash
systemctl reload caddy
```

Mở `https://tenmien.com` (trang chủ) và `https://tenmien.com/admin/` (đăng nhập bằng `ADMIN_TOKEN`). Không thêm `encode` vào Caddyfile: máy chủ đã tự nén brotli/gzip. Với `TRUST_PROXY=1`, địa chỉ của khách lấy từ `X-Forwarded-For` do Caddy đặt (khách tự gửi header này không có tác dụng) nên giới hạn trang miễn phí theo IP tính đúng từng người; cookie phiên có cờ `Secure` và các trang gửi `Strict-Transport-Security`. Dùng Cloudflare phía trước Caddy thì đặt `TRUST_PROXY=cloudflare`.

**5. Nhận tiền.** Điền tài khoản nhận chuyển khoản trong `.env` (ba dòng `BANK_…` đang để trống; khóa SePay là tùy chọn, xem mục [Thanh toán chuyển khoản](#thanh-toán-chuyển-khoản-vietqr--sepay)):

<!-- deploy:bank -->
```ini
BANK_CODE=MB
BANK_ACCOUNT=<số tài khoản của bạn>
BANK_ACCOUNT_NAME=<TÊN CHỦ TÀI KHOẢN VIẾT HOA KHÔNG DẤU>
SEPAY_API_KEY=<khóa API khai báo ở SePay>
```

rồi `systemctl restart pdfedit` và xem lại `systemctl status`. Trang `/admin/` hiện cảnh báo đỏ cho từng việc còn thiếu (chưa có phương thức thanh toán, giá trị mẫu chưa thay, chưa có SePay nên phải xác nhận đơn bằng tay…); tự mua thử gói nhỏ nhất để kiểm tra trước khi công bố.

**6. Sao lưu và khôi phục.** Toàn bộ dữ liệu (tài khoản, số trang đã mua, đơn hàng) nằm trong `data/pdfedit.sqlite` (kèm tệp `-wal`, `-shm` khi máy chủ đang chạy). Đừng chép thẳng tệp khi máy chủ đang chạy; lệnh `.backup` của `sqlite3` cho bản sao nhất quán. Sao lưu mỗi đêm bằng `crontab -e` của người dùng `pdfedit`:

```
0 3 * * * sqlite3 /home/pdfedit/app/data/pdfedit.sqlite ".backup '/home/pdfedit/bk-$(date +\%F).sqlite'"
```

Nên chép các tệp `bk-*.sqlite` sang máy khác. Khôi phục (quyền root; đã diễn tập: số dư và đơn hàng còn nguyên):

```bash
systemctl stop pdfedit
cd /home/pdfedit/app/data
rm -f pdfedit.sqlite-wal pdfedit.sqlite-shm
cp /home/pdfedit/bk-2026-11-20.sqlite pdfedit.sqlite
chown pdfedit:pdfedit pdfedit.sqlite      # tệp do root chép vào thì máy chủ không ghi được
systemctl start pdfedit && systemctl status pdfedit --no-pager -l
```

Bản khôi phục chỉ biết những gì có tới lúc sao lưu; những gì diễn ra sau đó phải làm lại bằng tay (đã diễn tập trên bản sao lưu cũ hơn hai lần mua):

- **Người đã có tài khoản từ trước bản sao lưu, mua thêm sau đó**: tài khoản và mã khôi phục còn nguyên, chỉ mất số trang vừa mua. Mở sao kê ngân hàng (hoặc lịch sử giao dịch của SePay, PayPal) từ thời điểm sao lưu; với mỗi khoản tiền, tìm người mua trong `/admin/` → **Tài khoản** bằng mã tài khoản hoặc mã khôi phục của họ rồi **cộng trang** đúng số trang của gói, ghi mã giao dịch vào ô ghi chú.
- **Người mua lần đầu sau bản sao lưu**: tài khoản, mã khôi phục và mã đơn của họ không còn (tìm sẽ báo "không tìm thấy"). Nhờ họ mở trình chỉnh sửa trên đúng trình duyệt đã dùng, bấm **Mua thêm**, chọn lại gói và bấm **Thanh toán** để có một đơn mới (không chuyển tiền lần nữa), rồi gửi bạn mã đơn mới. Tìm đơn đó bằng ô **Tìm theo mã đơn** và bấm **Xác nhận đã nhận tiền**. Mã khôi phục của họ là mã mới.
- **Trang đã dùng sau bản sao lưu** được trả lại cho người dùng (có lợi cho họ, không cần làm gì).

Vì vậy, khi đã có đơn hàng thật, nên sao lưu mỗi giờ thay vì mỗi đêm (đổi `0 3 * * *` thành `0 * * * *` và tên tệp thành `bk-$(date +\%F-\%H).sqlite`), xóa bớt bản cũ, và giữ sao kê làm nguồn đối chiếu.

**7. Theo dõi và cập nhật.** Giám sát `https://tenmien.com/healthz`: trả `{"ok":true}` khi máy chủ chạy và ghi được cơ sở dữ liệu, mã 503 khi không ghi được (sai quyền, đĩa đầy). Cập nhật bản mới (trang ngừng khoảng một phút trong lúc build):

```bash
systemctl stop pdfedit
su - pdfedit -c 'cd app && git pull && npm ci && npm run build'
systemctl start pdfedit && systemctl status pdfedit --no-pager -l
```

### Docker

```bash
cp .env.example .env      # rồi sửa SITE_URL, SITE_NAME, CONTACT_EMAIL, ADMIN_TOKEN, BANK_… như trên
docker build -t pdf-edit-online .
docker run -d --name pdf-edit -p 3000:3000 -v pdfedit-data:/data --env-file .env pdf-edit-online
docker logs pdf-edit      # "… đang chạy tại …", các dòng CẢNH BÁO hoặc LỖI
```

Với Docker giữ nguyên `PORT`, `HOST` và không đặt `DATA_DIR` trong `.env` (image lưu dữ liệu ở `/data`, tức volume `pdfedit-data`); Docker không bỏ dấu nháy quanh giá trị trong tệp `--env-file`, nên đừng viết giá trị trong dấu nháy. Bản sao lưu nhất quán khi máy chủ đang chạy:

```bash
docker exec pdf-edit node -e "new (require('node:sqlite').DatabaseSync)('/data/pdfedit.sqlite').exec(\"VACUUM INTO '/data/backup-$(date +%F).sqlite'\")"
```

### Reverse proxy khác

nginx hoặc Cloudflare cũng dùng được: chuyển tiếp tới cổng `PORT`, giữ nguyên header `Host`, đặt `X-Forwarded-For` và `X-Forwarded-Proto`, rồi đặt `TRUST_PROXY` bằng số proxy đứng trước máy chủ (Cloudflare: `cloudflare`). Bắt buộc HTTPS khi thu tiền. Các tệp tĩnh có hash được cache 1 năm và nén sẵn brotli/gzip.

### GitHub Pages (bản miễn phí, không có máy chủ)

GitHub Pages chỉ phát tệp tĩnh, không chạy được máy chủ đếm trang và thanh toán. Bản đưa lên đó vì vậy là **bản miễn phí**:

- chỉ gồm trình sửa (`app/`); không có các trang giới thiệu, bảng giá, thanh toán và trang quản trị;
- không đếm trang, không bán gói, không có tài khoản và mã khôi phục, không có quảng cáo;
- yêu cầu công cụ tìm kiếm không lập chỉ mục;
- vẫn xử lý mọi tệp ngay trên thiết bị, vẫn cài được như ứng dụng (PWA); khi mất mạng vẫn mở, sửa **và tải tệp xuống** được.

Bản chạy bằng máy chủ (`npm run build`, `npm start`) không thay đổi: mã của bản miễn phí không có trong bản build đó, và máy chủ từ chối khởi động nếu `dist` là bản miễn phí.

Tạo bản xuất (cần Node 22 và đã chạy `npm ci`). Thay `pdf-app` bằng tên repo GitHub Pages; trang sẽ ở `https://<tên tài khoản>.github.io/pdf-app/`:

<!-- pages:export -->
```bash
npm run export:pages -- --base=/pdf-app/ --out=../pdf-app-site
```

| Tham số | Ý nghĩa |
| --- | --- |
| `--base` | Đường dẫn của trang, có dấu `/` ở đầu và cuối. Repo tên `pdf-app` thì là `/pdf-app/`; repo `<tên tài khoản>.github.io` hoặc tên miền riêng thì là `/`. |
| `--out` | Thư mục ghi kết quả. Lệnh xóa sạch thư mục này trước khi ghi, nên chỉ nhận thư mục mới, thư mục trống hoặc thư mục của lần xuất trước; thư mục của dự án và bản sao git bị từ chối. |
| `--name="Tên"` | Tên hiện trong trình sửa và tên ứng dụng khi cài (mặc định `PDF Edit`). |

Trang của chính repo này nằm trong thư mục `docs/` (đường dẫn `/web-pdf-edit/`), và GitHub Pages phát thư mục đó: **Settings → Pages → Source: Deploy from a branch**, chọn nhánh đang dùng và thư mục **`/docs`**, bấm **Save**. Sửa mã không tự đổi trang đã đưa lên; muốn cập nhật thì xuất lại rồi thay cả thư mục, sau đó commit và push:

```bash
npm run export:pages -- --base=/web-pdf-edit/ --out=../pages-site
rm -rf docs && cp -a ../pages-site docs
```

Nếu muốn giữ mã nguồn riêng tư, đặt trang ở một repo khác:

1. Tạo một repo **công khai** (tài khoản GitHub miễn phí chỉ bật được Pages cho repo công khai). Repo đó chỉ chứa bản đã đóng gói; mã nguồn vẫn ở repo này.
2. Chép toàn bộ nội dung thư mục xuất, kể cả tệp ẩn `.nojekyll`, vào repo đó rồi commit và push (trong đó có sẵn một `README.md` ngắn nói repo chứa gì).
3. Trên GitHub mở **Settings → Pages**, ở **Build and deployment** chọn **Source: Deploy from a branch**, chọn nhánh vừa push và thư mục `/ (root)`, bấm **Save**. Sau một hai phút trang có ở địa chỉ nêu trên; liên kết cài đặt là `https://<tên tài khoản>.github.io/pdf-app/app/?install=1`.

Cập nhật: chạy lại lệnh xuất, thay toàn bộ tệp trong repo bằng bản mới (tệp trong `assets/` đổi tên theo nội dung, bản cũ không còn dùng), commit và push. Người đã cài ứng dụng nhận bản mới khi mở lại lúc có mạng (đang mở nhiều cửa sổ thì sau khi đóng hết); GitHub có thể còn phát bản cũ thêm khoảng 10 phút.

Giới hạn của bản này:

- Đổi tên repo hoặc chuyển sang tên miền riêng thì phải xuất lại với `--base` mới.
- Mọi trang GitHub Pages của một tài khoản chung một địa chỉ gốc (`<tên tài khoản>.github.io`), nên trình duyệt để chúng dùng chung bộ nhớ (danh sách tệp gần đây, cài đặt của trình sửa). Đừng đặt cạnh nó một trang không do bạn kiểm soát. Nếu một trang khác của bạn có service worker tự xóa mọi bộ nhớ đệm, nó xóa luôn bản trình sửa giữ để chạy khi mất mạng; mở lại trình sửa lúc có mạng là có lại.
- Muốn chạy hai bản trình sửa cạnh nhau (bản đang dùng và bản mới) thì đặt mỗi bản ở một repo, với `--base` và `--name` riêng: chúng cài được thành hai ứng dụng và không xóa bản giữ sẵn của nhau. Đừng đặt bản thứ hai vào thư mục con của bản thứ nhất: ứng dụng đã cài của bản thứ nhất nhận cả thư mục con là của nó.
- Máy chủ tệp tĩnh không gửi được tiêu đề bảo mật: chính sách nội dung (CSP) được ghi ngay trong trang, còn việc chống nhúng trang vào khung của trang khác thì không có.

## Kiểm thử

```bash
npm test             # unit test lõi PDF + test API máy chủ
npm run test:e2e     # build rồi chạy test giao diện trên Chromium (Playwright)
npm run test:all
```

Một số kiểm tra cần `pdftotext` (gói `poppler-utils`); test chuyển Word bằng LibreOffice chạy khi có `soffice`; `tests/e2e/23-webkit.test.mjs` chạy lại các luồng chính trên WebKit (engine của Safari) khi máy có WebKitGTK (`apt install webkit2gtk-driver xvfb`; ở Ubuntu mới hơn gói tên là `webkitgtk-webdriver`), không có thì tự bỏ qua kèm lý do. Test giao diện dùng Chromium của Playwright (`npx playwright-core install chromium`; `tests/e2e/launch.mjs` tự dùng `/opt/pw-browsers/chromium` hoặc `PW_CHROMIUM` nếu có). Chạy riêng một tệp: `node --test --test-concurrency=1 tests/e2e/14-billing-guards.test.mjs` (sau `npm run build`). Workflow `.github/workflows/ci.yml` chạy toàn bộ test và build image Docker cho mỗi lần push.

Test giao diện điều khiển trình chỉnh sửa qua `window.__app` và `window.api.test`. Hai thứ này chỉ có khi máy chủ được tạo bằng `createApp(config, { testHooks: true })` (bộ test tự truyền); biến môi trường, địa chỉ trang hay `NODE_ENV=production` không bật được chúng, nên bản chạy thật không có lối gọi thẳng hàm xuất tệp.

Test giao diện chạy không có service worker (`launchApp` chặn nó, vì thứ nó trả từ bản đã giữ không đi qua các tuyến mà test dựng lên); riêng `tests/e2e/29-pwa.test.mjs` bật service worker và tắt hẳn máy chủ thử (`server.pause()`) để kiểm ứng dụng đã cài.

## Kiến trúc

- `src/core` – lõi PDF (phân tích/sửa content stream, dựng trang, chú thích, mã hóa, chuyển Word) dùng chung với bản Windows.
- `src/renderer` – trình chỉnh sửa (pdf.js hiển thị, pdf-lib ghi tệp).
- `src/web` – lớp web: cầu nối `window.api` (chọn tệp, tải xuống, ZIP, IndexedDB), đếm trang và hộp thoại mua (`billing.js`, `paywall.js`), quảng cáo (`ads.js`), cài đặt như ứng dụng (`pwa.js`, service worker `sw.js`), giao diện web/di động (`web.css`).
- `src/site` – nội dung và bộ sinh trang công khai (`content.mjs`, `build-site.mjs`), script/style trang, trang thanh toán và quản trị.
- `server` – máy chủ Node không phụ thuộc thư viện ngoài: phục vụ tệp tĩnh, API tài khoản/đếm trang/đơn hàng, VietQR, webhook SePay, PayPal, quản trị, SQLite.
- `scripts/build.mjs` – đóng gói bằng esbuild, sao chép pdf.js, tạo trang, viết service worker kèm danh sách tệp cần giữ, nén sẵn.
- `tests` – unit test lõi, test API máy chủ, test giao diện end-to-end.

## Lưu ý

- Việc chỉnh sửa diễn ra trong trình duyệt nên giới hạn trang được kiểm soát ở phía người dùng và máy chủ; người rành kỹ thuật vẫn có thể can thiệp mã trên trình duyệt của họ. Đây là đánh đổi để tệp không phải tải lên máy chủ.
- `PAYMENTS_TEST_MODE` cho phép hoàn tất đơn không cần trả tiền; máy chủ từ chối khởi động nếu bật nó cùng `NODE_ENV=production` (image Docker đặt sẵn `NODE_ENV=production`).
- Giá trị mẫu không bao giờ được dùng thật: `SITE_URL` còn là `pdf.example.com` thì bị bỏ qua, `BANK_ACCOUNT` còn là số mẫu `0123456789` thì thanh toán chuyển khoản tắt (không người mua nào thấy tài khoản mẫu). Máy chủ vẫn chạy và nêu từng việc cần sửa ở dòng `CẢNH BÁO` lúc khởi động và trong trang `/admin/`; email liên hệ và tên chủ tài khoản mẫu cũng được nhắc ở đó.
- Giá trị máy chủ không hiểu được (ví dụ `ADSENSE_CLIENT` thiếu `ca-`, `PACKS` sai JSON, `ADMIN_TOKEN` ngắn hơn 12 ký tự) thì máy chủ dừng với mã thoát 78 và dòng `LỖI: …` nêu tên biến cùng cách sửa.
- Đứng sau reverse proxy mà quên `TRUST_PROXY`, mọi người dùng chung địa chỉ của proxy và chung giới hạn trang miễn phí theo IP; máy chủ ghi một cảnh báo vào nhật ký và hiện ô đỏ ở `/admin/` khi thấy tình huống này. (Việc đếm mã quản trị và khóa SePay gõ sai vẫn tính theo từng khách khi proxy chạy trên cùng máy, nên một người dò khóa không khóa được SePay hay chính bạn.)
- Chính sách bảo mật và điều khoản trong `src/site/content.mjs` là bản mẫu — hãy rà soát cho phù hợp trước khi chạy thật (AdSense yêu cầu trang có chính sách bảo mật nêu việc dùng cookie quảng cáo).

## Giấy phép

MIT. Thành phần bên thứ ba: pdf.js (Apache-2.0), pdf-lib/@cantoo (MIT), fontkit (MIT), fflate (MIT), qrcode-generator (MIT), Tesseract và dữ liệu tiếng Việt của nó (Apache-2.0), phông Liberation, Be Vietnam Pro và Dancing Script (SIL OFL 1.1).
