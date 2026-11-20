// Public pages: landing, tool pages, pricing, hand-over of files to the
// editor, theme and language, phones, ads, admin and payment pages.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, ROOT, devices, queueDialog, account, appErrors } from './launch.mjs';
import { fillBusyShop, busyOrderCode } from '../server/helpers.mjs';

const PACKS = JSON.stringify([
  { id: 's10', pages: 10, vnd: 5000, usd: 0.99 },
  { id: 's50', pages: 50, vnd: 20000, usd: 2.99, popular: true },
]);
const ADMIN = 'admin-token-123456';
const ENV = { FREE_PAGES: '7', PACKS, ADMIN_TOKEN: ADMIN, CONTACT_EMAIL: 'hotro@example.com', BANK_CODE: 'MB', BANK_ACCOUNT: '1903456789012', SEPAY_API_KEY: 'k-1234567890123456' };
const PDF = path.join(FIXTURES, 'standard.pdf');
const PDF2 = path.join(FIXTURES, 'ten-pages.pdf');
const PNG = path.join(ROOT, 'tests', 'fixtures', 'sample.png');

let server;
const contexts = [];
async function open(pagePath, options = {}) {
  const ctx = await launchApp({ server: options.server || server, pagePath, context: options.context || {} });
  contexts.push(ctx);
  return ctx;
}
const errorsOf = (ctx) => appErrors(ctx.logs);

before(async () => {
  await ensureFixtures();
  server = await startServer(ENV);
});
after(async () => {
  for (const c of contexts) await c.close();
  await server?.close();
  await closeBrowser();
});

async function waitEditor(page) {
  await page.waitForURL(/\/app\//, { timeout: 20000 });
  await page.waitForFunction(() => window.__app && window.__app.homeTab, null, { timeout: 30000 });
}

test('the home page lists every tool', async () => {
  const ctx = await open('/');
  const { page } = ctx;
  assert.equal(await page.$$eval('.tools-grid .tool-card', (els) => els.length), 11);
  assert.match(await page.textContent('h1'), /Chỉnh sửa PDF/);
  assert.match(await page.textContent('.trust'), /7 trang miễn phí/);
  assert.equal(await page.title(), 'PDF Edit – Chỉnh sửa PDF trực tuyến miễn phí, nhanh và riêng tư');
  assert.deepEqual(errorsOf(ctx), []);
});

test('the pricing page shows the configured packs', async () => {
  const { page } = await open('/bang-gia/');
  const cards = await page.$$eval('.pricing-grid .price-card', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ')));
  assert.equal(cards.length, 3);
  assert.match(cards[0], /Miễn phí.*7 trang/);
  assert.match(cards[1], /10 trang.*5\.000\s₫.*500\s₫ \/ trang/);
  assert.match(cards[2], /Phổ biến nhất.*50 trang.*20\.000\s₫/);
  assert.deepEqual(await page.$$eval('[data-buy]', (els) => els.map((e) => e.dataset.buy)), ['s10', 's50']);
  const en = await fetch(`${server.url}/en/pricing/`).then((r) => r.text());
  assert.match(en, /10 pages/);
  assert.match(en, /Most popular/);
});

test('no page has a placeholder left', async () => {
  const build = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'build.json'), 'utf8'));
  assert.ok(build.pages.length >= 30, `${build.pages.length} pages`);
  for (const p of build.pages) {
    const res = await fetch(server.url + p.path);
    const text = await res.text();
    assert.equal(res.status, 200, p.path);
    assert.ok(!text.includes('%%'), `placeholder left in ${p.path}: ${text.slice(text.indexOf('%%') - 40, text.indexOf('%%') + 40)}`);
  }
});

test('files chosen on the merge page open in the combine dialog', async () => {
  const ctx = await open('/gop-pdf/');
  const { page } = ctx;
  await page.setInputFiles('.dz-input', [PDF, PDF2]);
  await waitEditor(page);
  await page.waitForFunction(() => document.querySelectorAll('.modal .file-row').length === 2, null, { timeout: 20000 });
  const names = await page.$$eval('.modal .file-row .fr-name', (els) => els.map((e) => e.textContent));
  assert.match(names[0], /standard\.pdf/);
  assert.match(names[1], /ten-pages\.pdf/);
  assert.equal(new URL(page.url()).search, '');
  assert.deepEqual(errorsOf(ctx), []);
});

test('the edit page opens the document in edit mode', async () => {
  const { page } = await open('/chinh-sua-pdf/');
  await page.setInputFiles('.dz-input', PDF);
  await waitEditor(page);
  await page.waitForFunction(() => window.__app.activeDoc && window.__app.activeDoc.session.name === 'standard.pdf', null, { timeout: 20000 });
  await page.waitForFunction(() => window.__app.activeDoc.tools.tool === 'edit');
  assert.equal(await page.getAttribute('.ribbon-tab.active', 'data-rtab'), 'edit');
});

test('the split page opens the split dialog', async () => {
  const { page } = await open('/tach-pdf/');
  await page.setInputFiles('.dz-input', PDF2);
  await waitEditor(page);
  await page.waitForSelector('.modal .modal-header', { timeout: 20000 });
  assert.match(await page.textContent('.modal .modal-header'), /Tách/);
  await page.keyboard.press('Escape');
});

test('a file the tool cannot use is refused on the page', async () => {
  const { page } = await open('/nen-pdf/');
  await page.setInputFiles('.dz-input', PNG);
  await page.waitForSelector('.dz-error');
  assert.match(await page.textContent('.dz-error'), /không được hỗ trợ/);
  assert.match(page.url(), /\/nen-pdf\/$/);
});

test('without browser storage the editor asks for the file and then runs the task', async () => {
  const ctx = await launchApp({ server, pagePath: '/', context: {} });
  contexts.push(ctx);
  const { page, context } = ctx;
  await context.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get: () => undefined, configurable: true });
  });
  await page.goto(`${server.url}/tach-pdf/`);
  await page.setInputFiles('.dz-input', PDF2);
  await waitEditor(page);
  await page.waitForFunction(() => [...document.querySelectorAll('.toast.error')].some((t) => /chọn lại tệp/i.test(t.textContent)), null, { timeout: 10000 });
  await queueDialog(page, [PDF2]);
  await page.click('.home-card[data-action="open"]');
  await page.waitForSelector('.modal .modal-header', { timeout: 20000 });
  assert.match(await page.textContent('.modal .modal-header'), /Tách/);
  await page.keyboard.press('Escape');
  assert.deepEqual(errorsOf(ctx), []);
});

test('the theme chosen on the site is used by the editor', async () => {
  const { page } = await open('/');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
  await page.click('[data-theme-toggle]');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  await page.click('.header-cta');
  await waitEditor(page);
  assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
  // And back from the editor's own switch.
  await page.click('.tb-btn[aria-label]:not(.tb-lang)');
  assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
  await page.goto(`${server.url}/`);
  assert.equal(await page.getAttribute('html', 'data-theme'), 'light');
});

test('English pages open the editor in English', async () => {
  const { page } = await open('/en/');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  await page.click('.header-cta');
  await waitEditor(page);
  assert.equal(await page.textContent('.ribbon-tab[data-rtab="comment"]'), 'Comment');
  assert.match(await page.textContent('.quota-pill'), /7 free pages/);
  assert.equal(new URL(page.url()).search, '');
  // Coming from a Vietnamese page, the editor is Vietnamese again.
  await page.goto(`${server.url}/`);
  await page.click('.header-cta');
  await waitEditor(page);
  assert.equal(await page.textContent('.ribbon-tab[data-rtab="comment"]'), 'Bình luận');
});

test('buying from the pricing page opens the paywall with that pack', async () => {
  const { page } = await open('/bang-gia/');
  await page.click('a[data-buy="s10"]');
  await waitEditor(page);
  await page.waitForSelector('.modal.paywall .pw-pack.active', { timeout: 15000 });
  assert.equal(await page.getAttribute('.modal.paywall .pw-pack.active', 'data-pack'), 's10');
  assert.match(await page.textContent('.modal.paywall [data-id="pay"]'), /5\.000/);
});

test('phones: pages fit the screen and the menu opens', async () => {
  const ctx = await open('/', { context: { ...devices['iPhone 13'] } });
  const { page } = ctx;
  for (const p of ['/', '/gop-pdf/', '/bang-gia/', '/en/pdf-to-word/', '/app/']) {
    await page.goto(server.url + p, { waitUntil: 'load' });
    await page.waitForTimeout(400);
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(sw <= cw, `${p}: page is ${sw}px wide on a ${cw}px screen`);
    // Nothing to tap is smaller than 24 px either way (links inside a sentence are as high as their line).
    const small = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]):not([type=file]), select, textarea, summary')) {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (!r.width || !r.height || cs.visibility === 'hidden' || el.disabled) continue;
        if (el.tagName === 'A' && cs.display === 'inline' && el.closest('p, li, small, td, dd')) continue;
        if (r.width < 24 || r.height < 24) out.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.width)}x${Math.round(r.height)} ${el.textContent.trim().slice(0, 30)}`);
      }
      return out;
    });
    assert.deepEqual(small, [], p);
  }
  await page.goto(`${server.url}/`);
  assert.equal(await page.isVisible('.main-nav'), false);
  await page.click('.menu-btn');
  await page.waitForSelector('.site-header.nav-open .mobile-nav a[href="/gop-pdf/"]', { state: 'visible' });
  await page.click('.mobile-nav a[href="/gop-pdf/"]');
  await page.waitForURL(/\/gop-pdf\/$/);
  assert.deepEqual(errorsOf(ctx), []);
});

test('every page has a title, a description, one h1, valid structured data and working links', async () => {
  const build = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'build.json'), 'utf8'));
  const pages = new Map();
  for (const { path: p } of build.pages) {
    const html = await fetch(server.url + p).then((r) => r.text());
    const tags = (tag) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))].map((m) => m[0]);
    const attr = (tag, name) => (new RegExp(`\\b${name}="([^"]*)"`).exec(tag) || [])[1];
    const meta = (name) => attr(tags('meta').find((m) => attr(m, 'name') === name) || '', 'content');
    const links = tags('link');
    pages.set(p, {
      html,
      noindex: /noindex/.test(meta('robots') || ''),
      // Relative without SITE_URL (as here), absolute with it.
      canonical: links.filter((l) => attr(l, 'rel') === 'canonical').map((l) => attr(l, 'href').replace(server.url, '')),
      alternates: links.filter((l) => attr(l, 'rel') === 'alternate' && attr(l, 'hreflang')).map((l) => attr(l, 'href').replace(server.url, '')),
    });
    assert.match(html, /<title>[^<]+<\/title>/, `${p}: title`);
    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => JSON.parse(m[1]), `${p}: JSON-LD`);
    if (pages.get(p).noindex) continue;
    // Pages that search engines show: a description (results cut it after
    // about 160 characters; the shortest today has 47) and one main heading
    // (the editor builds its screen in script).
    const desc = meta('description');
    assert.ok(desc && desc.length >= 40 && desc.length <= 170, `${p}: description of ${desc ? desc.length : 0} characters`);
    if (p !== '/app/') assert.equal((html.match(/<h1\b/g) || []).length, 1, `${p}: h1`);
  }
  const status = new Map();
  for (const [p, info] of pages) {
    if (!info.noindex) assert.deepEqual(info.canonical, [p], `${p}: canonical`);
    // Language versions point at existing pages that point back.
    for (const alt of info.alternates) {
      assert.ok(pages.has(alt), `${p}: alternate ${alt}`);
      assert.ok(pages.get(alt).alternates.includes(p), `${alt} does not point back to ${p}`);
    }
    for (const m of info.html.matchAll(/(?:href|src)="(\/[^"#?]*|https?:\/\/127\.0\.0\.1:\d+\/[^"#?]*)[^"]*"/g)) {
      const u = m[1].replace(server.url, '');
      if (u.startsWith('//')) continue;
      if (!status.has(u)) status.set(u, (await fetch(server.url + u, { redirect: 'manual' })).status);
      assert.ok(status.get(u) < 400, `${p}: link ${u} answers ${status.get(u)}`);
    }
  }
  // The pages link to each other and to their assets (42 addresses today).
  assert.ok(status.size > 30, `${status.size} addresses checked`);
});

test('unknown addresses answer 404 with the 404 page', async () => {
  const { page } = await open('/');
  const res = await page.goto(`${server.url}/khong-co-trang-nay/`);
  assert.equal(res.status(), 404);
  assert.match(await page.textContent('h1'), /Không tìm thấy trang/);
});

test('sitemap and robots', async () => {
  const sitemap = await fetch(`${server.url}/sitemap.xml`).then((r) => r.text());
  for (const p of ['/', '/en/', '/gop-pdf/', '/en/merge-pdf/', '/bang-gia/']) assert.ok(sitemap.includes(`${server.url}${p}<`), p);
  // Every address in it is on this site; only their paths are looked at
  // (the port of the test server may well contain "404").
  const urls = [...sitemap.matchAll(/(?:<loc>|href=")([^<"]+)/g)].map((m) => m[1]);
  assert.ok(urls.length > 20, `${urls.length} addresses`);
  for (const u of urls) assert.ok(u.startsWith(`${server.url}/`), u);
  const paths = urls.map((u) => u.slice(server.url.length));
  for (const p of ['/app/', '/admin/', '/pay/', '404']) assert.deepEqual(paths.filter((x) => x.includes(p)), [], p);
  assert.match(sitemap, /hreflang="en"/);
  const robots = await fetch(`${server.url}/robots.txt`).then((r) => r.text());
  assert.match(robots, /Sitemap: .*\/sitemap\.xml/);
  assert.match(robots, /Disallow: \/api\//);
});

test('the page-pack promotion shows once, and no ads at all for buyers', async () => {
  const ctx = await open('/');
  const { page } = ctx;
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(500);
  const state = () => page.$$eval('[data-ad]', (els) => els.map((e) => ({ ad: e.dataset.ad, hidden: e.hidden || getComputedStyle(e).display === 'none', house: !!e.querySelector('.house-banner') })));
  assert.deepEqual(await state(), [
    { ad: 'landing_top', hidden: true, house: false },
    { ad: 'landing_mid', hidden: false, house: true },
    { ad: 'landing_bottom', hidden: true, house: false },
  ]);
  await page.evaluate(() => localStorage.setItem('pdfedit.account', JSON.stringify({ credits: 5, free: { limit: 7, remaining: 0 } })));
  await page.reload();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  assert.ok((await state()).every((s) => s.hidden));
});

// Scrolls down like a reader does, a part of a screen at a time, so that
// every lazily loaded slot comes into view. (A single jump relies on the
// smooth-scroll animation of the page passing the middle slots in time.)
async function scrollThrough(page) {
  const { total, step } = await page.evaluate(() => ({ total: document.documentElement.scrollHeight, step: Math.round(window.innerHeight * 0.6) }));
  for (let y = 0; y <= total; y += step) {
    // Two frames: the page is laid out (and intersections computed) at this position.
    await page.evaluate((top) => new Promise((done) => {
      window.scrollTo({ top, behavior: 'instant' });
      requestAnimationFrame(() => requestAnimationFrame(done));
    }), y);
    await page.waitForTimeout(50);
  }
}

test('AdSense units are requested when their slot comes into view', async () => {
  const adServer = await startServer({ ...ENV, ADSENSE_CLIENT: 'ca-pub-1234567890123456', ADSENSE_SLOT_LANDING_TOP: '1111111111', ADSENSE_SLOT_LANDING_MID: '2222222222', ADSENSE_SLOT_LANDING_BOTTOM: '3333333333' });
  try {
    // Start on a page without ads so that the ad network is blocked before
    // the first request to it.
    const ctx = await launchApp({ server: adServer, pagePath: '/pay/done/?status=cancelled', context: {} });
    contexts.push(ctx);
    const { page, context } = ctx;
    await context.route(/googlesyndication\.com/, (route) => route.abort());
    await page.goto(`${adServer.url}/`, { waitUntil: 'load' });
    // The loader script and ads.txt are set up.
    assert.ok(await page.$('script[src*="adsbygoogle.js?client=ca-pub-1234567890123456"]'));
    const adsTxt = await fetch(`${adServer.url}/ads.txt`).then((r) => r.text());
    assert.match(adsTxt, /google\.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0/);
    const units = () => page.$$eval('[data-ad] ins.adsbygoogle', (els) => els.map((e) => e.dataset.adSlot));
    await page.waitForTimeout(400);
    const first = await units();
    assert.ok(!first.includes('3333333333'), `bottom unit loaded too early: ${first}`);
    await scrollThrough(page);
    await page.waitForFunction(() => document.querySelectorAll('[data-ad] ins.adsbygoogle').length === 3, null, { timeout: 5000 });
    assert.deepEqual((await units()).sort(), ['1111111111', '2222222222', '3333333333']);
    assert.equal(await page.$eval('ins.adsbygoogle', (e) => e.dataset.adClient), 'ca-pub-1234567890123456');
    assert.deepEqual(appErrors(ctx.logs).filter((l) => !/googlesyndication|net::ERR_FAILED/.test(l)), []);
  } finally {
    await adServer.close();
  }
});

test('ad code of another network runs in its slot', async () => {
  const html = '<div class="net-ad">Network ad</div><script>window.__netAd = (window.__netAd || 0) + 1;</script>';
  const adServer = await startServer({ ...ENV, ADS_HTML_LANDING_BOTTOM: html, ADS_HTML_APP_HOME: html });
  try {
    const ctx = await launchApp({ server: adServer, pagePath: '/', context: {} });
    contexts.push(ctx);
    const { page } = ctx;
    assert.equal(await page.$('[data-ad="landing_bottom"] .net-ad'), null);
    await scrollThrough(page);
    await page.waitForSelector('[data-ad="landing_bottom"] .net-ad');
    assert.equal(await page.evaluate(() => window.__netAd), 1);
    await page.goto(`${adServer.url}/app/`);
    await page.waitForSelector('.home [data-ad="app_home"] .net-ad');
    assert.equal(await page.evaluate(() => window.__netAd), 1);
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await adServer.close();
  }
});

test('the admin page confirms a bank transfer by hand', async () => {
  const billing = server.app.billing;
  const acc = billing.ensureAccount('admin-test-account-0001');
  const order = billing.createOrder(acc.id, { packId: 's50', provider: 'bank' });
  const ctx = await open('/admin/');
  const { page } = ctx;
  page.on('dialog', (d) => d.accept());
  await page.fill('.admin-login input', 'wrong-token-000000');
  await page.click('.admin-login button[type=submit]');
  await page.waitForSelector('.admin-login .error-text');
  await page.fill('.admin-login input', ADMIN);
  await page.click('.admin-login button[type=submit]');
  await page.waitForSelector('.stat-grid .stat');
  assert.ok((await page.$$('.stat-grid .stat')).length >= 8);
  // What the server could not use as configured is shown in red (this test
  // server keeps the sample contact address of .env.example).
  const notices = await page.$$eval('.notice.err', (els) => els.map((e) => e.textContent));
  assert.equal(notices.length, 3, notices.join(' | '));
  assert.match(notices[0], /^CONTACT_EMAIL còn là địa chỉ mẫu \(hotro@example\.com\)/);
  assert.match(notices[1], /^PAYMENTS_TEST_MODE đang bật/);
  assert.match(notices[2], /^Chưa đặt SITE_URL/);
  const row = page.locator('table.data tr', { hasText: order.code });
  await row.waitFor();
  await row.locator('button').click();
  await page.waitForSelector('.notice.ok');
  assert.match(await page.textContent('.notice.ok'), new RegExp(order.code));
  assert.equal(billing.getOrder(order.id).status, 'paid');
  assert.equal(billing.getAccount(acc.id).credits, 50);
  // Pages added by hand: a double click adds them once.
  await page.click('.admin-tabs button:has-text("Tài khoản")');
  await page.fill('.panel form.form-row-inline input.input', billing.getAccount(acc.id).public_id);
  await page.click('.panel form.form-row-inline button[type=submit]');
  await page.waitForSelector('.panel input[type=number]');
  await page.fill('.panel input[type=number]', '7');
  await page.dblclick('.panel .grid-2 button[type=submit]');
  await page.waitForSelector('.notice.ok:has-text("cộng 7 trang")');
  await page.waitForTimeout(300);
  assert.equal(billing.getAccount(acc.id).credits, 57);
  // A transfer above the price and a payment PayPal still holds are listed with what the order costs.
  const over = billing.createOrder(acc.id, { packId: 's10', provider: 'bank' });
  billing.settleBankTransfer({ paymentId: 'e2e-over', amount: 7000, content: `CK ${over.code}` });
  billing.recordPending({ provider: 'paypal', paymentId: 'CAP-E2E', orderId: over.id, amount: 149, currency: 'USD', content: 'PayPal 5O190127TN364715T' });
  await page.click('.admin-tabs button:has-text("Giao dịch cần xem")');
  await page.waitForSelector('.panel:has(h2:has-text("Giao dịch cần xem")) table.data');
  const flagged = await page.$$eval('.panel table.data tbody tr', (rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ')));
  assert.ok(flagged.some((r) => r.includes('7.000 ₫') && r.includes('Thừa tiền (đã cộng trang)') && r.includes(`${over.code} · 5.000 ₫`)), flagged.join(' | '));
  assert.ok(flagged.some((r) => r.includes('$1.49') && r.includes('PayPal đang giữ (chưa cộng trang)') && r.includes(over.code)), flagged.join(' | '));
  assert.match(await page.textContent('.stat-grid'), /Giao dịch cần xem/);
  // Stays logged in for this tab.
  await page.reload();
  await page.waitForSelector('.stat-grid .stat');
  assert.deepEqual(errorsOf(ctx).filter((l) => !/401/.test(l)), []);
});

test('with 30,000 orders the admin page shows the newest, says so, and finds an old order by its code', async () => {
  const busy = await startServer(ENV);
  try {
    const billing = busy.app.billing;
    fillBusyShop(billing, { orders: 30000, usage: 100000 });
    const old = busyOrderCode(25001);
    const ctx = await open('/admin/', { server: busy });
    const { page } = ctx;
    page.on('dialog', (d) => d.accept());
    await page.fill('.admin-login input', ADMIN);
    const t0 = Date.now();
    await page.click('.admin-login button[type=submit]');
    await page.waitForSelector('.panel table.data tbody tr');
    assert.ok(Date.now() - t0 < 5000, `the dashboard took ${Date.now() - t0} ms`);
    assert.match(await page.textContent('.stat-grid'), /7\.470 đơn đã thanh toán/);
    // Open orders: all 30 of them, nothing cut off.
    assert.equal(await page.locator('.panel table.data tbody tr').count(), 30);
    assert.equal(await page.locator('.panel .more-note').count(), 0);
    // Every order: the newest 200, and a line saying so.
    await page.selectOption('.panel-head select', '');
    await page.waitForSelector('.panel .more-note');
    assert.equal(await page.locator('.panel table.data tbody tr').count(), 200);
    assert.match(await page.textContent('.panel .more-note'), /Đang hiện 200 đơn mới nhất\. Đơn cũ hơn: nhập mã đơn/);
    assert.equal(await page.locator('.panel table.data tr', { hasText: old }).count(), 0);
    // The old order, typed the way people type codes.
    await page.fill('.order-search input', ` ${old.toLowerCase().slice(0, 5)} ${old.toLowerCase().slice(5)}`);
    await page.click('.order-search button');
    await page.waitForSelector('.panel .search-note');
    const rows = await page.$$eval('.panel table.data tbody tr', (els) => els.map((r) => r.innerText.replace(/\s+/g, ' ')));
    assert.equal(rows.length, 1);
    assert.ok(rows[0].includes(old) && rows[0].includes('Hết hạn') && rows[0].includes('Xác nhận đã nhận tiền'), rows[0]);
    await page.click('.panel table.data tbody button');
    await page.waitForSelector('.notice.ok');
    assert.match(await page.textContent('.notice.ok'), new RegExp(`Đã xác nhận đơn ${old}`));
    assert.equal(billing.getOrderByCode(old).status, 'paid');
    // The search is still on after the confirmation and shows the order as paid.
    await page.waitForSelector('.panel table.data tbody tr:has-text("Đã thanh toán")');
    // A code nobody has.
    await page.fill('.order-search input', 'PEZZZZZZZZ');
    await page.click('.order-search button');
    await page.waitForSelector('.panel .search-note:has-text("Không có đơn nào mang mã")');
    assert.equal(await page.locator('.panel table.data').count(), 0);
    await page.click('.panel .search-note a');
    await page.waitForSelector('.panel .more-note');
    // Payments to look at: the newest 200 of 310.
    await page.click('.admin-tabs button:has-text("Giao dịch cần xem")');
    // (the note of this panel: the order list that is being replaced has one too)
    await page.waitForSelector('.panel:has(h2:has-text("Giao dịch cần xem")) .more-note');
    assert.equal(await page.locator('.panel table.data tbody tr').count(), 200);
    assert.match(await page.textContent('.stat-grid'), /310\s*Giao dịch cần xem/);
    // The account of an order, by the order code.
    await page.click('.admin-tabs button:has-text("Tài khoản")');
    await page.fill('.panel form.form-row-inline input.input', old);
    await page.click('.panel form.form-row-inline button[type=submit]');
    await page.waitForSelector('.panel dl.kv');
    assert.match(await page.textContent('.panel dl.kv'), /B000001001/);
    // On a phone nothing is pushed off the screen: not the search box, not
    // the log-out button of the header (it was cut off from 381 to 430 px).
    await page.click('.admin-tabs button:has-text("Đơn hàng")');
    await page.waitForSelector('.panel:has(h2:has-text("Đơn hàng")) table.data tbody tr');
    // Also with a wider font than the one of this machine (the first version
    // of the fix fitted here and was 1 px too wide with the fonts of the CI runner).
    for (const font of ['', 'Courier New, monospace']) {
      await page.evaluate((f) => {
        document.body.style.fontFamily = f;
        for (const el of document.querySelectorAll('.admin-header *')) el.style.fontFamily = f;
      }, font);
      for (const width of [320, 360, 381, 390, 414, 430]) {
        await page.setViewportSize({ width, height: 800 });
        await page.waitForTimeout(150);
        const fit = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const right = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().right);
          return { vw, page: document.documentElement.scrollWidth, search: right('.order-search button'), logout: right('.admin-actions .btn:last-child'), tag: Math.round(document.querySelector('.admin-tag').getBoundingClientRect().height) };
        });
        assert.ok(fit.page <= fit.vw && fit.search <= fit.vw && fit.logout <= fit.vw, `${width} px, font "${font}": ${JSON.stringify(fit)}`);
        assert.ok(fit.tag < 34, `${width} px: the tag stays on one line (${fit.tag} px high)`);
      }
    }
    assert.deepEqual(errorsOf(ctx), []);
  } finally {
    await busy.close();
  }
});

test('the payment result pages', async () => {
  const { page } = await open('/pay/done/?status=paid');
  await page.waitForSelector('.pay-icon');
  assert.match(await page.textContent('.pay-state h1'), /Thanh toán thành công/);
  await page.goto(`${server.url}/pay/done/?status=cancelled&lang=en`);
  await page.waitForSelector('.pay-icon.cancelled');
  assert.match(await page.textContent('.pay-state h1'), /Payment cancelled/);
  await page.goto(`${server.url}/pay/done/?status=failed`);
  await page.waitForSelector('.pay-icon.failed');
  assert.ok(await page.$('.pay-state a.btn[href="/app/?lang=vi"]'));
});

test('PayPal: checkout goes to PayPal and the return adds the pages', async () => {
  const created = new Map();
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname === '/v1/oauth2/token') return json(200, { access_token: 'tok', expires_in: 3600 });
    if (u.pathname === '/v2/checkout/orders' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      // Real PayPal order ids are 17 characters long.
      const id = `5O190127TN36471${String(created.size + 1).padStart(2, '0')}`;
      created.set(id, body.purchase_units[0]);
      return json(201, { id, status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: `https://www.sandbox.paypal.com/checkoutnow?token=${id}` }] });
    }
    const m = /^\/v2\/checkout\/orders\/([^/]+)\/capture$/.exec(u.pathname);
    if (m) {
      const unit = created.get(m[1]);
      return json(201, { id: m[1], status: 'COMPLETED', purchase_units: [{ reference_id: unit.reference_id, payments: { captures: [{ id: `CAP-${m[1]}`, status: 'COMPLETED', amount: unit.amount, custom_id: unit.custom_id }] } }] });
    }
    return json(404, {});
  };
  const ppServer = await startServer({ ...ENV, PAYPAL_CLIENT_ID: 'cid', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_ENV: 'sandbox' }, { fetchImpl });
  try {
    const ctx = await launchApp({ server: ppServer, pagePath: '/pay/done/?status=paid', context: {} });
    contexts.push(ctx);
    const { page, context } = ctx;
    await context.route('https://www.sandbox.paypal.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>PayPal sandbox</h1>' }));
    await page.goto(`${ppServer.url}/pay/checkout/?provider=paypal&pack=s10&lang=en`);
    await page.waitForURL(/sandbox\.paypal\.com\/checkoutnow\?token=5O190127TN3647101/, { timeout: 15000 });
    const unit = created.get('5O190127TN3647101');
    assert.equal(unit.amount.value, '0.99');
    assert.equal(unit.amount.currency_code, 'USD');
    // PayPal sends the buyer back.
    await page.goto(`${ppServer.url}/api/pay/paypal/return?token=5O190127TN3647101&PayerID=X`);
    await page.waitForURL(/\/pay\/done\/\?status=paid/);
    await page.waitForSelector('.pay-icon:not(.failed)');
    const a = await account(page);
    assert.equal(a.credits, 10);
    // The restore code that keeps the pages is shown with the receipt.
    assert.equal((await page.textContent('.pay-restore-code')).trim(), a.restoreCode);
    assert.match(await page.textContent('.pay-restore'), /Hãy lưu mã này|Keep this code/);
    // Reloading the return address does not add the pages twice.
    await page.goto(`${ppServer.url}/api/pay/paypal/return?token=5O190127TN3647101&PayerID=X`);
    await page.waitForURL(/status=paid/);
    assert.equal((await account(page)).credits, 10);
  } finally {
    await ppServer.close();
  }
});
