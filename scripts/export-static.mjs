// Writes the free edition of the editor as plain files, for a host that only
// serves files (GitHub Pages and the like).
//
//   npm run export:pages -- --base=/name/ --out=<directory> [--name="PDF Edit"]
//
//   --base   path of the site below the root of its host: /name/ for
//            https://<user>.github.io/name/, / for a domain of its own
//   --out    directory to write. It must be new, empty or hold an earlier
//            export (which is replaced); a git checkout is refused, copy the
//            files into it instead
//   --name   name shown in the editor and under which the app is installed
//
// What comes out: the editor (app/), the page that leads to it (index.html),
// a "not found" page (404.html), the manifest and the icons of the
// installable app, its service worker, the files under assets/, and a
// README.md for the repository that holds the files.
//
// What this edition does not have, because there is no server: pages are
// not counted and nothing is sold (every export is free), no account, no
// admin page, no page of the public site. Search engines are asked not to
// index it. The edition that a server runs (npm run build, npm start) is not
// changed by any of this.
//
// What the owner reads is in Vietnamese, like the messages of the server.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderHtml, inlineJson, escapeHtml } from '../server/static.mjs';
import { webManifest } from '../server/manifest.mjs';
import { outDirProblem } from './out-dir.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'Cách dùng: npm run export:pages -- --base=/ten-repo/ --out=<thư mục> [--name="PDF Edit"]';
const fail = (message) => {
  console.error(`LỖI: ${message}\n${USAGE}`);
  process.exit(1);
};
const KNOWN = ['base', 'out', 'name'];
const options = {};
for (const arg of process.argv.slice(2)) {
  const m = /^--([a-z]+)=(.*)$/s.exec(arg);
  if (!m || !KNOWN.includes(m[1])) fail(`không hiểu tham số "${arg}".`);
  options[m[1]] = m[2];
}

const base = options.base;
if (!base) fail('thiếu --base: đường dẫn của trang trên máy chủ, ví dụ --base=/pdf-app/ cho https://<tên>.github.io/pdf-app/ (tên miền riêng thì --base=/).');
if (!/^\/([A-Za-z0-9._~-]+\/)*$/.test(base)) fail(`--base phải có dạng /ten-repo/ (bắt đầu và kết thúc bằng dấu /), đang là "${base}".`);
if (!options.out) fail('thiếu --out: thư mục để ghi bản xuất.');
const name = (options.name || '').trim() || 'PDF Edit';
const outdir = path.resolve(options.out);

// The directory is emptied before it is written: never one with other files
// (scripts/out-dir.mjs decides; the build asks it again).
const problem = outDirProblem({ root, outdir, free: true });
if (problem) {
  fail(
    {
      dist: `--out không được là thư mục dist của dự án (${outdir}): đó là bản build máy chủ dùng. Hãy chọn một thư mục ngoài dự án, ví dụ --out=../pdf-app-site.`,
      project: `--out không được là thư mục của dự án, nằm trong nó hoặc bao lấy nó (${outdir}). Hãy chọn một thư mục ngoài dự án, ví dụ --out=../pdf-app-site.`,
      file: `--out (${outdir}) không phải là thư mục.`,
      checkout: `${outdir} là một bản sao git. Hãy xuất ra một thư mục trống rồi chép các tệp sang đó.`,
      'other-files': `${outdir} đang có tệp khác. Lệnh này xóa sạch thư mục đích trước khi ghi, nên chỉ nhận thư mục mới, thư mục trống hoặc thư mục của lần xuất trước.`,
    }[problem],
  );
}

// ---------------------------------------------------------------- build
const built = spawnSync(process.execPath, [path.join(root, 'scripts', 'build.mjs'), '--free', `--base=${base}`, `--out=${outdir}`], { stdio: 'inherit' });
if (built.status !== 0) process.exit(built.status || 1);

// ---------------------------------------------------------------- pages
// What the server fills in at start-up is filled in here, once.
const config = {
  siteName: name,
  siteUrl: '',
  contactEmail: '',
  providers: [],
  bank: null,
  paypal: null,
  testMode: false,
  // No ad and no analytics code: nothing but the site's own files is loaded.
  ads: { adsenseClient: '', slots: {}, customSlots: {}, house: false, hideForPaid: true },
  analytics: { gaId: '' },
  thirdParty: false,
  offlineApp: true,
};
const vars = { PUBLIC_CONFIG: inlineJson(config), HEAD_EXTRA: '', SITE_URL: '', SITE_NAME: escapeHtml(name), FREE_PAGES: '', CONTACT_EMAIL: '', PRICING_VI: '', PRICING_EN: '' };
const walk = (dir, found = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, found);
    else found.push(p);
  }
  return found;
};
for (const file of walk(outdir).filter((f) => f.endsWith('.html'))) {
  const html = renderHtml(fs.readFileSync(file, 'utf8'), vars);
  const left = /%%[A-Z_]+%%/.exec(html);
  if (left) throw new Error(`${path.relative(outdir, file)}: ${left[0]} was not filled in`);
  fs.writeFileSync(file, html);
}

// ---------------------------------------------------------------- the rest
fs.writeFileSync(path.join(outdir, 'manifest.webmanifest'), `${JSON.stringify(webManifest({ siteName: name, base }), null, 2)}\n`);
// GitHub Pages: serve the files as they are (no Jekyll).
fs.writeFileSync(path.join(outdir, '.nojekyll'), '');
// For whoever opens the repository that holds these files.
fs.writeFileSync(
  path.join(outdir, 'README.md'),
  `# ${name}

Thư mục này là bản đã đóng gói của một trình sửa PDF chạy hoàn toàn trên trình duyệt (tệp không rời khỏi thiết bị), để phát bằng GitHub Pages. Trình sửa nằm ở \`app/\`.

Đừng sửa tay các tệp ở đây: chúng được tạo lại từ mã nguồn bằng lệnh \`npm run export:pages\`, và mỗi lần cập nhật thay toàn bộ.

---

Built files of a PDF editor that runs entirely in the browser, served with GitHub Pages. Do not edit them by hand: every update replaces all of them.
`,
);
// Notes of the build and the picture for sharing links of the public site are not part of this edition.
for (const extra of ['build.json', 'og-image.png']) fs.rmSync(path.join(outdir, extra), { force: true });

const files = walk(outdir);
const bytes = files.reduce((sum, f) => sum + fs.statSync(f).size, 0);
console.log(`Đã xuất bản miễn phí vào ${outdir}: ${files.length} tệp, ${(bytes / 1024 / 1024).toFixed(1)} MB, đường dẫn trang ${base}`);
console.log('Chép toàn bộ thư mục này (kể cả tệp .nojekyll) vào repo GitHub Pages. Trình sửa nằm ở app/.');
