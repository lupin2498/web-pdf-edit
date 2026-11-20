// A PDF made to attack the page that shows it: every string a PDF can carry
// (file name, metadata, bookmarks, text, notes, form fields, attachments) is
// markup that would run script if it reached the page as HTML, and its links
// point to javascript:, data: and file: addresses.
//
// Script running in the editor could read the restore code of the visitor's
// purchased pages, so none of it may run and no such link may be followed.
// The first test uses a site with ads and analytics switched on, where the
// pages have no restrictive content security policy to fall back on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchApp, startServer, closeBrowser, ensureFixtures, ACTIVE, OUT, waitDownload, unzipDownload, appErrors } from './launch.mjs';
import { makeHostilePdf, payload, GOOD_LINK, BAD_LINKS } from '../fixtures/hostile.mjs';

const FILE_NAME = `${payload('filename')}.pdf`;
let pdf;
before(async () => {
  await ensureFixtures();
  pdf = [...(await makeHostilePdf())];
});
after(() => closeBrowser());

/** Opens the hostile file by dropping it on the window, under its hostile name. */
async function drop(page) {
  await page.evaluate(
    ({ data, name }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(data)], name, { type: 'application/pdf' }));
      document.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    },
    { data: pdf, name: FILE_NAME },
  );
  await page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 30000 });
  await page.waitForSelector(`${ACTIVE} .annotationLayer section`, { timeout: 15000 });
}

/** What would be there if any of the markup had been taken as HTML. */
const traces = (page) =>
  page.evaluate(() => ({
    ran: window.__xss === undefined ? null : String(window.__xss),
    images: document.querySelectorAll('img[src="x"]').length,
    handlers: document.querySelectorAll('[onerror], [onload], [onclick]').length,
    scripts: [...document.scripts].filter((s) => /__xss/.test(s.textContent)).length,
    // Addresses the browser would follow when a link is opened in a new tab.
    hrefs: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => /^\s*(javascript|data|vbscript|file):/i.test(h)),
  }));
const CLEAN = { ran: null, images: 0, handlers: 0, scripts: 0, hrefs: [] };

async function walkThrough(ctx, { thirdParty }) {
  const { page, context } = ctx;
  const dialogs = [];
  const popups = [];
  const outside = new Set();
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    d.dismiss().catch(() => {});
  });
  context.on('page', (p) => popups.push(p));
  context.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(ctx.url)) outside.add(r.url());
  });
  await page.evaluate(() => {
    window.__violations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await drop(page);
  // The tab carries the file name (without the characters no file system allows).
  const tabName = await page.evaluate(() => window.__app.activeDoc.session.name);
  assert.match(tabName, /onerror=.*__xss='filename'.*\.pdf$/);
  assert.equal(await page.textContent('.tab.active .tab-title'), tabName);
  assert.deepEqual(await traces(page), CLEAN, 'after opening');

  // Every side panel: pages, bookmarks, comments, search, attachments.
  const panels = await page.$$eval(`${ACTIVE} .rail-btn`, (els) => els.map((e) => e.dataset.panel));
  assert.deepEqual(panels, ['thumbnails', 'bookmarks', 'comments', 'search', 'attachments']);
  const shown = {};
  for (const id of panels) {
    await page.click(`${ACTIVE} .rail-btn[data-panel="${id}"]`);
    if (id === 'search') {
      await page.fill(`${ACTIVE} input[type="search"]`, 'onerror');
      await page.keyboard.press('Enter');
    }
    await page.waitForTimeout(400);
    shown[id] = await page.$eval(`${ACTIVE}`, (e) => e.innerText);
    assert.deepEqual(await traces(page), CLEAN, `panel ${id}`);
  }
  // The strings are there, as text.
  assert.ok(shown.bookmarks.includes(payload('bookmark')), 'bookmark title shown as text');
  assert.ok(shown.comments.includes(payload('note')), 'note shown as text');
  assert.match(shown.attachments, /window\.__xss='attachment'/);

  // Document properties (title, author, subject, keywords).
  await page.click('.ribbon-tab[data-rtab="tools"]');
  await page.click('.rb-btn[data-cmd="docProps"]');
  await page.waitForSelector('.modal');
  const props = await page.$$eval('.modal input, .modal textarea', (els) => els.map((e) => e.value));
  assert.ok(props.includes(payload('title')) && props.includes(payload('author')), 'metadata shown in fields');
  assert.deepEqual(await traces(page), CLEAN, 'properties dialog');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal', { state: 'detached' });
  await page.click('.ribbon-tab[data-rtab="home"]');

  // Form fields carry their hostile names, tooltips and values as values.
  const fields = await page.$$eval(`${ACTIVE} .annotationLayer input[type="text"], ${ACTIVE} .annotationLayer select`, (els) => els.map((e) => e.value));
  assert.ok(fields.includes(payload('fieldValue')), 'field value');
  await page.focus(`${ACTIVE} .annotationLayer input[type="text"]`);
  await page.keyboard.type('x');
  await page.keyboard.press('Tab');

  // Links: only the honest one is a link at all, and it asks before opening.
  const good = thirdParty ? '#' : GOOD_LINK;
  assert.deepEqual(await page.$$eval(`${ACTIVE} .annotationLayer a[href]`, (els) => els.map((a) => a.getAttribute('href'))), [good]);
  const boxes = await page.$$eval(`${ACTIVE} .annotationLayer section.linkAnnotation`, (els) => els.map((s) => s.getBoundingClientRect()).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })));
  assert.equal(boxes.length, BAD_LINKS.length + 3, 'every link annotation of the file is on the page');
  let asked = 0;
  for (const box of boxes) {
    await page.mouse.click(box.x, box.y);
    await page.waitForTimeout(150);
    if (await page.$('.modal')) {
      asked++;
      assert.ok((await page.textContent('.modal')).includes(GOOD_LINK));
      await page.click('.modal .modal-footer .btn:not(.primary)');
      await page.waitForSelector('.modal', { state: 'detached' });
    }
  }
  assert.equal(asked, 1, 'only the https link offers to open');
  assert.ok(new URL(page.url()).pathname === '/app/', page.url());
  // No click opened a window. (A middle or Ctrl click opens what a link
  // element holds: that is checked above and by `traces`, link by link,
  // without opening tabs that would load real addresses.)
  assert.deepEqual(popups.map((p) => p.url()), []);
  assert.deepEqual(await traces(page), CLEAN, 'after the links');

  // The page organizer and the edit tool show the same content again.
  await page.click('.ribbon-tab[data-rtab="page"]');
  await page.waitForSelector(`${ACTIVE} .org-item canvas`);
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await page.waitForTimeout(600);
  await page.click('.ribbon-tab[data-rtab="home"]');
  assert.deepEqual(await traces(page), CLEAN, 'organizer and edit tool');

  // Exports: the HTML file holds the text as text.
  await page.click('.ribbon-tab[data-rtab="convert"]');
  await page.click('.rb-btn[data-cmd="toHtml"]');
  const downloaded = (ext) => page.waitForFunction((e) => window.api.test.downloads().map((d) => d.name).find((n) => n.endsWith(e)), ext, { timeout: 30000 }).then((h) => h.jsonValue());
  const html = fs.readFileSync(await waitDownload(ctx, await downloaded('.html')), 'utf8');
  assert.ok(html.includes("&lt;img src=x onerror=window.__xss='text'&gt;"), 'the text is in the HTML file, escaped');
  assert.equal(/<img src=x|<script>window\.__xss|<svg onload/i.test(html), false, 'no markup from the PDF in the HTML file');
  assert.equal(/<title>[^<]*<(img|script|svg)/i.test(html), false, 'the file name in <title> is escaped');
  await page.click('.ribbon-tab[data-rtab="home"]');

  // Splitting by bookmarks names files after the bookmark titles.
  await page.click('.ribbon-tab[data-rtab="tools"]');
  await page.click('.rb-btn[data-cmd="split"]');
  await page.waitForSelector('.modal select');
  await page.selectOption('.modal select', 'bookmarks');
  await page.click('.modal .btn.primary');
  const names = await unzipDownload(ctx, await downloaded('.zip'), path.join(OUT, `19-split-${thirdParty ? 'ads' : 'plain'}`));
  assert.equal(names.length, 2);
  for (const n of names) assert.equal(/[\\/:*?"<>|]/.test(n), false, `file name in the ZIP: ${n}`);
  await page.click('.ribbon-tab[data-rtab="home"]');

  // After a reload the file is listed under "recent" by its name, and opens from there.
  await page.evaluate(() => (window.__app.skipLeaveGuard = true));
  await page.reload();
  await page.waitForFunction(() => window.__app && window.__app.homeTab);
  await page.waitForSelector('.recent-item');
  assert.ok((await page.$$eval('.recent-item .ri-name', (els) => els.map((e) => e.textContent))).includes(FILE_NAME), 'the name is listed as text');
  assert.deepEqual(await traces(page), CLEAN, 'recent files after a reload');
  await page.click('.recent-item');
  await page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 30000 });
  await page.waitForTimeout(500);
  assert.deepEqual(await traces(page), CLEAN, 'opened again from the recent list');

  assert.deepEqual(dialogs, [], 'no alert, confirm or prompt of the browser');
  // Nothing was fetched from an address found in the file (only the tags of the site itself).
  const allowed = thirdParty ? /^https:\/\/(www\.googletagmanager\.com|pagead2\.googlesyndication\.com)\// : /^$/;
  assert.deepEqual([...outside].filter((u) => !allowed.test(u)), []);
  return page.evaluate(() => window.__violations || []);
}

test('nothing in a hostile PDF runs or is followed, on a site with ads and analytics (no strict CSP)', async () => {
  const server = await startServer({ FREE_PAGES: '50', GA_MEASUREMENT_ID: 'G-TESTTEST12', ADSENSE_CLIENT: 'ca-pub-1234567890123456' });
  const ctx = await launchApp({ server, pagePath: '/robots.txt' });
  try {
    for (const host of ['www.googletagmanager.com', 'pagead2.googlesyndication.com']) await ctx.context.route(`https://${host}/**`, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    const res = await ctx.page.goto(`${server.url}/app/`, { waitUntil: 'load' });
    // No policy here would stop an inline handler: the page must not create one.
    assert.equal(res.headers()['content-security-policy'], "frame-ancestors 'self'");
    await ctx.page.waitForFunction(() => window.__app && window.__app.homeTab);
    await walkThrough(ctx, { thirdParty: true });
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
    await server.close();
  }
});

test('the same file on a site without other scripts: nothing runs and the strict policy is never even tested', async () => {
  const ctx = await launchApp({ env: { FREE_PAGES: '50' } });
  try {
    const violations = await walkThrough(ctx, { thirdParty: false });
    // Had markup of the PDF reached the page, the policy would have reported the blocked handler.
    assert.deepEqual(violations, []);
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});
