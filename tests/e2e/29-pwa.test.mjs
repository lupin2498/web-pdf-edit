// The editor as an installed app (PWA): Chromium finds it installable, its
// service worker starts it when the server cannot be reached, and the page
// offers to install it where the browser can do that.
//
// The other test files run without the service worker (see launchApp); the
// contexts here ask for it. "The server cannot be reached" is the server
// really gone (server.pause()): the page and the worker both lose it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchApp, startServer, closeBrowser, ensureFixtures, devices, FIXTURES, ROOT, ACTIVE, waitDownload, waitToast, quota, account, waitUntil, forgetCache, appErrors } from './launch.mjs';

const WITH_WORKER = { serviceWorkers: 'allow' };
const BUILD = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'build.json'), 'utf8'));

before(async () => {
  await ensureFixtures();
});
after(async () => {
  await closeBrowser();
});

/** Waits until the service worker of the editor is active and controls the page. */
const workerReady = (page) =>
  page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    return { scope: new URL(reg.scope).pathname, script: new URL(reg.active.scriptURL).pathname };
  });

/** Everything the worker keeps: cache name -> paths. */
const kept = (page) =>
  page.evaluate(async () => {
    const out = {};
    for (const name of await caches.keys()) out[name] = (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search).sort();
    return out;
  });

/** Loads the editor again (the tests leave documents with changes behind). */
async function reload(page) {
  await page.evaluate(() => {
    if (window.__app) window.__app.skipLeaveGuard = true;
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__app && !!window.__app.homeTab, null, { timeout: 30000 });
}

/** The event with which Chrome lets a page open its install dialog. */
const offerInstall = (page, outcome = 'accepted') =>
  page.evaluate((result) => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    const offer = { prompts: 0, prevented: false, choose: null };
    e.prompt = async () => {
      offer.prompts++;
    };
    // The user answers the dialog of the browser when the test says so.
    e.userChoice = new Promise((resolve) => (offer.choose = () => resolve({ outcome: result })));
    window.__offer = offer;
    window.dispatchEvent(e);
    offer.prevented = e.defaultPrevented;
  }, outcome);

/**
 * Stands in for the browser's answer to "is this the window of the installed
 * app?" (the media query display-mode: standalone), which a test cannot set:
 * window.__setStandalone(true) turns it on, also for the reloads that follow.
 */
function standaloneSwitch() {
  const real = window.matchMedia.bind(window);
  const listeners = new Set();
  let on = sessionStorage.getItem('test-standalone') === '1';
  window.matchMedia = (query) => {
    if (!/display-mode:\s*standalone/.test(query)) return real(query);
    return {
      media: query,
      get matches() {
        return on;
      },
      addEventListener: (type, fn) => listeners.add(fn),
      removeEventListener: (type, fn) => listeners.delete(fn),
    };
  };
  window.__setStandalone = (value) => {
    on = value;
    sessionStorage.setItem('test-standalone', value ? '1' : '0');
    for (const fn of listeners) fn({ matches: value });
  };
}

const noteShown = (page) => page.$eval('.install-note', (el) => !el.classList.contains('hidden') && el.getClientRects().length > 0);

async function fileMenuItems(page) {
  await page.click('.ribbon-file');
  await page.waitForSelector('.menu .menu-item');
  const items = await page.$$eval('.menu .menu-item .mi-label', (els) => els.map((e) => e.textContent));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.menu', { state: 'detached' });
  return items;
}

test('Chromium finds the app installable, and its worker controls the editor only', async () => {
  const ctx = await launchApp({ context: WITH_WORKER });
  const { page } = ctx;
  try {
    assert.deepEqual(await workerReady(page), { scope: '/app/', script: '/app/sw.js' });

    // The manifest as Chromium reads it, and what keeps it from offering to install.
    const cdp = await ctx.context.newCDPSession(page);
    const manifest = await cdp.send('Page.getAppManifest');
    assert.equal(new URL(manifest.url).pathname, '/manifest.webmanifest');
    assert.deepEqual(manifest.errors, []);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    // A test context is a private window, where nothing can be installed; nothing else may be wrong.
    assert.deepEqual(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito'), []);

    // Every icon loads at the size the manifest gives.
    const icons = JSON.parse(manifest.data).icons;
    assert.ok(icons.length >= 4);
    const sizes = await page.evaluate(
      (list) =>
        Promise.all(
          list.map(
            (icon) =>
              new Promise((resolve) => {
                const img = new Image();
                img.onload = () => resolve(`${img.naturalWidth}x${img.naturalHeight}`);
                img.onerror = () => resolve('failed');
                img.src = icon.src;
              }),
          ),
        ),
      icons,
    );
    icons.forEach((icon, i) => icon.type === 'image/png' && assert.equal(sizes[i], icon.sizes, icon.src));
    assert.equal(sizes.includes('failed'), false);

    // What the worker kept at install: the page and the files it starts with, all of this build.
    const caches = await kept(page);
    const shell = `pdfedit-shell-${BUILD.sw.build}`;
    assert.deepEqual(Object.keys(caches), [shell]);
    assert.deepEqual(caches[shell], ['/app/', ...BUILD.sw.precache].sort());
    const bundle = await page.$eval('script[type=module]', (s) => new URL(s.src).pathname);
    assert.ok(caches[shell].includes(bundle), 'the bundle the page loads is among them');

    // The pages of the site, the payment pages and the admin page are not its business.
    for (const other of ['/', '/bang-gia/', '/pay/done/?status=cancelled', '/admin/']) {
      const p = await ctx.context.newPage();
      await p.goto(ctx.url + other, { waitUntil: 'load' });
      assert.equal(await p.evaluate(() => navigator.serviceWorker.controller === null), true, `${other} is not controlled`);
      assert.equal(await p.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r === undefined)), true, `${other} has no worker`);
      await p.close();
    }
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('the editor starts and opens a file with the server gone; a download waits for the server and is charged once', async () => {
  const server = await startServer({ FREE_PAGES: '100' });
  const ctx = await launchApp({ server, context: WITH_WORKER });
  const { page } = ctx;
  try {
    await workerReady(page);
    assert.equal(await quota(page), 100);

    await server.pause();
    await forgetCache(ctx);
    await reload(page);
    assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);
    assert.equal(await quota(page), 100, 'the balance of the last visit is shown');
    // The API is never answered from a copy.
    assert.equal(await page.evaluate(() => fetch('/api/me', { cache: 'no-store' }).then(() => 'answered', () => 'failed')), 'failed');

    // A file from the device: read, drawn (pdf.js worker from the kept files) and edited.
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.home-card[data-action="open"]')]);
    await chooser.setFiles(path.join(FIXTURES, 'ten-pages.pdf'));
    await page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 30000 });
    assert.equal(await page.evaluate(() => window.__app.activeDoc.session.state.pages.length), 10);
    // (pdf.js would do without its worker, on the page itself: slowly, and scanned pictures would be missing)
    assert.match(page.workers().map((w) => new URL(w.url()).pathname).join(' '), /^\/app\/worker\/pdf-[0-9a-f]{8}\.mjs$/);
    await page.evaluate(() => {
      const d = window.__app.activeDoc;
      d.session.rotatePages([d.session.state.pages[0].uid], 90);
    });

    // Downloading costs pages, and only the server can charge them.
    await page.click('.download-btn');
    await page.waitForFunction(() => [...document.querySelectorAll('.modal')].some((m) => /Không kết nối được máy chủ/.test(m.textContent)), null, { timeout: 15000 });
    assert.equal(ctx.downloads.length, 0, 'no file is handed over');
    assert.equal(await page.evaluate(() => window.api.test.downloads().length), 0);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    assert.equal(await page.evaluate(() => window.__app.activeDoc.session.dirty), true, 'the document keeps its changes');

    // The server is back: the same click downloads the file and charges ten pages, once.
    await server.resume();
    await page.click('.download-btn');
    const file = await waitDownload(ctx, 'ten-pages.pdf');
    assert.ok(fs.statSync(file).size > 1000);
    await page.waitForFunction(() => Number(document.querySelector('.quota-pill').dataset.available) === 90, null, { timeout: 10000 });
    assert.equal((await account(page)).available, 90);
    assert.equal(ctx.downloads.length, 1);

    // Still nothing but the page, its workers and files under /assets/ in the caches.
    for (const paths of Object.values(await kept(page))) for (const p of paths) assert.match(p, /^\/(app\/$|app\/worker\/|assets\/)/);
    // Failed requests to the server while it was gone are the only errors.
    assert.deepEqual(appErrors(ctx.logs).filter((l) => !/ERR_CONNECTION_REFUSED|Failed to fetch|net::ERR/.test(l)), []);
  } finally {
    await ctx.close();
    await server.close();
  }
});

test('a file the editor loads later is kept at its first use and is there without the server', async () => {
  const server = await startServer();
  const ctx = await launchApp({ server, context: WITH_WORKER });
  const { page } = ctx;
  try {
    await workerReady(page);
    const font = `/assets/fonts/${fs.readdirSync(path.join(ROOT, 'dist', 'assets', 'fonts')).find((f) => f.endsWith('.ttf'))}`;
    const size = fs.statSync(path.join(ROOT, 'dist', font)).size;
    const load = (p) => page.evaluate((u) => fetch(u).then((r) => r.arrayBuffer().then((b) => `${r.status} ${b.byteLength}`), () => 'failed'), p);
    assert.equal((await kept(page))[`pdfedit-assets-${BUILD.sw.build}`], undefined);
    assert.equal(await load(font), `200 ${size}`);
    await waitUntil(page, (name) => caches.open(name).then((c) => c.keys()).then((k) => k.length === 1), `pdfedit-assets-${BUILD.sw.build}`);
    assert.deepEqual((await kept(page))[`pdfedit-assets-${BUILD.sw.build}`], [font]);

    await server.pause();
    assert.equal(await load(font), `200 ${size}`, 'from the copy kept at the first use');
    assert.equal(await load(BUILD.sw.precache[0]), `200 ${fs.statSync(path.join(ROOT, 'dist', BUILD.sw.precache[0])).size}`, 'from the files kept at install');
    // What was never used is not there, and says so.
    assert.equal(await load('/assets/fonts/LICENSE-OFL.txt'), 'failed');
    assert.equal(await load('/manifest.webmanifest'), 'failed', 'outside /assets/ nothing is answered by the worker');
  } finally {
    await ctx.close();
    await server.close();
  }
});

test('the page offers to install where the browser can, installs at a click and says when it is done', async () => {
  const ctx = await launchApp();
  const { page } = ctx;
  try {
    // A computer whose browser has offered nothing yet: no offer on the home
    // screen, the File menu leads to the steps.
    assert.equal(await noteShown(page), false);
    assert.ok((await fileMenuItems(page)).includes('Cài đặt ứng dụng...'));
    await page.click('.ribbon-file');
    await page.click('.menu .menu-item:has-text("Cài đặt ứng dụng...")');
    await page.waitForSelector('.install-modal');
    assert.deepEqual(await page.$$eval('.install-steps', (els) => els.map((e) => `${e.dataset.device}${e.classList.contains('current') ? '*' : ''}`)), ['desktop*', 'android', 'ios']);
    assert.equal(await page.$eval('.install-steps.current ol', (ol) => ol.children.length), 3);
    assert.equal(await page.$eval('[data-action="install-now"]', (b) => b.getClientRects().length), 0, 'no button that could do nothing');
    assert.match(await page.$eval('.install-modal', (m) => m.textContent), /Tải tệp xuống cần có mạng/, 'what works without a connection is said');

    // Chrome offers to install while the steps are shown: the button appears.
    await offerInstall(page, 'dismissed');
    assert.equal(await page.evaluate(() => window.__offer.prevented), true);
    await page.waitForFunction(() => document.querySelector('[data-action="install-now"]').getClientRects().length > 0);
    await page.click('[data-action="install-now"]');
    await page.waitForFunction(() => window.__offer.prompts === 1);
    await page.evaluate(() => window.__offer.choose());
    // Refused in the dialog of the browser: the steps stay, the used-up offer is gone.
    await page.waitForFunction(() => document.querySelector('[data-action="install-now"]').getClientRects().length === 0);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.install-modal', { state: 'detached' });
    assert.equal(await noteShown(page), false);

    // A new offer: the home screen shows it; one click opens the dialog of the browser.
    await offerInstall(page, 'accepted');
    await page.waitForFunction(() => !document.querySelector('.install-note').classList.contains('hidden'));
    assert.match(await page.$eval('.install-note', (el) => el.textContent), /Cài PDF Edit như một ứng dụng/);
    // (a double click, as many people click: still one dialog of the browser and nothing behind it)
    await page.dblclick('.install-note [data-action="install"]');
    await page.waitForFunction(() => window.__offer.prompts === 1);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.__offer.prompts), 1);
    assert.equal(await page.$('.install-modal'), null, 'no steps when the browser does it');
    // While the dialog of the browser is open the menu entry opens nothing either.
    await page.click('.ribbon-file');
    await page.click('.menu .menu-item:has-text("Cài đặt ứng dụng...")');
    await page.waitForTimeout(200);
    assert.equal(await page.$('.install-modal'), null);
    await page.evaluate(() => {
      window.__offer.choose();
      window.dispatchEvent(new Event('appinstalled'));
    });
    await waitToast(page, /Đã cài đặt PDF Edit/);
    assert.equal(await noteShown(page), false);
    assert.equal((await fileMenuItems(page)).some((l) => /Cài đặt ứng dụng/.test(l)), false, 'nothing left to install');
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('the offer can be put away for good; the link /app/?install=1 opens the steps in the language of the page', async () => {
  const server = await startServer();
  const ctx = await launchApp({ server });
  const { page } = ctx;
  try {
    await offerInstall(page);
    await page.waitForFunction(() => !document.querySelector('.install-note').classList.contains('hidden'));
    await page.click('.install-note [data-action="install-hide"]');
    assert.equal(await noteShown(page), false);
    await reload(page);
    await offerInstall(page);
    await page.waitForTimeout(200);
    assert.equal(await noteShown(page), false, 'still put away after a reload');
    assert.ok((await fileMenuItems(page)).includes('Cài đặt ứng dụng...'), 'the menu still has it');

    // The link of the site footer.
    const site = await ctx.context.newPage();
    await site.goto(`${server.url}/en/`, { waitUntil: 'load' });
    const href = await site.$eval('footer a:has-text("Install the app")', (a) => a.getAttribute('href'));
    assert.equal(href, '/app/?install=1&lang=en');
    await site.goto(server.url + href, { waitUntil: 'load' });
    await site.waitForSelector('.install-modal');
    assert.match(await site.$eval('.install-modal .modal-header', (e) => e.textContent), /Install the app/);
    assert.equal(await site.evaluate(() => location.search), '', 'a reload does not open it again');
    assert.equal(await site.$eval('.install-steps.current b', (e) => e.textContent), 'Computer');
    await site.close();
    assert.equal(await page.goto(`${server.url}/`, { waitUntil: 'load' }).then(() => page.$eval('footer a:has-text("Cài đặt ứng dụng")', (a) => a.getAttribute('href'))), '/app/?install=1&lang=vi');
  } finally {
    await ctx.close();
    await server.close();
  }
});

test('an iPhone is shown its own steps; the installed app and the browser inside another app are offered nothing', async () => {
  const server = await startServer();
  try {
    // Safari on an iPhone never hands the page an install dialog: the offer leads to the steps.
    const phone = await launchApp({ server, context: { ...devices['iPhone 13'] }, pagePath: '/' });
    try {
      const { page } = phone;
      await page.addInitScript(standaloneSwitch);
      await page.goto(`${server.url}/app/`, { waitUntil: 'load' });
      await page.waitForFunction(() => !!window.__app && !!window.__app.homeTab, null, { timeout: 30000 });
      assert.equal(await noteShown(page), true);
      await page.tap('.install-note [data-action="install"]');
      await page.waitForSelector('.install-modal');
      assert.deepEqual(await page.$$eval('.install-steps', (els) => els.map((e) => `${e.dataset.device}${e.classList.contains('current') ? '*' : ''}`)), ['ios*', 'android', 'desktop']);
      assert.match(await page.$eval('.install-steps.current', (e) => e.textContent), /Thêm vào Màn hình chính/);
      // The dialog fits the screen and can be closed by touch.
      const box = await page.$eval('.install-modal', (m) => m.getBoundingClientRect().toJSON());
      const view = page.viewportSize();
      assert.ok(box.left >= 0 && box.right <= view.width + 0.5 && box.bottom <= view.height + 0.5, JSON.stringify(box));
      await page.tap('.install-modal .modal-footer .btn');
      await page.waitForSelector('.install-modal', { state: 'detached' });

      // The page moves into the window of the installed app (Chromium:
      // "Open in app"): the offer goes away at once, and stays away.
      await page.evaluate(() => window.__setStandalone(true));
      await page.waitForFunction(() => document.querySelector('.install-note').classList.contains('hidden'));
      assert.equal((await fileMenuItems(page)).some((l) => /Cài đặt ứng dụng/.test(l)), false);
      await reload(page);
      assert.equal(await page.evaluate(() => window.matchMedia('(display-mode: standalone)').matches), true);
      assert.equal(await noteShown(page), false);
      assert.equal((await fileMenuItems(page)).some((l) => /Cài đặt ứng dụng/.test(l)), false);
    } finally {
      await phone.close();
    }

    // The site opened from the home screen of an iPhone (Safari says so with navigator.standalone).
    const home = await launchApp({ server, context: { ...devices['iPhone 13'] }, pagePath: '/' });
    try {
      await home.page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true }));
      await home.page.goto(`${server.url}/app/`, { waitUntil: 'load' });
      await home.page.waitForFunction(() => !!window.__app && !!window.__app.homeTab, null, { timeout: 30000 });
      assert.equal(await home.page.evaluate(() => navigator.standalone), true);
      assert.equal(await noteShown(home.page), false);
      assert.equal((await fileMenuItems(home.page)).some((l) => /Cài đặt ứng dụng/.test(l)), false);
    } finally {
      await home.close();
    }

    // The browser built into Zalo: nothing can be installed there.
    const zalo = await launchApp({
      server,
      pagePath: '/app/?install=1',
      context: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 Zalo android/12100753' },
    });
    try {
      const { page } = zalo;
      // Someone followed the install link there: told to open a real browser.
      await page.waitForSelector('.install-modal');
      assert.match(await page.$eval('.install-modal .error-text', (e) => (e.getClientRects().length ? e.textContent : '')), /Chrome hoặc Safari/);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.install-modal', { state: 'detached' });
      await offerInstall(page);
      await page.waitForTimeout(200);
      assert.equal(await noteShown(page), false);
      assert.equal((await fileMenuItems(page)).some((l) => /Cài đặt ứng dụng/.test(l)), false);
    } finally {
      await zalo.close();
    }
  } finally {
    await server.close();
  }
});

test('OFFLINE_APP=0 takes the worker and its copies out of a browser that has them', async () => {
  const first = await startServer();
  const ctx = await launchApp({ server: first, context: WITH_WORKER });
  const { page } = ctx;
  let second = null;
  try {
    await workerReady(page);
    assert.equal(Object.keys(await kept(page)).length, 1);
    const { port } = first;
    await first.close();
    // The operator switched it off and restarted the server.
    second = await startServer({ OFFLINE_APP: '0' }, { port });
    await reload(page);
    await waitUntil(page, () => navigator.serviceWorker.getRegistrations().then((list) => list.length === 0));
    // What was kept is deleted. (The old worker looks after this page until it is closed and may open its store again.)
    await waitUntil(page, async () => {
      for (const name of (await caches.keys()).filter((n) => n.startsWith('pdfedit-shell-'))) {
        if ((await (await caches.open(name)).keys()).length) return false;
      }
      return true;
    });
    // The editor goes on from the network alone, and nothing is left behind.
    await reload(page);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller === null), true);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((list) => list.length)), 0);
    await waitUntil(page, () => caches.keys().then((names) => names.length === 0));
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
    if (second) await second.close();
  }
});
