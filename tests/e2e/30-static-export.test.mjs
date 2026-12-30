// The free edition on a host that only serves files (scripts/export-static.mjs),
// the way GitHub Pages serves a project site: below a path, with no server
// behind it. Nothing is counted or sold there, and the editor asks nobody:
// it opens, changes, downloads, prints and converts with the site's own
// files alone, and as an installed app also with the host gone.
//
// The host of these tests (static-host.mjs) has no API and notes every
// request. There are no test handles in this edition (window.__app): the
// tests use the interface.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { PDFDocument } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, ensureFixtures, devices, FIXTURES, ROOT, ACTIVE, waitDownload, waitNewDownload, downloadCount, waitUntil, forgetCache, appErrors } from './launch.mjs';
import { startStaticHost } from './static-host.mjs';
import { vi } from '../../src/web/locales.js';

// A project site of GitHub Pages: https://<user>.github.io/pdf-app/
const BASE = '/pdf-app/';
const WITH_WORKER = { serviceWorkers: 'allow' };
// A sentence that only the code of the free edition holds (src/web/billing.js).
const MARK = 'The free edition has no server';

let work;
let site;
let host;

before(async () => {
  await ensureFixtures();
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfedit-pages-'));
  site = path.join(work, 'site');
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'export-static.mjs'), `--base=${BASE}`, `--out=${site}`], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  host = await startStaticHost(site, BASE);
});
after(async () => {
  await closeBrowser();
  if (host) await host.close();
  if (work) fs.rmSync(work, { recursive: true, force: true });
});

const ten = () => path.join(FIXTURES, 'ten-pages.pdf');

/** Opens a document the way a visitor does: the "+" of the title bar and the file dialog. */
async function openFile(page, file) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tab-new')]);
  await chooser.setFiles(file);
  await page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 30000 });
}

const editorReady = (page) => page.waitForSelector('.home-card', { timeout: 30000 });

/** Requests the host got that a file host cannot answer, or that left the site. */
const strayRequests = () => host.requests.filter((r) => r.method !== 'GET' || !r.path.startsWith(BASE) || /\/api\//.test(r.path) || r.status >= 400).map((r) => `${r.method} ${r.path} ${r.status}`);

const visible = (page, selector) => page.$$eval(selector, (els) => els.filter((e) => e.getClientRects().length).length);

async function fileMenuItems(page) {
  await page.click('.ribbon-file');
  await page.waitForSelector('.menu .menu-item');
  const items = await page.$$eval('.menu .menu-item .mi-label', (els) => els.map((e) => e.textContent));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.menu', { state: 'detached' });
  return items;
}

test('the address of the site leads to the editor, where nothing is counted or sold', async () => {
  host.requests.length = 0;
  const ctx = await launchApp({ server: host, pagePath: '/' });
  const { page } = ctx;
  try {
    await page.waitForURL(`**${BASE}app/`, { timeout: 30000 });
    await editorReady(page);
    // No allowance, nothing to buy, no account.
    assert.equal(await page.$('.quota-pill'), null, 'no page counter');
    assert.equal(await page.$('.buy-btn'), null, 'no "buy pages" button');
    const menu = await fileMenuItems(page);
    assert.ok(menu.length > 8, `the File menu is there: ${menu.join(' | ')}`);
    assert.equal(menu.includes(vi['account.title']), false, 'no account in the File menu');
    assert.equal(menu.includes(vi['quota.buy']), false, 'nothing to buy in the File menu');
    // The editor is the whole site: no link leads to a page that is not there.
    assert.equal(await page.$eval('.app-logo', (e) => e.tagName), 'SPAN', 'the logo is no link back to a site');
    const links = await page.$$eval('a[href]', (els) => els.map((a) => a.getAttribute('href')));
    assert.deepEqual(links, [], 'no links on the start screen');
    // The handles of the test suite are not in this edition.
    assert.deepEqual(await page.evaluate(() => [typeof window.__app, typeof window.api.test]), ['undefined', 'undefined']);
    assert.deepEqual(strayRequests(), []);
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('a document is changed, downloaded, converted and printed without asking any server', async () => {
  host.requests.length = 0;
  const ctx = await launchApp({ server: host });
  const { page } = ctx;
  try {
    await openFile(page, ten());
    // A change: the first page is turned, and a line of text is typed (its font comes from the site's own path).
    await page.click('.rb-btn[data-cmd="rotR"]');
    await page.click('.rb-btn[data-cmd="addText"]');
    const box = await page.locator(`${ACTIVE} .page`).first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
    await page.keyboard.type('Bản miễn phí');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.download-btn').disabled);

    // Download: ten pages that cost nothing.
    await page.click('.download-btn');
    const file = await waitDownload(ctx, 'ten-pages.pdf');
    const doc = await PDFDocument.load(fs.readFileSync(file));
    assert.equal(doc.getPageCount(), 10);
    assert.notEqual(doc.getPage(0).getRotation().angle % 180, doc.getPage(1).getRotation().angle % 180, 'the first page is turned in the file');

    // Another kind of export (text), then printing.
    await page.click('.ribbon-tab[data-rtab="convert"]');
    await page.click('.rb-btn[data-cmd="toText"]');
    const text = fs.readFileSync(await waitDownload(ctx, 'ten-pages.txt'), 'utf8');
    assert.match(text, /Bản miễn phí/, 'the text that was typed is in the converted file');
    await page.evaluate(() => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls++;
      };
    });
    await page.click('.ribbon-tab[data-rtab="home"]');
    await page.click('.rb-btn[data-cmd="print"]');
    await page.waitForSelector('.modal .btn.primary');
    await page.click('.modal .btn.primary');
    await page.waitForFunction(() => window.__printCalls === 1, null, { timeout: 30000 });

    // Nobody was asked and nothing was refused.
    assert.equal(await visible(page, '.modal.offline-notice, .modal.paywall, .toast.error'), 0, 'no refusal on the screen');
    assert.ok(host.requests.some((r) => /\/assets\/fonts\/.+\.ttf$/.test(r.path) && r.status === 200), 'the font of the text box came from the site');
    assert.deepEqual(strayRequests(), []);
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('installed: the editor starts, opens and downloads with the host gone', async () => {
  const ctx = await launchApp({ server: host, context: WITH_WORKER });
  const { page } = ctx;
  try {
    const worker = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
      const kept = [];
      for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) kept.push(new URL(r.url).pathname);
      return { scope: new URL(reg.scope).pathname, script: new URL(reg.active.scriptURL).pathname, kept };
    });
    assert.deepEqual([worker.scope, worker.script], [`${BASE}app/`, `${BASE}app/sw.js`], 'the worker controls the editor of this site only');
    assert.ok(worker.kept.includes(`${BASE}app/`), 'the page is kept');
    assert.ok(worker.kept.length > 20 && worker.kept.every((p) => p.startsWith(BASE)), `what is kept belongs to this site: ${worker.kept.slice(0, 3).join(', ')}...`);

    await host.pause();
    await forgetCache(ctx);
    try {
      await page.reload({ waitUntil: 'load' });
      await editorReady(page);
      await openFile(page, ten());
      await page.click('.rb-btn[data-cmd="rotR"]');
      await page.waitForFunction(() => !document.querySelector('.download-btn').disabled);
      await page.click('.download-btn');
      const file = await waitDownload(ctx, 'ten-pages.pdf');
      assert.equal((await PDFDocument.load(fs.readFileSync(file))).getPageCount(), 10);
      assert.equal(await visible(page, '.modal.offline-notice, .toast.error'), 0, 'nothing is refused for lack of a connection');
    } finally {
      await host.resume();
    }
    // (the worker tries the host first for the page; the browser notes that this failed)
    assert.deepEqual(
      appErrors(ctx.logs).filter((l) => !/ERR_CONNECTION_REFUSED/.test(l)),
      [],
    );
  } finally {
    await ctx.close();
  }
});

test('installed: the text of a scanned page is changed, and once the recogniser was used also with the host gone', async (t) => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
  } catch {
    return t.skip('pdftotext (poppler-utils) is not installed');
  }
  host.requests.length = 0;
  const ctx = await launchApp({ server: host, context: WITH_WORKER });
  const { page } = ctx;
  const scanned = path.join(ROOT, 'tests', 'fixtures', 'scan-bw.pdf');
  // The heading of the page is typed over; returns what the file says then.
  const change = async (to) => {
    const had = downloadCount(ctx, 'scan-bw.pdf');
    await openFile(page, scanned);
    await page.click('.ribbon-tab[data-rtab="edit"]');
    const lines = page.locator(`${ACTIVE} .edit-layer .scan-block`);
    await lines.first().waitFor({ timeout: 60000 });
    let found = false;
    for (const box of await Promise.all((await lines.all()).map((l) => l.boundingBox()))) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(70);
      await page.mouse.up();
      const text = page.locator(`${ACTIVE} .text-editor.scan-line:not(.scan-cover)`);
      await text.waitFor({ timeout: 5000 });
      found = (await text.textContent()).trim() === 'QUYẾT ĐỊNH';
      if (found) await page.keyboard.press('Control+a');
      if (found) await page.keyboard.type(to);
      await page.keyboard.press('Escape');
      await page.waitForSelector(`${ACTIVE} .text-editor`, { state: 'detached' });
      if (found) break;
    }
    assert.ok(found, 'the heading was read');
    await page.click('.download-btn');
    const file = await waitNewDownload(ctx, 'scan-bw.pdf', had);
    return execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' }).trim();
  };
  try {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    });
    assert.equal(await change('THÔNG BÁO'), 'THÔNG BÁO');
    assert.ok(host.requests.some((r) => /\/assets\/ocr-.+\.traineddata/.test(r.path) && r.status === 200), 'the recogniser came from the site');
    assert.deepEqual(strayRequests(), []);
    await host.pause();
    await forgetCache(ctx);
    try {
      await page.reload({ waitUntil: 'load' });
      await editorReady(page);
      assert.equal(await change('CÔNG VĂN'), 'CÔNG VĂN');
    } finally {
      await host.resume();
    }
    assert.deepEqual(
      appErrors(ctx.logs).filter((l) => !/ERR_CONNECTION_REFUSED/.test(l)),
      [],
    );
  } finally {
    await ctx.close();
  }
});

/** Turns a copy of the exported site into the next build of it: other names, nothing left of the old bundle. */
function nextBuild(dir) {
  const read = (...p) => fs.readFileSync(path.join(dir, ...p), 'utf8');
  const [, old] = /assets\/(app-[A-Z0-9]{8}\.js)/.exec(read('app', 'index.html'));
  const next = 'app-NEXTAAAA.js';
  fs.renameSync(path.join(dir, 'assets', old), path.join(dir, 'assets', next));
  for (const p of [['app', 'index.html'], ['app', 'sw.js']]) fs.writeFileSync(path.join(dir, ...p), read(...p).replaceAll(old, next));
  const worker = read('app', 'sw.js');
  const names = [...new Set(worker.match(/"[0-9a-f]{12}"/g))];
  assert.equal(names.length, 1, 'the name of the build');
  fs.writeFileSync(path.join(dir, 'app', 'sw.js'), worker.replaceAll(names[0], '"aaaaaaaaaaaa"'));
  return { old, next };
}

test('an update reaches the installed app at its next start, and the files of two builds are never mixed', async () => {
  const dir = path.join(work, 'updated');
  fs.cpSync(site, dir, { recursive: true });
  const own = await startStaticHost(dir, BASE);
  const ctx = await launchApp({ server: own, context: WITH_WORKER });
  const state = async (page) => {
    await editorReady(page);
    return page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
      return { bundle: document.querySelector('script[type=module]').src.split('/').pop(), builds: (await caches.keys()).filter((n) => n.startsWith('pdfedit-shell-')).map((n) => n.slice(14)).sort() };
    });
  };
  const start = async () => {
    const page = await ctx.context.newPage();
    await page.goto(`${own.url}/app/`, { waitUntil: 'load' });
    return page;
  };
  try {
    const first = await state(ctx.page);
    const [build] = first.builds;
    const names = nextBuild(dir);
    assert.equal(first.bundle, names.old);
    // (the last window closes, the update takes over when the app starts again)
    let page = await start();
    await ctx.page.close();
    // The host allows ten minutes for the old page; the app does not wait for that.
    assert.equal((await state(page)).bundle, names.next, 'the first start after the update');
    await waitUntil(page, () => navigator.serviceWorker.getRegistration().then((r) => !!r.waiting));
    assert.deepEqual((await state(page)).builds, ['aaaaaaaaaaaa', build].sort(), 'the new files wait next to the old ones');
    await page.close();
    page = await start();
    await waitUntil(page, () => caches.keys().then((names) => names.filter((n) => n.startsWith('pdfedit-shell-')).length === 1));
    assert.deepEqual(await state(page), { bundle: names.next, builds: ['aaaaaaaaaaaa'] });
    await openFile(page, ten());
    assert.deepEqual(own.requests.filter((r) => r.status >= 400).map((r) => r.path), []);
  } finally {
    await ctx.close();
    await own.close();
  }
});

test('the browser finds an installable app below the path of the site', async () => {
  const ctx = await launchApp({ server: host, context: WITH_WORKER });
  const { page } = ctx;
  try {
    await page.evaluate(() => navigator.serviceWorker.ready);
    const cdp = await ctx.context.newCDPSession(page);
    const manifest = await cdp.send('Page.getAppManifest');
    assert.equal(new URL(manifest.url).pathname, `${BASE}manifest.webmanifest`);
    assert.deepEqual(manifest.errors, []);
    const data = JSON.parse(manifest.data);
    assert.deepEqual([data.id, data.start_url, data.scope], [`${BASE}app/`, `${BASE}app/`, BASE]);
    for (const icon of data.icons) {
      const res = await fetch(host.origin + icon.src);
      assert.equal(res.status, 200, `${icon.src} is served`);
    }
    // (a test browser has no profile to install into: that is the only thing in the way)
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito'), []);
  } finally {
    await ctx.close();
  }
});

test('the install steps promise what this edition does: downloads work without a connection', async () => {
  for (const [name, context] of [
    ['computer', {}],
    ['iPhone', { ...devices['iPhone 13'] }],
  ]) {
    const ctx = await launchApp({ server: host, pagePath: '/app/?install=1', context });
    const { page } = ctx;
    try {
      await page.waitForSelector('.modal.install-modal', { timeout: 20000 });
      const said = await page.$eval('.modal.install-modal', (e) => e.textContent);
      assert.ok(said.includes(vi['install.offlineNoteFree']), `${name}: ${said}`);
      assert.equal(said.includes(vi['install.offlineNote']), false, `${name}: nothing about pages counted by a server`);
      assert.equal(said.includes(vi['install.ios.note']), false, `${name}: nothing about pages that were bought`);
      assert.deepEqual(appErrors(ctx.logs), []);
    } finally {
      await ctx.close();
    }
  }
});

test('a link of the edition that sells pages opens nothing here', async () => {
  const ctx = await launchApp({ server: host, pagePath: '/app/?buy=p100' });
  const { page } = ctx;
  try {
    await page.waitForTimeout(500);
    assert.equal(await visible(page, '.modal'), 0, 'no purchase dialog');
    assert.equal(new URL(page.url()).search, '', 'the address is tidied');
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('search engines are asked to stay away, and the page lets nothing out to another site', async () => {
  for (const address of ['', 'app/', 'khong-co/trang-nay']) {
    const html = await (await fetch(host.url + '/' + address)).text();
    assert.match(html, /<meta name="robots" content="noindex, nofollow" \/>/, `/${address} is not for search engines`);
  }
  // Another site, to see whether anything reaches it.
  const other = await startStaticHost(site, '/');
  const ctx = await launchApp({ server: host });
  const { page } = ctx;
  try {
    const result = await page.evaluate(async (elsewhere) => {
      const refused = [];
      document.addEventListener('securitypolicyviolation', (e) => refused.push(e.violatedDirective));
      const sent = await fetch(`${elsewhere}/app/?leak=1`, { mode: 'no-cors' }).then(
        () => true,
        () => false,
      );
      const img = new Image();
      img.src = `${elsewhere}/favicon.svg?leak=2`;
      const s = document.createElement('script');
      s.textContent = 'window.__inline = 1';
      document.head.appendChild(s);
      await new Promise((r) => setTimeout(r, 300));
      return { sent, refused, inline: window.__inline === 1 };
    }, other.origin);
    assert.equal(result.sent, false, 'a request to another site is refused');
    assert.equal(result.inline, false, 'a script written into the page does not run');
    assert.ok(result.refused.some((d) => d.startsWith('connect-src')) && result.refused.some((d) => d.startsWith('img-src')) && result.refused.some((d) => d.startsWith('script-src')), `refused by the policy of the page: ${result.refused.join(', ')}`);
    assert.deepEqual(other.requests, [], 'nothing arrived at the other site');
  } finally {
    await ctx.close();
    await other.close();
  }
});

test('an address that does not exist says so and leads to the editor', async () => {
  host.requests.length = 0;
  const ctx = await launchApp({ server: host, pagePath: '/khong-co/trang-nay' });
  const { page } = ctx;
  try {
    assert.match(await page.textContent('h1'), /Không tìm thấy trang/);
    assert.deepEqual(
      host.requests.filter((r) => r.status >= 400).map((r) => r.path),
      [`${BASE}khong-co/trang-nay`],
      'only the address itself is missing, not a file of the page',
    );
    await page.click('main a');
    await editorReady(page);
    assert.equal(new URL(page.url()).pathname, `${BASE}app/`);
  } finally {
    await ctx.close();
  }
});

test('the edition a server runs holds no code of the free edition', () => {
  const scripts = (dir) => [
    ...fs
      .readdirSync(path.join(dir, 'assets'))
      .filter((f) => f.endsWith('.js'))
      .map((f) => path.join(dir, 'assets', f)),
    path.join(dir, 'app', 'sw.js'),
  ];
  const holding = (dir, what) => scripts(dir).filter((f) => fs.readFileSync(f, 'utf8').includes(what)).map((f) => path.basename(f));
  // (the sentence is found where it must be: otherwise the lines below prove nothing)
  assert.equal(holding(site, MARK).length, 1, 'the free edition holds the mark');
  const dist = path.join(ROOT, 'dist');
  assert.deepEqual(holding(dist, MARK), [], 'the built edition of the server has no free branch');
  // The name the build replaces is gone from both: nothing in a page can set it.
  assert.deepEqual(holding(dist, '__FREE_EDITION__'), []);
  assert.deepEqual(holding(site, '__FREE_EDITION__'), []);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dist, 'build.json'), 'utf8')).free, false);
});
