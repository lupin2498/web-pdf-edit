// Starts the web server: `node server/index.mjs` (after `npm run build`).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadConfig, loadEnvFile, ConfigError, ROOT } from './config.mjs';
import { createApp } from './app.mjs';

// Everything printed here is read by the person who runs the site (in the
// terminal, `docker logs` or `systemctl status`), so it is in Vietnamese like
// README and .env.example: short lines, the problem first, then what to do.

// sysexits.h "configuration error"; systemd shows it as status=78/CONFIG.
const EX_CONFIG = 78;

function fail(lines, code = 1) {
  console.error('LỖI: máy chủ không khởi động được.');
  for (const line of lines) console.error(`  ${line}`);
  process.exit(code);
}

const envFile = path.join(ROOT, '.env');
const fromEnvFile = loadEnvFile(envFile);
const whereToFix = fromEnvFile ? `Sửa trong tệp ${envFile} rồi khởi động lại máy chủ.` : 'Sửa giá trị này trong tệp .env (hoặc biến môi trường của Docker/systemd) rồi khởi động lại máy chủ.';

let config;
try {
  config = loadConfig();
} catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  fail([e.message, whereToFix], EX_CONFIG);
}

if (config.adminToken && config.adminToken.length < 12) {
  fail([`ADMIN_TOKEN phải dài ít nhất 12 ký tự (đang có ${config.adminToken.length}). Tạo một chuỗi ngẫu nhiên bằng lệnh: openssl rand -hex 24`, whereToFix], EX_CONFIG);
}
if (!fs.existsSync(path.join(config.distDir, 'build.json'))) {
  fail([`Chưa có bản build trong ${config.distDir}.`, 'Chạy "npm ci" rồi "npm run build" trong thư mục mã nguồn, sau đó khởi động lại.']);
}
// The free edition (the static export) counts no pages: the server never serves it.
let buildNotes = null;
try {
  buildNotes = JSON.parse(fs.readFileSync(path.join(config.distDir, 'build.json'), 'utf8'));
} catch {
  buildNotes = null;
}
if (!buildNotes || buildNotes.free) {
  fail([buildNotes ? `Bản build trong ${config.distDir} là bản miễn phí (bản xuất tĩnh, không tính trang), không dùng được với máy chủ.` : `Không đọc được ${path.join(config.distDir, 'build.json')}.`, 'Chạy "npm run build" trong thư mục mã nguồn để tạo lại bản build, sau đó khởi động lại.']);
}

let app;
try {
  app = await createApp(config);
} catch (e) {
  // The data directory cannot be created or written (another owner, a
  // read-only or full disk), or the file in it is not this server's database.
  const file = path.join(config.dataDir, 'pdfedit.sqlite');
  const text = `${e.code || ''} ${e.message}`;
  let user = '';
  try {
    user = os.userInfo().username;
  } catch {
    /* no passwd entry (some containers) */
  }
  const lines = [`Không mở được cơ sở dữ liệu ${file}: ${e.message}`];
  if (/ENOSPC|disk is full/i.test(text)) lines.push('Đĩa đã đầy: xem bằng "df -h", giải phóng chỗ trống rồi khởi động lại.');
  else if (/not a database|malformed|corrupt/i.test(text)) lines.push('Tệp không phải cơ sở dữ liệu của máy chủ này hoặc đã hỏng: khôi phục từ bản sao lưu (README, mục "Sao lưu và khôi phục").');
  else {
    lines.push(`Máy chủ đang chạy bằng người dùng "${user || process.getuid?.()}" và cần quyền ghi vào thư mục ${config.dataDir} (DATA_DIR) cùng các tệp trong đó.`);
    lines.push(`Thư mục do người dùng khác (ví dụ root) tạo thì sửa bằng quyền root: chown -R ${user || '<người dùng chạy máy chủ>'} ${config.dataDir}`);
  }
  fail(lines);
}

const server = http.createServer((req, res) => {
  app.handle(req, res).catch((e) => {
    console.error('unhandled', e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
server.keepAliveTimeout = 65000;
server.headersTimeout = 70000;
server.requestTimeout = 60000;

server.on('error', (e) => {
  const where = `${config.host}:${config.port}`;
  if (e.code === 'EADDRINUSE') fail([`Cổng ${where} đang có chương trình khác dùng (có thể chính máy chủ này đang chạy sẵn, ví dụ qua systemd hoặc Docker).`, 'Dừng chương trình kia, hoặc đổi PORT trong .env rồi khởi động lại.']);
  if (e.code === 'EACCES') fail([`Không được phép mở cổng ${where}. Cổng dưới 1024 cần quyền root: dùng PORT=3000 và để reverse proxy (Caddy, nginx) nhận cổng 80/443.`]);
  if (e.code === 'EADDRNOTAVAIL' || e.code === 'ENOTFOUND') fail([`HOST=${config.host} không phải địa chỉ của máy này. Dùng HOST=127.0.0.1 (chỉ reverse proxy trên cùng máy vào được) hoặc HOST=0.0.0.0.`], EX_CONFIG);
  fail([`Không mở được cổng ${where}: ${e.message}`]);
});

server.listen(config.port, config.host, () => {
  const { port } = server.address();
  const bank = config.payments.bank;
  const names = { bank: 'chuyển khoản VietQR', paypal: 'PayPal', test: 'thanh toán thử nghiệm' };
  const production = process.env.NODE_ENV === 'production';
  console.log(`${config.siteName} đang chạy tại http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${port}${production ? '' : ' (chế độ thử: NODE_ENV chưa là "production")'}`);
  console.log(`  trang miễn phí: ${config.free.pages}${config.free.resetDays ? `, cấp lại sau mỗi ${config.free.resetDays} ngày` : ''} · gói: ${config.packs.map((p) => p.pages).join(', ')} trang`);
  console.log(`  thanh toán: ${config.providers.length ? config.providers.map((p) => names[p] || p).join(', ') : 'chưa có phương thức nào (điền BANK_* hoặc PAYPAL_* trong .env)'}`);
  if (bank.enabled && !(bank.sepayApiKey || bank.sepayWebhookSecret)) console.log('  chuyển khoản được xác nhận thủ công trong /admin/ (đặt SEPAY_API_KEY để xác nhận tự động)');
  console.log(`  quảng cáo: ${config.ads.adsenseClient ? `AdSense ${config.ads.adsenseClient}` : Object.keys(config.ads.customSlots).length ? 'mạng quảng cáo riêng' : config.ads.house ? 'chỉ quảng cáo nội bộ' : 'tắt'}`);
  if (!config.adminToken) console.log('  trang quản trị đang tắt (đặt ADMIN_TOKEN trong .env để bật /admin/)');
  if (!config.siteUrl && !config.warnings.some((w) => w.includes('SITE_URL'))) console.log('  chưa đặt SITE_URL: các trang dùng địa chỉ tương đối; sitemap và PayPal dùng tên miền của yêu cầu');
  if (config.payments.test.enabled) console.warn('  CẢNH BÁO: PAYMENTS_TEST_MODE đang bật - ai cũng hoàn tất được đơn mà không trả tiền. Không bao giờ bật khi chạy thật.');
  for (const w of config.warnings) console.warn(`  CẢNH BÁO: ${w}`);
});

function shutdown() {
  server.closeIdleConnections();
  server.close(() => {
    app.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
