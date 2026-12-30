// The static export of the free edition (scripts/export-static.mjs), run with
// the command README gives: what it writes, what it refuses to write over,
// and that the server never serves such a build. How the exported site
// behaves in a browser is in tests/e2e/30-static-export.test.mjs.
//
// Every directory these tests name for writing is inside a temporary
// directory of their own. Which directories the scripts refuse (the project,
// its dist) is asked of the function that decides, without running a build:
// tests/unit/out-dir.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { STRICT_POLICY } from '../../server/policy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const README = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const SCRIPT = path.join(ROOT, 'scripts', 'export-static.mjs');

/** The fenced block that follows the marker `<!-- name -->` in README. */
function readmeBlock(name) {
  const m = new RegExp(`<!-- ${name} -->\\s*\`\`\`[a-z]*\\n([\\s\\S]*?)\`\`\``).exec(README);
  assert.ok(m, `README.md has no code block marked <!-- ${name} -->`);
  return m[1].trim();
}

let work;
let site;
let base;

const read = (...parts) => fs.readFileSync(path.join(site, ...parts), 'utf8');
const walk = (dir, found = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, found);
    else found.push(path.relative(site, p).split(path.sep).join('/'));
  }
  return found;
};
/** The file an address of the site is answered with (null: nothing). */
function served(address) {
  if (!address.startsWith(base)) return null;
  let file = path.join(site, decodeURIComponent(address.slice(base.length).replace(/[?#].*$/, '')));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  return fs.existsSync(file) ? file : null;
}
const exportTo = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' });
const config = (html) => JSON.parse(/<script type="application\/json" id="pe-config">([\s\S]*?)<\/script>/.exec(html)[1]);

before(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfedit-export-'));
  site = path.join(work, 'site');
  // The command of README, as written, with only the directory changed.
  const command = readmeBlock('pages:export');
  assert.match(command, /^npm run export:pages -- --base=\/[a-z0-9-]+\/ --out=\S+$/, 'README gives one command');
  base = /--base=(\S+)/.exec(command)[1];
  const run = spawnSync('bash', ['-c', command.replace(/--out=\S+/, `--out="${site}"`)], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, /Đã xuất bản miễn phí vào/);
});
after(() => {
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

test('what is written: the editor, the way to it, a "not found" page and the installable app, nothing else', () => {
  assert.deepEqual(fs.readdirSync(site).sort(), ['.nojekyll', '404.html', 'README.md', 'app', 'apple-touch-icon.png', 'assets', 'favicon.ico', 'favicon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'index.html', 'manifest.webmanifest']);
  assert.deepEqual(fs.readdirSync(path.join(site, 'app')).sort(), ['index.html', 'sw.js', 'worker']);
  const files = walk(site);
  // Nothing that only a server can use, and nothing that shows the source.
  assert.deepEqual(
    files.filter((f) => /\.(map|gz|br|sqlite|env)$/.test(f) || /(^|\/)(admin|pay|api|bang-gia|pricing|en)\//.test(f)),
    [],
  );
  assert.deepEqual(
    files.filter((f) => fs.readFileSync(path.join(site, f)).includes('sourceMappingURL')),
    [],
  );
  // Three pages, each filled in and each closed to search engines.
  const pages = files.filter((f) => f.endsWith('.html')).sort();
  assert.deepEqual(pages, ['404.html', 'app/index.html', 'index.html']);
  for (const page of pages) {
    const html = read(page);
    assert.equal(/%%[A-Z_]+%%/.test(html), false, `${page}: nothing left to fill in`);
    assert.match(html, /<meta name="robots" content="noindex, nofollow" \/>/, `${page}: not for search engines`);
  }
});

test('every address in the pages is below the path of the site and has its file', () => {
  for (const page of ['app/index.html', '404.html']) {
    const html = read(page);
    const addresses = [...html.matchAll(/\s(?:href|src)="([^"#][^"]*)"/g)].map((m) => m[1]);
    assert.ok(addresses.length >= 2, `${page} names its files`);
    for (const address of addresses) {
      assert.ok(address.startsWith(base), `${page}: ${address} starts with ${base}`);
      assert.ok(served(address), `${page}: ${address} has a file`);
    }
  }
  // The page at the address of the site itself: its addresses are relative.
  const index = read('index.html');
  const relative = [...index.matchAll(/\s(?:href|src)="([^"]*)"|url=([^"]+)"/g)].map((m) => m[1] || m[2]);
  assert.deepEqual(relative.sort(), ['app/', 'app/', 'favicon.svg']);
  for (const address of relative) assert.ok(served(base + address), `index.html: ${address} has a file`);
});

test('the editor page carries the policy of the server before any of its files, and a configuration that sells nothing', () => {
  const html = read('app', 'index.html');
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]*)" \/>/.exec(html);
  assert.ok(policy, 'the policy is in the page');
  assert.equal(policy[1], STRICT_POLICY.join('; '));
  const firstFile = Math.min(...['<script', '<link rel="stylesheet"', '<link rel="modulepreload"'].map((tag) => html.indexOf(tag)).filter((i) => i >= 0));
  assert.ok(policy.index < firstFile, 'it stands before the scripts and the style sheet');
  // Scripts come from files only: the one block written into the page is data.
  assert.deepEqual(
    [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/g)].map((m) => m[1].trim()),
    ['type="application/json" id="pe-config"'],
  );
  const c = config(html);
  assert.deepEqual(c.providers, [], 'no way to pay');
  assert.deepEqual([c.bank, c.paypal, c.testMode, c.thirdParty, c.ads.house, c.ads.adsenseClient, c.analytics.gaId], [null, null, false, false, false, '', '']);
  assert.equal('testHooks' in c, false, 'no handles of the test suite');
  assert.equal(c.siteName, 'PDF Edit');
});

test('the manifest and the service worker name files of this site only', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual([manifest.id, manifest.start_url, manifest.scope, manifest.name], [`${base}app/`, `${base}app/`, base, 'PDF Edit']);
  assert.ok(manifest.icons.length >= 5);
  for (const icon of manifest.icons) assert.ok(served(icon.src), `${icon.src} has a file`);
  assert.ok(served(manifest.file_handlers[0].action));
  // What the worker fetches when it is installed.
  const worker = read('app', 'sw.js');
  const kept = [...worker.matchAll(/"(\/[^"\s]+\.(?:js|mjs|css|woff2|wasm))"/g)].map((m) => m[1]);
  assert.ok(kept.length >= 20, `the worker lists what the editor starts with (${kept.length})`);
  for (const address of kept) assert.ok(served(address), `${address} has a file`);
  // It finds the site from its own address, not from a path written into it.
  assert.match(worker, /new URL\("\.\.\/",self\.location\.href\)/);
});

test('a second export into the same directory replaces the first; a name is written safely', () => {
  fs.writeFileSync(path.join(site, 'assets', 'left-over.js'), 'old');
  const name = 'Tom & "Jerry" <PDF>';
  const run = exportTo([`--base=${base}`, `--out=${site}`, `--name=${name}`]);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(fs.existsSync(path.join(site, 'assets', 'left-over.js')), false, 'files of the earlier export are gone');
  const html = read('app', 'index.html');
  assert.match(html, /<title>Tom &amp; &quot;Jerry&quot; &lt;PDF&gt; – /);
  assert.equal(config(html).siteName, name);
  assert.equal(html.includes('<PDF>'), false, 'the name opens no tag in the page');
  assert.equal(JSON.parse(read('manifest.webmanifest')).name, name);
  assert.match(read('README.md'), /^# Tom & "Jerry" <PDF>\n/, 'the note for the repository carries the name');
});

test('a directory with other files is never emptied, and a wrong parameter is named', () => {
  const mine = path.join(work, 'my-documents');
  fs.mkdirSync(mine);
  fs.writeFileSync(path.join(mine, 'thesis.docx'), 'years of work');
  const checkout = path.join(work, 'checkout');
  fs.mkdirSync(path.join(checkout, '.git'), { recursive: true });
  fs.writeFileSync(path.join(checkout, '.git', 'HEAD'), 'ref: refs/heads/main');
  const aFile = path.join(work, 'a-file');
  fs.writeFileSync(aFile, 'x');
  const fresh = path.join(work, 'fresh');
  for (const [args, said] of [
    [[`--out=${fresh}`], /thiếu --base/],
    [['--base=pdf-app', `--out=${fresh}`], /--base phải có dạng/],
    [['--base=/a b/', `--out=${fresh}`], /--base phải có dạng/],
    [['--base=/pdf-app/'], /thiếu --out/],
    [['--base=/pdf-app/', `--out=${fresh}`, '--url=https://example.org'], /không hiểu tham số/],
    [['--base=/pdf-app/', `--out=${mine}`], /đang có tệp khác/],
    [['--base=/pdf-app/', `--out=${checkout}`], /bản sao git/],
    [['--base=/pdf-app/', `--out=${aFile}`], /không phải là thư mục/],
  ]) {
    const run = exportTo(args);
    assert.equal(run.status, 1, `${args.join(' ')}: refused`);
    assert.match(run.stderr, /^LỖI: /, args.join(' '));
    assert.match(run.stderr, said, args.join(' '));
    assert.match(run.stderr, /Cách dùng: npm run export:pages/);
  }
  assert.equal(fs.readFileSync(path.join(mine, 'thesis.docx'), 'utf8'), 'years of work');
  assert.equal(fs.readFileSync(path.join(checkout, '.git', 'HEAD'), 'utf8'), 'ref: refs/heads/main');
  assert.equal(fs.readFileSync(aFile, 'utf8'), 'x');
  assert.equal(fs.existsSync(fresh), false, 'a refused export writes nothing');
});

test('the build script asks the same question before it empties a directory', () => {
  const build = (args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' });
  const mine = path.join(work, 'photos');
  fs.mkdirSync(mine);
  fs.writeFileSync(path.join(mine, 'one.jpg'), 'picture');
  const fresh = path.join(work, 'fresh-build');
  for (const [args, said] of [
    [['--free', '--base=/pdf-app/', `--out=${mine}`], /holds files that are not an earlier build/],
    // A path below the root of the host is for the free edition: the pages of the server expect the root.
    [['--base=/pdf-app/', `--out=${fresh}`], /--base is for the free edition only/],
    [['--free', '--base=pdf-app', `--out=${fresh}`], /--base must look like/],
  ]) {
    const run = build(args);
    assert.notEqual(run.status, 0, `${args.join(' ')}: refused`);
    assert.match(run.stderr, said, args.join(' '));
  }
  assert.equal(fs.readFileSync(path.join(mine, 'one.jpg'), 'utf8'), 'picture');
  assert.equal(fs.existsSync(fresh), false, 'a refused build writes nothing');
});

test('the server refuses to start with a free edition as its build', () => {
  const dist = path.join(work, 'free-dist');
  const data = path.join(work, 'data');
  fs.mkdirSync(dist);
  fs.mkdirSync(data);
  const start = () => spawnSync(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], { cwd: work, encoding: 'utf8', timeout: 20000, env: { PATH: process.env.PATH, NODE_ENV: 'development', PORT: '0', HOST: '127.0.0.1', DIST_DIR: dist, DATA_DIR: data } });
  fs.writeFileSync(path.join(dist, 'build.json'), JSON.stringify({ version: '1.0.0', base: '/pdf-app/', free: true, manifest: {}, pages: [] }));
  let run = start();
  assert.equal(run.status, 1, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stderr, /LỖI: máy chủ không khởi động được\./);
  assert.match(run.stderr, /là bản miễn phí .*không dùng được với máy chủ/);
  assert.match(run.stderr, /npm run build/);
  assert.deepEqual(fs.readdirSync(data), [], 'no database was created');
  // Notes of a build that cannot be read are no build either.
  fs.writeFileSync(path.join(dist, 'build.json'), '{ "version": ');
  run = start();
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Không đọc được .*build\.json/);
});
