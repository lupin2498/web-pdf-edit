// Helpers for the browser end-to-end tests: start the server in-process,
// open the site in Chromium (Playwright) and collect downloads.
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { unzipSync } from 'fflate';
import { loadConfig } from '../../server/config.mjs';
import { createApp } from '../../server/app.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright-core');
export { devices };
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXTURES = path.join(ROOT, 'tests', 'fixtures', 'generated');
export const OUT = path.join(ROOT, 'tests', 'output', 'e2e');
fs.mkdirSync(OUT, { recursive: true });

// A pre-installed browser (CI images, cloud sessions) is used when present.
const SYSTEM_CHROMIUM = process.env.PW_CHROMIUM || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : null);

export async function ensureFixtures() {
  if (!fs.existsSync(path.join(FIXTURES, 'ten-pages.pdf'))) {
    const mod = await import('../fixtures/make-fixtures.mjs');
    await mod.makeFixtures();
  }
}

/**
 * Starts the web server on a free port (or on `options.port`). `env`
 * overrides the configuration; the other options go to createApp().
 *
 * pause() makes the server unreachable, as when it is down or the network is
 * gone - for the page and for its service worker alike - and resume() brings
 * it back at the same address with everything it knew.
 */
export async function startServer(env = {}, options = {}) {
  if (!fs.existsSync(path.join(ROOT, 'dist', 'build.json'))) throw new Error('No build found: run "npm run build" before the e2e tests.');
  const config = loadConfig({ DATA_DIR: ':memory:', PORT: '0', FREE_PAGES: '100000', FREE_IP_DAILY_PAGES: '0', PAYMENTS_TEST_MODE: '1', ...env });
  const logs = [];
  const log = { info: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.map((x) => (x && x.stack) || x).join(' ')) };
  const { port: wanted = 0, ...appOptions } = options;
  // The editor exposes its test handles (window.__app, window.api.test).
  const app = await createApp(config, { log, testHooks: true, ...appOptions });
  let server = null;
  let port = wanted;
  const listen = async () => {
    if (server) return;
    const s = http.createServer((req, res) => app.handle(req, res));
    await new Promise((resolve, reject) => {
      s.once('error', reject);
      s.listen(port, '127.0.0.1', resolve);
    });
    server = s;
    port = s.address().port;
  };
  const unlisten = async () => {
    if (!server) return;
    const s = server;
    server = null;
    s.closeAllConnections?.();
    await new Promise((r) => s.close(r));
  };
  await listen();
  const url = `http://127.0.0.1:${port}`;
  return {
    app,
    config,
    url,
    port,
    logs,
    pause: unlisten,
    resume: listen,
    async close() {
      await unlisten();
      app.close();
    },
  };
}

// Disk path of a test file -> URL the page can fetch it from.
export function fileUrl(p) {
  const rel = path.relative(ROOT, path.resolve(p));
  if (rel.startsWith('..')) throw new Error(`Test files must live inside the repository: ${p}`);
  return `/__fixtures/${rel.split(path.sep).map(encodeURIComponent).join('/')}`;
}

let browserPromise = null;
function getBrowser() {
  // Without a UTF-8 locale Chromium names downloads with accented names
  // "download" (containers often run with LANG unset).
  const env = { ...process.env, LANG: process.env.LANG && /utf-?8/i.test(process.env.LANG) ? process.env.LANG : 'C.UTF-8' };
  if (!browserPromise) browserPromise = chromium.launch({ executablePath: SYSTEM_CHROMIUM || undefined, args: ['--no-sandbox'], env });
  return browserPromise;
}

/**
 * Opens the editor (or another page of the site) in a fresh browser context.
 *
 *   files     documents to open right away (disk paths)
 *   env       server configuration overrides
 *   server    reuse a server started with startServer()
 *   pagePath  page to load (default: the editor)
 *   context   extra Playwright context options (viewport, device...)
 *
 * The service worker of the editor is not registered (serviceWorkers:
 * 'block'): what it answers from its own copies (the editor page, the files
 * under /assets/) never reaches the routes a test sets up, so a font held
 * back or a request refused by a test would arrive all the same. The tests
 * of the installed app ask for it with context: { serviceWorkers: 'allow' }.
 */
export async function launchApp({ files = [], env = {}, server = null, pagePath = '/app/', context = {}, serverOptions = {} } = {}) {
  const srv = server || (await startServer(env, serverOptions));
  const browser = await getBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true, locale: 'vi-VN', serviceWorkers: 'block', ...context });
  const logs = [];
  const downloads = [];
  const attach = (page) => {
    page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
    page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
    page.on('download', (d) => {
      const item = { name: d.suggestedFilename(), file: path.join(OUT, d.suggestedFilename()), done: false, error: null };
      downloads.push(item);
      d.saveAs(item.file).then(
        () => (item.done = true),
        (e) => {
          item.error = e;
          item.done = true;
        },
      );
    });
  };
  ctx.on('page', attach);
  // Test documents are served straight from the repository. (Not on a host
  // that only serves files, tests/e2e/static-host.mjs: its tests pick files by
  // hand, and Playwright turns the browser's own cache off where there is a
  // route. What an update of the site does to that cache is tested there.)
  const fileHost = srv.app.billing === null;
  if (!fileHost) await ctx.route('**/__fixtures/**', (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/__fixtures\//, ''));
    const file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ body: fs.readFileSync(file), contentType: 'application/octet-stream' });
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const orig = console.error.bind(console);
    console.error = (...a) => orig(...a.map((x) => (x && x.stack ? x.stack : x)));
    window.addEventListener('unhandledrejection', (e) => orig('[unhandledrejection]', e.reason && (e.reason.stack || e.reason)));
  });
  await page.goto(srv.url + pagePath, { waitUntil: 'load' });
  if (pagePath.startsWith('/app')) {
    // Without test handles (serverOptions.testHooks false) the home screen tells that the editor is ready.
    await page.waitForFunction(() => (window.__app ? !!window.__app.homeTab : !!document.querySelector('.home-card')), null, { timeout: 30000 });
    if (files.length) {
      await page.evaluate((urls) => window.__app.openPaths(urls), files.map(fileUrl));
      await page.waitForSelector('.doc-view:not(.hidden) .page canvas', { timeout: 30000 });
    }
  }
  const result = {
    page,
    context: ctx,
    logs,
    downloads,
    server: srv,
    url: srv.url,
    billing: srv.app.billing,
    async close() {
      await ctx.close().catch(() => {});
      if (!server) await srv.close();
    },
  };
  // Tests written for the desktop app call ctx.app.close().
  result.app = { close: () => result.close() };
  return result;
}

export async function closeBrowser() {
  if (!browserPromise) return;
  const b = await browserPromise;
  browserPromise = null;
  await b.close().catch(() => {});
}

// Answers the next file dialogs with the given results (in order): arrays of
// disk paths for "open", a disk path for "save", null to cancel.
export const queueDialog = (page, ...results) =>
  page.evaluate(
    (r) => window.api.test.queueDialog(r),
    results.map((r) => (Array.isArray(r) ? r.map(fileUrl) : r)),
  );

/** Waits until the browser finished downloading `name` and returns its path. */
export async function waitDownload(ctx, nameOrPath, timeout = 30000) {
  const name = path.basename(nameOrPath);
  const start = Date.now();
  for (;;) {
    const item = [...ctx.downloads].reverse().find((d) => d.name === name);
    if (item && item.done) {
      if (item.error) throw item.error;
      return item.file;
    }
    if (Date.now() - start > timeout) throw new Error(`Download "${name}" did not arrive (got: ${ctx.downloads.map((d) => d.name).join(', ') || 'nothing'})`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Waits for a ZIP download and unpacks it into `dir`; returns the file names. */
export async function unzipDownload(ctx, name, dir) {
  const file = await waitDownload(ctx, name);
  const entries = unzipSync(new Uint8Array(fs.readFileSync(file)));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, data] of Object.entries(entries)) fs.writeFileSync(path.join(dir, n), data);
  return Object.keys(entries);
}

export const pageBox = async (page, i = 0) => (await page.$$('.page'))[i].boundingBox();

export const docState = (page) =>
  page.evaluate(() => {
    const d = window.__app.activeDoc;
    if (!d) return null;
    return JSON.parse(JSON.stringify({ name: d.session.name, dirty: d.session.dirty, pages: d.session.state.pages, outline: d.session.state.outline }));
  });

export async function waitToast(page, re = null, timeout = 20000) {
  await page.waitForFunction(
    ([src, flags]) => {
      const rx = src ? new RegExp(src, flags) : null;
      return [...document.querySelectorAll('.toast.success')].some((t) => !rx || rx.test(t.textContent));
    },
    [re ? re.source : null, re ? re.flags : ''],
    { timeout },
  );
}

export async function clearToasts(page) {
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
}

// Console errors that indicate a bug in the app (ignores browser noise).
export function appErrors(logs) {
  return logs.filter((l) => /^\[(pageerror|error)\]/.test(l) && !/Autofill|DevTools|favicon|ERR_BLOCKED_BY_CLIENT|adsbygoogle/.test(l));
}

export const account = (page) => page.evaluate(() => fetch('/api/me', { cache: 'no-store' }).then((r) => r.json()).then((d) => d.account));

// ---------------------------------------------------------------------------
// Helpers for the web-only flows (pages, payments, landing pages).

export const ACTIVE = '.doc-view:not(.hidden)';

/** Opens a document from disk in the running editor and waits for it. */
export async function openDoc(page, file) {
  const name = path.basename(file);
  await page.evaluate((u) => window.__app.openPaths([u]), fileUrl(file));
  await page.waitForFunction((n) => window.__app.activeDoc && window.__app.activeDoc.session.name === n, name, { timeout: 30000 });
  await page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 30000 });
}

/** Number of finished downloads with this file name. */
export const downloadCount = (ctx, name) => ctx.downloads.filter((d) => d.name === name).length;

/** Waits for one more download of `name` than `before` and returns its path. */
export async function waitNewDownload(ctx, name, before, timeout = 30000) {
  const start = Date.now();
  for (;;) {
    const list = ctx.downloads.filter((d) => d.name === name);
    if (list.length > before && list[list.length - 1].done) {
      const item = list[list.length - 1];
      if (item.error) throw item.error;
      return item.file;
    }
    if (Date.now() - start > timeout) throw new Error(`No new download of "${name}" (have: ${ctx.downloads.map((d) => d.name).join(', ') || 'nothing'})`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Pages shown in the header (free + purchased). */
/**
 * Waits until `fn`, run in the page, gives something true; `fn` may give a
 * promise. (Playwright's waitForFunction takes the promise itself for true
 * and does not wait at all.)
 */
export async function waitUntil(page, fn, arg = undefined, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await page.evaluate(fn, arg);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Still not true after ${timeout} ms: ${fn}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * Empties the browser's own cache. The installed app must start from what its
 * service worker keeps: GitHub Pages lets a browser use its copies for ten
 * minutes only, and a test that runs in seconds would never notice. (In a
 * context with a route Playwright has that cache off anyway.)
 */
export async function forgetCache(ctx) {
  const cdp = await ctx.context.newCDPSession(ctx.page);
  await cdp.send('Network.clearBrowserCache');
  await cdp.detach();
}

export const quota = (page) => page.$eval('.quota-pill', (e) => Number(e.dataset.available));

/** Sends a SePay webhook (bank transfer notification) to the server. */
export function sepayWebhook(server, payload, key) {
  return fetch(`${server.url}/api/pay/sepay/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${key}` },
    body: JSON.stringify(payload),
  });
}

/** Presses a shortcut with the focus in the document view. */
export async function pressInDoc(page, keys) {
  await page.click(`${ACTIVE} .viewer`, { position: { x: 4, y: 4 } });
  await page.keyboard.press(keys);
}

/** Rotates the first page (makes the document "changed"). */
export const touchDoc = (page) =>
  page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.session.rotatePages([d.session.state.pages[0].uid], 90);
  });
