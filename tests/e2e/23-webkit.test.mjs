// A second browser engine. Every other browser test runs in Chromium; here
// the main flows run once more in WebKit, the engine of Safari, driven over
// WebDriver (no Playwright involved in driving it).
//
// It uses the WebKitGTK that Linux distributions package (Ubuntu:
// `apt install webkit2gtk-driver xvfb`, in newer releases the package is
// called `webkitgtk-webdriver`) and is skipped, with that reason,
// where it is not installed. This is a current WebKit, not the Safari 15 of
// old iPhones: what old browsers lack is covered by 20-browser-support.
// WebDriver sessions are private windows, where WebKit cannot keep files in
// IndexedDB - which is how the site behaves in Safari's private browsing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { startServer, ensureFixtures, FIXTURES, OUT, ROOT } from './launch.mjs';
import { startStaticHost } from './static-host.mjs';

const has = (cmd) => {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const MINI_BROWSER = ['/usr/lib/x86_64-linux-gnu', '/usr/lib/aarch64-linux-gnu', '/usr/lib64', '/usr/lib', '/usr/libexec']
  .flatMap((dir) => ['webkit2gtk-4.1', 'webkit2gtk-4.0', 'webkitgtk-6.0'].map((v) => path.join(dir, v, 'MiniBrowser')))
  .find((p) => fs.existsSync(p));
const missing = [!has('WebKitWebDriver') && 'WebKitWebDriver', !has('xvfb-run') && 'xvfb-run', !MINI_BROWSER && 'MiniBrowser'].filter(Boolean);
const skip = missing.length ? `WebKitGTK is not installed (${missing.join(', ')} missing; apt install webkit2gtk-driver or webkitgtk-webdriver, and xvfb)` : false;

const PORT = 4700 + (process.pid % 200);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
let driver;
let sid = null;

/** One WebDriver command. */
async function wd(method, pathname, body) {
  const res = await fetch(`http://127.0.0.1:${PORT}${pathname}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`WebDriver ${method} ${pathname}: ${res.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json.value;
}
const run = (script, args = []) => wd('POST', `/session/${sid}/execute/sync`, { script, args });
const runAsync = (script, args = []) => wd('POST', `/session/${sid}/execute/async`, { script, args });
const find = async (css) => Object.values(await wd('POST', `/session/${sid}/element`, { using: 'css selector', value: css }))[0];
/**
 * A real click, as WebDriver does it (scrolls into view, checks that nothing
 * covers the element). The ribbon is redrawn whenever the document or the
 * allowance changes, so an element found a moment ago may have been replaced
 * by its twin: it is then looked up again (a few times, and it says so), as
 * Playwright does on its own.
 */
const click = async (css) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await wd('POST', `/session/${sid}/element/${await find(css)}/click`, {});
    } catch (e) {
      if (attempt >= 3 || !/stale element reference/.test(e.message)) throw e;
      console.warn(`WebKit: ${css} was redrawn between lookup and click; looking it up again (${attempt})`);
      await sleep(100);
    }
  }
};
/**
 * Asks the page again and again. A question that falls into the moment in
 * which one page makes way for the next gets no answer, and WebDriver says so:
 * that is "not yet", and the next page is asked. Any other error is one.
 */
async function until(script, timeout = 60000, what = script) {
  const start = Date.now();
  for (;;) {
    const value = await run(script).catch((e) => {
      if (/was not called before the unload event/.test(e.message)) return null;
      throw e;
    });
    if (value) return value;
    if (Date.now() - start > timeout) assert.fail(`WebKit: waited ${timeout} ms for: ${what.slice(0, 120)}`);
    await sleep(150);
  }
}
/**
 * Picks a file the way WebDriver can: the editor opens its file dialog (a
 * hidden file input), and the path is typed into that input.
 */
async function pick(openPicker, file) {
  await run(openPicker);
  await until('return document.querySelectorAll("input[data-pe-picker]").length === 1', 10000, 'the file input of the picker');
  await wd('POST', `/session/${sid}/element/${await find('input[data-pe-picker]')}/value`, { text: file });
}
const freePages = () => runAsync(`const done = arguments[0]; fetch('/api/me', { cache: 'no-store' }).then((r) => r.json()).then((d) => done(d.account.free.remaining));`);
const downloads = () => run('return window.api.test.downloads()');

/** Loads the editor and starts collecting what would be an error. */
async function openEditor(query = '?lang=vi') {
  await wd('POST', `/session/${sid}/url`, { url: `${server.url}/app/${query}` });
  await until('return !!(window.__app && window.__app.homeTab)', 60000, 'the editor to start');
  await run(`
    if (window.__errors) return;
    window.__errors = [];
    window.addEventListener('error', (e) => window.__errors.push('error: ' + e.message));
    window.addEventListener('unhandledrejection', (e) => window.__errors.push('rejection: ' + ((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
    const log = console.error.bind(console);
    console.error = (...a) => { window.__errors.push('console.error: ' + a.map((x) => (x && x.stack) || x).join(' ').slice(0, 300)); log(...a); };
    window.__printed = 0;
    window.print = () => { window.__printed++; };
  `);
}

before(async () => {
  if (skip) return;
  await ensureFixtures();
  server = await startServer({ FREE_PAGES: '50', PAYMENTS_TEST_MODE: '1' });
  // The sandbox of WebKit needs privileges that containers and CI runners do
  // not give; this browser only ever loads the test server.
  const env = { ...process.env, WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
  driver = spawn('xvfb-run', ['-a', '-s', '-screen 0 1400x900x24', 'WebKitWebDriver', `--port=${PORT}`, '--host=127.0.0.1'], { env, stdio: 'ignore', detached: true });
  for (let i = 0; ; i++) {
    try {
      await wd('GET', '/status');
      break;
    } catch (e) {
      if (i > 100) throw new Error(`WebKitWebDriver did not start: ${e.message}`);
      await sleep(200);
    }
  }
  const session = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'MiniBrowser', 'webkitgtk:browserOptions': { binary: MINI_BROWSER, args: ['--automation'] } } } });
  sid = session.sessionId;
  await wd('POST', `/session/${sid}/timeouts`, { script: 90000, pageLoad: 90000 });
  await wd('POST', `/session/${sid}/window/rect`, { width: 1400, height: 900 }).catch(() => {});
  await openEditor();
});
after(async () => {
  if (sid) await wd('DELETE', `/session/${sid}`).catch(() => {});
  if (driver) {
    try {
      process.kill(-driver.pid, 'SIGTERM');
    } catch {
      driver.kill('SIGTERM');
    }
  }
  await server?.close();
});

test('WebKit: a file picked from the computer opens, is drawn and has its text', { skip }, async () => {
  assert.match(await run('return navigator.userAgent'), /AppleWebKit/);
  assert.doesNotMatch(await run('return navigator.userAgent'), /Chrome|Chromium/);
  await pick('document.querySelector(".home-card[data-action=\\"open\\"]").click()', path.join(FIXTURES, 'standard.pdf'));
  await until('return !!window.__app.activeDoc && window.__app.activeDoc.session.name === "standard.pdf" && !!document.querySelector(".doc-view:not(.hidden) .page canvas")', 60000, 'the document to be drawn');
  // Ink on the page: dark pixels where the text and the pictures are.
  const drawn = await until(
    `const c = document.querySelector('.doc-view:not(.hidden) .page canvas');
     const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
     let dark = 0;
     for (let i = 0; i < d.length; i += 4) if (d[i] < 128 && d[i + 3] > 0) dark++;
     return dark > 2000 ? { width: c.width, height: c.height, dark } : null;`,
    30000,
    'ink on the canvas',
  );
  assert.ok(drawn.width > 500 && drawn.height > drawn.width, JSON.stringify(drawn));
  const text = await until('const t = [...document.querySelectorAll(".doc-view:not(.hidden) .textLayer span")].map((s) => s.textContent).join(" "); return t.length > 20 ? t : null', 30000, 'the text layer');
  assert.match(text, /Page 1 heading/);
  assert.equal(await run('return window.__app.activeDoc.session.state.pages.length'), 3);
  assert.ok((await until('return document.querySelectorAll(".doc-view:not(.hidden) .thumbs canvas").length', 30000, 'thumbnails')) >= 1);
});

test('WebKit: a changed document downloads and charges its pages once; other exports of the same pages are free', { skip }, async () => {
  const before = await freePages();
  await run(`
    const d = window.__app.activeDoc;
    d.session.rotatePages([d.session.state.pages[0].uid], 90);
    d.session.addObject(d.session.state.pages[1].uid, { type: 'freetext', rect: [60, 500, 300, 540], text: 'WebKit', contents: 'WebKit', size: 14, color: [0, 0, 0] });
  `);
  await click('.download-btn');
  await until('return window.api.test.downloads().length === 1 && !window.__app.activeDoc.session.dirty', 60000, 'the download');
  const first = (await downloads())[0];
  assert.equal(first.name, 'standard.pdf');
  assert.ok(first.size > 3000, `${first.size} bytes`);
  assert.equal(await freePages(), before - 3);
  // Every conversion once: each hands over a file of its kind.
  const deliver = async (tab, cmd, kind, confirm = false) => {
    const n = (await downloads()).length;
    await click(`.ribbon-tab[data-rtab="${tab}"]`);
    await until(`return !!document.querySelector('.rb-btn[data-cmd="${cmd}"]')`, 10000, `the ${cmd} button`);
    await click(`.rb-btn[data-cmd="${cmd}"]`);
    if (confirm) {
      await until('return !!document.querySelector(".modal .btn.primary")', 10000, `the dialog of ${cmd}`);
      await click('.modal .btn.primary');
    }
    await until(`return window.api.test.downloads().length > ${n} && !document.querySelector('.busy, .modal')`, 90000, `the file of ${cmd}`);
    const file = (await downloads()).at(-1);
    assert.match(file.name, kind, cmd);
    assert.ok(file.size > 100, `${cmd}: ${file.size} bytes`);
  };
  await deliver('convert', 'toText', /\.txt$/);
  await deliver('convert', 'toHtml', /\.html$/);
  await deliver('convert', 'toWord', /\.docx$/);
  await deliver('convert', 'toImage', /_png\.zip$/, true);
  await deliver('tools', 'compress', /\.pdf$/, true);
  assert.equal(await freePages(), before - 3, 'nothing more was charged');
  await click('.ribbon-tab[data-rtab="home"]');
});

test('WebKit: printing runs the print command once; the purchase dialog opens and takes the focus', { skip }, async () => {
  await click('.rb-btn[data-cmd="print"]');
  await until('return !!document.querySelector(".modal .btn.primary")', 10000, 'the print dialog');
  await click('.modal .btn.primary');
  await until('return window.__printed === 1 && !document.querySelector(".busy, .modal") && document.getElementById("print-container").childElementCount === 0', 60000, 'printing to finish');
  await click('.buy-btn');
  assert.ok((await until('return document.querySelectorAll(".modal.paywall .pw-pack").length', 20000, 'the packs')) >= 2);
  assert.equal(await run('return document.querySelector(".modal").contains(document.activeElement)'), true);
  assert.match(await run('const m = document.querySelector(".modal"); return document.getElementById(m.getAttribute("aria-labelledby")).textContent'), /Mua thêm trang/);
  await click('.modal .modal-header .icon-btn');
  await until('return !document.querySelector(".modal")', 10000, 'the dialog to close');
});

test('WebKit: a phone photo with EXIF rotation becomes an upright page', { skip }, async () => {
  // A 400 x 200 JPEG made in this browser, left half red, right half blue,
  // tagged "rotate 90 degrees clockwise": upright it is 200 x 400, red above blue.
  const b64 = await runAsync(`
    const done = arguments[0];
    (async () => {
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 200;
      const g = c.getContext('2d');
      g.fillStyle = '#ff0000';
      g.fillRect(0, 0, 200, 200);
      g.fillStyle = '#0000ff';
      g.fillRect(200, 0, 200, 200);
      const jpg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95))).arrayBuffer());
      const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0];
      const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
      const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
      done(btoa(String.fromCharCode(...jpg.subarray(0, 2), ...app1, ...jpg.subarray(2))));
    })();
  `);
  const photo = path.join(OUT, '23-photo-exif6.jpg');
  fs.writeFileSync(photo, Buffer.from(b64, 'base64'));
  await run('document.querySelector(".tab-home").click()');
  await pick('document.querySelector(".home-card[data-action=\\"images\\"]").click()', photo);
  await until('return !!document.querySelector(".modal .btn.primary")', 20000, 'the dialog of "images to PDF"');
  await click('.modal .btn.primary');
  await until('return !!window.__app.activeDoc && window.__app.activeDoc.session.name === "23-photo-exif6.pdf" && !!document.querySelector(".doc-view:not(.hidden) .page canvas")', 60000, 'the page made from the photo');
  const page = await until(
    `const c = document.querySelector('.doc-view:not(.hidden) .page canvas');
     const g = c.getContext('2d');
     const at = (x, y) => [...g.getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data].slice(0, 3);
     const top = at(0.5, 0.2);
     return top[0] > 180 || top[2] > 180 ? { width: c.width, height: c.height, top, bottom: at(0.5, 0.8), topLeft: at(0.1, 0.25), topRight: at(0.9, 0.25) } : null;`,
    30000,
    'the photo on the canvas',
  );
  const red = ([r, g, b]) => r > 180 && g < 80 && b < 80;
  const blue = ([r, g, b]) => b > 180 && r < 80 && g < 80;
  assert.ok(page.height > page.width * 1.9, `a portrait page: ${JSON.stringify(page)}`);
  assert.ok(red(page.top) && red(page.topLeft) && red(page.topRight) && blue(page.bottom), `red above blue: ${JSON.stringify(page)}`);
});

test('WebKit: a scanned page is read, a word of it is typed over, and the file has the new word', { skip }, async () => {
  await run('document.querySelector(".tab-home").click()');
  await pick('document.querySelector(".home-card[data-action=\\"open\\"]").click()', path.join(ROOT, 'tests', 'fixtures', 'scan-color.pdf'));
  await until('return !!window.__app.activeDoc && window.__app.activeDoc.session.name === "scan-color.pdf" && !!document.querySelector(".doc-view:not(.hidden) .page canvas")', 60000, 'the scan to be drawn');
  await click('.ribbon-tab[data-rtab="edit"]');
  // Where the word is in the window (page 1 is shown whole or scrolled to it).
  const place = (find, word) => run(
    `const d = window.__app.activeDoc;
     const pv = d.viewer.pageViews.get(d.session.state.pages[0].uid);
     const l = pv.scan.lines.find((x) => x.text.includes(arguments[0]));
     if (!l) return 'not found in: ' + pv.scan.lines.map((x) => x.text).join(' | ');
     pv.editLayer.querySelector('[data-line="' + l.id + '"]').scrollIntoView({ block: 'nearest' });
     const w = l.line.words.find((x) => x.t === arguments[1]);
     const [x, y] = pv.getViewport().convertToViewportPoint((w.u0 + w.u1) / 2, l.line.base + l.line.em * 0.3);
     const r = pv.el.getBoundingClientRect();
     return [Math.round(r.left + x), Math.round(r.top + y)];`,
    [find, word],
  );
  await until('return !!document.querySelector(".doc-view:not(.hidden) .edit-layer .scan-block")', 90000, 'the page to be read');
  const at = await place('ngày 12', '12');
  assert.ok(Array.isArray(at), at);
  const mouse = (...presses) => wd('POST', `/session/${sid}/actions`, {
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', duration: 0, x: at[0], y: at[1] }, ...presses.flatMap((ms) => [{ type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }, { type: 'pause', duration: ms }])] }],
  });
  const keys = (...list) => wd('POST', `/session/${sid}/actions`, { actions: [{ type: 'key', id: 'keys', actions: list.flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }] });
  await mouse(700);
  await until('return !!document.querySelector(".text-editor.scan-line")', 10000, 'the line to open');
  await mouse(60, 60); // a double click selects the word
  assert.equal(String(await run('return getSelection().toString()')).trim(), '12');
  await keys('2', '5');
  await keys('\uE00C'); // Escape
  await until('return !document.querySelector(".text-editor") && (window.__app.activeDoc.session.state.pages[0].objects || []).some((o) => o.fromScan && o.text === "25")', 20000, 'the new word to be stored');
  const n = (await downloads()).length;
  await click('.download-btn');
  await until(`return window.api.test.downloads().length > ${n} && !window.__app.activeDoc.session.dirty && !document.querySelector('.busy')`, 60000, 'the download');
  // The document on the screen is the file that was handed over: the word is
  // real text in it, and the line is read with it.
  await until('return !!document.querySelector(".doc-view:not(.hidden) .edit-layer .scan-block")', 90000, 'the page to be read again');
  const texts = await until(
    `const t = [...document.querySelectorAll('.doc-view:not(.hidden) .textLayer span')].map((s) => s.textContent.trim()).filter(Boolean);
     return t.length ? t : null;`,
    30000,
    'the text of the file',
  );
  assert.deepEqual(texts, ['25']);
  await click('.ribbon-tab[data-rtab="home"]');
});

test('WebKit, private window: a file chosen on the home page of the site opens in the editor or is asked for again', { skip }, async () => {
  const errors = await run('return window.__errors');
  assert.deepEqual(errors, [], 'no script error in the editor so far');
  await wd('POST', `/session/${sid}/url`, { url: `${server.url}/` });
  await until('return !!document.querySelector(".dropzone .dz-input, .dz-input")', 30000, 'the drop zone of the home page');
  assert.equal(await run('return document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true, 'the home page does not scroll sideways');
  await wd('POST', `/session/${sid}/element/${await find('.dz-input')}/value`, { text: path.join(FIXTURES, 'ten-pages.pdf') });
  await until('return location.pathname.startsWith("/app/") && !!(window.__app && window.__app.homeTab)', 60000, 'the editor after the hand-over');
  // Private windows of WebKit cannot keep the file for the editor: then the
  // editor must say so. Where the file can be kept, it must open. An empty
  // editor without a word is the one thing that may not happen.
  const outcome = await until(
    `const d = window.__app.activeDoc;
     if (d && d.session.name === 'ten-pages.pdf') return 'opened';
     const toast = [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' ');
     return /Không nhận được tệp từ trang trước|did not arrive/.test(toast) ? 'asked again' : null;`,
    30000,
    'the file or the notice that it did not arrive',
  );
  assert.ok(['opened', 'asked again'].includes(outcome));
});

test('WebKit: the service worker keeps the editor and starts it with the server gone', { skip }, async () => {
  const build = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'build.json'), 'utf8'));
  await run('if (window.__app) window.__app.skipLeaveGuard = true;');
  await openEditor();
  const shell = `pdfedit-shell-${build.sw.build}`;
  const worker = await runAsync(
    `
    const done = arguments[1];
    navigator.serviceWorker.ready.then(async (reg) => {
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
      const kept = (await (await caches.open(arguments[0])).keys()).length;
      done({ scope: new URL(reg.scope).pathname, script: new URL(reg.active.scriptURL).pathname, caches: (await caches.keys()).sort(), kept });
    }, (e) => done({ error: String(e) }));`,
    [shell],
  );
  assert.equal(worker.error, undefined);
  assert.equal(worker.scope, '/app/');
  assert.equal(worker.script, '/app/sw.js');
  assert.equal(worker.kept, build.sw.precache.length + 1, 'the page and every file the editor starts with');
  // The tests above made the editor load files it had not kept at install (fonts, pdf.js data): kept since, for this build.
  assert.ok(worker.caches.includes(shell));
  for (const name of worker.caches) assert.ok(name.endsWith(`-${build.sw.build}`), name);
  // What the workers fetch themselves is kept as well: here the text recogniser.
  const readScan = async () => {
    await run('document.querySelector(".tab-home").click()');
    await pick('document.querySelector(".home-card[data-action=\\"open\\"]").click()', path.join(ROOT, 'tests', 'fixtures', 'scan-bw.pdf'));
    await until('return !!window.__app.activeDoc && window.__app.activeDoc.session.name === "scan-bw.pdf"', 60000, 'the scan to open');
    await until(
      `const c = document.querySelector('.doc-view:not(.hidden) .page canvas');
       if (!c) return false;
       const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
       let dark = 0;
       for (let i = 0; i < d.length; i += 4) if (d[i] < 128 && d[i + 3] > 0) dark++;
       return dark > 5000;`,
      30000,
      'the picture of the scanned page',
    );
    await click('.ribbon-tab[data-rtab="edit"]');
    await until('return !!document.querySelector(".doc-view:not(.hidden) .edit-layer .scan-block")', 90000, 'the scanned page to be read');
    await click('.ribbon-tab[data-rtab="home"]');
  };
  await readScan();
  const later = await runAsync('const done = arguments[1]; caches.open(arguments[0]).then((c) => c.keys()).then((k) => done(k.map((r) => new URL(r.url).pathname)));', [`pdfedit-assets-${build.sw.build}`]);
  for (const file of [/^\/app\/worker\/ocr-/, /^\/assets\/ocr-.*\.traineddata$/, /^\/assets\/ocr-.*\.wasm$/]) assert.ok(later.some((p) => file.test(p)), `${file} is kept: ${later.join(', ')}`);

  await server.pause();
  try {
    await run('window.__app.skipLeaveGuard = true;');
    await wd('POST', `/session/${sid}/refresh`, {});
    await until('return !!(window.__app && window.__app.homeTab) && !!document.querySelector(".home-card")', 30000, 'the editor to start from the kept copy');
    assert.equal(await run('return !!navigator.serviceWorker.controller'), true);
    // The server stays the only one that can say how many pages are left.
    assert.equal(await runAsync(`const done = arguments[0]; fetch('/api/me', { cache: 'no-store' }).then(() => done('answered'), () => done('failed'));`), 'failed');
    // A file from the computer opens: the pdf.js worker is among the kept files.
    await pick('document.querySelector(".home-card[data-action=\\"open\\"]").click()', path.join(FIXTURES, 'standard.pdf'));
    await until('return !!window.__app.activeDoc && !!document.querySelector(".doc-view:not(.hidden) .page canvas")', 60000, 'the document to be drawn without the server');
    await readScan();
  } finally {
    await server.resume();
  }
});

// The free edition (scripts/export-static.mjs) on a host that only serves
// files, below a path, as GitHub Pages serves a project site. It has no test
// handles: what happened is read from the page (the title marks a changed
// document with a star) and from the requests the host noted.
test('WebKit: the free edition below a path starts, downloads without asking a server, and starts with its host gone', { skip }, async () => {
  const BASE = '/pdf-app/';
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfedit-pages-webkit-'));
  const site = path.join(work, 'site');
  const exported = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'export-static.mjs'), `--base=${BASE}`, `--out=${site}`], { encoding: 'utf8' });
  assert.equal(exported.status, 0, exported.stderr || exported.stdout);
  const host = await startStaticHost(site, BASE);
  const drawn = 'return !!document.querySelector(".doc-view:not(.hidden) .page canvas")';
  const changed = 'return /\\*/.test(document.title) && !document.querySelector(".download-btn").disabled';
  const saved = 'return !/\\*/.test(document.title)';
  const refusals = 'return document.querySelectorAll(".modal.offline-notice, .modal.paywall, .toast.error").length';
  /** Turns the first page and downloads: afterwards the document is no longer marked as changed. */
  const changeAndDownload = async () => {
    await click('.rb-btn[data-cmd="rotR"]');
    await until(changed, 20000, 'the change to show in the title');
    await click('.download-btn');
    await until(saved, 30000, 'the download to finish');
    assert.equal(await run(refusals), 0, 'nothing was refused');
  };
  try {
    await run('if (window.__app) window.__app.skipLeaveGuard = true;');
    // The address of the site itself leads to the editor.
    await wd('POST', `/session/${sid}/url`, { url: `${host.url}/` });
    await until(`return location.pathname === "${BASE}app/" && !!document.querySelector(".home-card")`, 60000, 'the editor of the free edition to start');
    await run(`
      window.__refused = [];
      document.addEventListener('securitypolicyviolation', (e) => window.__refused.push(e.violatedDirective + ' ' + e.blockedURI));
    `);
    assert.equal(await run('return document.querySelectorAll(".quota-pill, .buy-btn").length'), 0, 'no page counter and nothing to buy');
    assert.equal(await run('return typeof window.__app'), 'undefined');

    await pick('document.querySelector(".tab-new").click()', path.join(FIXTURES, 'ten-pages.pdf'));
    await until(drawn, 60000, 'the document to be drawn');
    await changeAndDownload();

    const worker = await runAsync(`
      const done = arguments[0];
      navigator.serviceWorker.ready.then(async (reg) => {
        if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
        done({ scope: new URL(reg.scope).pathname, script: new URL(reg.active.scriptURL).pathname });
      }, (e) => done({ error: String(e) }));`);
    assert.deepEqual(worker, { scope: `${BASE}app/`, script: `${BASE}app/sw.js` });
    // Nobody was asked for anything but files of the site, and none of them was missing.
    assert.deepEqual(
      host.requests.filter((r) => r.method !== 'GET' || /\/api\//.test(r.path) || (r.path.startsWith(BASE) && r.status >= 400)).map((r) => `${r.method} ${r.path} ${r.status}`),
      [],
    );
    // The policy written into the page lets all of the editor's own files through.
    assert.deepEqual(await run('return window.__refused'), []);

    await host.pause();
    try {
      await wd('POST', `/session/${sid}/refresh`, {});
      await until('return !!document.querySelector(".home-card") && !!navigator.serviceWorker.controller', 30000, 'the editor to start from the kept copy');
      await pick('document.querySelector(".tab-new").click()', path.join(FIXTURES, 'standard.pdf'));
      await until(drawn, 60000, 'the document to be drawn without the host');
      // Nothing is charged here, so a download needs no connection.
      await changeAndDownload();
    } finally {
      await host.resume();
    }
  } finally {
    await host.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
