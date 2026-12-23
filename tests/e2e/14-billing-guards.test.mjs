// Ways around the page allowance that must not work: copies of a page
// charged once, printing before the charge, and the test handles of the
// editor on a server that was not started by the test suite.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, OUT, ACTIVE, account, openDoc, touchDoc, pressInDoc, downloadCount, waitNewDownload, unzipDownload, quota, appErrors, queueDialog, fileUrl } from './launch.mjs';
import { pdfText, hasPoppler } from '../unit/helpers.mjs';

const ITEM = `${ACTIVE} .org-item`;
let server;
let ctx;
before(async () => {
  await ensureFixtures();
  server = await startServer({ FREE_PAGES: '30', PAYMENTS_TEST_MODE: '1' });
  ctx = await launchApp({ server });
});
after(async () => {
  await ctx?.close();
  await server?.close();
  await closeBrowser();
});

const free = async (page) => (await account(page)).free.remaining;
const pageCount = (file) => PDFDocument.load(fs.readFileSync(file)).then((d) => d.getPageCount());
const waitQuota = (page, n) => page.waitForFunction((v) => Number(document.querySelector('.quota-pill')?.dataset.available) === v, n, { timeout: 15000 });

test('each duplicated page is charged as a page of its own', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  await touchDoc(page);
  let before = downloadCount(ctx, 'standard.pdf');
  await pressInDoc(page, 'Control+s');
  await waitNewDownload(ctx, 'standard.pdf', before);
  await waitQuota(page, 27);
  // Page 1 duplicated twice in the page organizer.
  await page.click('.ribbon-tab[data-rtab="page"]');
  await page.waitForSelector(`${ITEM} canvas`, { timeout: 10000 });
  await page.click(`${ITEM} >> nth=0`);
  await page.click('.rb-btn[data-cmd="dup"]');
  await page.click(`${ITEM} >> nth=0`);
  await page.click('.rb-btn[data-cmd="dup"]');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.length === 5);
  before = downloadCount(ctx, 'standard.pdf');
  await page.click('.download-btn');
  const file = await waitNewDownload(ctx, 'standard.pdf', before);
  assert.equal(await pageCount(file), 5);
  await waitQuota(page, 25);
  assert.equal(await free(page), 25);
});

test('rotating, moving and downloading again cost nothing', async () => {
  const { page } = ctx;
  await page.click(`${ITEM} >> nth=1`);
  await page.click('.rb-btn[data-cmd="rotR"]');
  await page.evaluate(() => {
    const s = window.__app.activeDoc.session;
    s.movePages([s.state.pages[4].uid], 0);
  });
  const before = downloadCount(ctx, 'standard.pdf');
  await page.click('.download-btn');
  await waitNewDownload(ctx, 'standard.pdf', before);
  await page.waitForTimeout(400);
  assert.equal(await free(page), 25);
  assert.equal(await quota(page), 25);
});

test('a copy brought back with undo and redo is still charged', async () => {
  const { page } = ctx;
  await page.click(`${ITEM} >> nth=0`);
  await page.click('.rb-btn[data-cmd="dup"]');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.length === 6);
  await page.evaluate(() => window.__app.undo());
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.length === 5);
  await page.evaluate(() => window.__app.redo());
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.length === 6);
  // Split into one file per page: only the new copy costs a page.
  await page.click('.rb-btn[data-cmd="split"]');
  await page.waitForSelector('.modal input[type=number]');
  await page.fill('.modal input[type=number]', '1');
  await page.click('.modal .btn.primary');
  const names = await unzipDownload(ctx, 'standard_tach.zip', path.join(OUT, '14-split'));
  assert.equal(names.length, 6);
  await waitQuota(page, 24);
  assert.equal(await free(page), 24);
  await page.click('.ribbon-tab[data-rtab="home"]');
});

test('printing: the pages reach the print area only after the charge', async () => {
  const { page, context } = ctx;
  await openDoc(page, path.join(FIXTURES, 'images.pdf'));
  await touchDoc(page);
  // Watch the area that the browser's own Print command prints, and count
  // the calls of that command instead of running it: a print job started by
  // script never ends in a browser without a window (newer Chromium then
  // refuses page.pdf() in the test below: "Page is already being printed").
  await page.evaluate(() => {
    window.__printCalls = 0;
    window.print = () => {
      window.__printCalls++;
    };
    window.__printed = 0;
    new MutationObserver((records) => {
      for (const r of records) window.__printed += r.addedNodes.length;
    }).observe(document.getElementById('print-container'), { childList: true, subtree: true });
  });
  // The charge cannot be made: nothing may be printed.
  await context.route('**/api/usage/consume', (route) => route.abort());
  try {
    await page.click('.rb-btn[data-cmd="print"]');
    await page.waitForSelector('.modal .btn.primary');
    await page.click('.modal .btn.primary');
    await page.waitForSelector('.modal.offline-notice', { timeout: 20000 });
    await page.click('.modal.offline-notice .btn.primary');
  } finally {
    await context.unroute('**/api/usage/consume');
  }
  assert.equal(await page.evaluate(() => window.__printed), 0);
  assert.equal(await page.evaluate(() => window.__printCalls), 0);
  assert.equal(await free(page), 24);
  // With the server answering, the pages are charged, then printed.
  await page.click('.rb-btn[data-cmd="print"]');
  await page.waitForSelector('.modal .btn.primary');
  await page.click('.modal .btn.primary');
  await waitQuota(page, 21);
  await page.waitForFunction(() => window.__printed >= 3, null, { timeout: 20000 });
  await page.waitForFunction(() => document.getElementById('print-container').children.length === 0, null, { timeout: 20000 });
  assert.equal(await page.evaluate(() => window.__printCalls), 1, 'printed once, after the charge');
  assert.equal(await free(page), 21);
});

test('a charge the server refuses (rate limit) hands nothing over and says why in the page language', async () => {
  const { page, context } = ctx;
  await page.click('.tab:has-text("images.pdf")');
  await touchDoc(page);
  await page.evaluate(() => window.__app.activeDoc.session.insertBlank(0, 595, 842, 1));
  await context.route('**/api/usage/consume', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'rate_limited', message: 'Too many requests, please try again later' }) }));
  const before = downloadCount(ctx, 'images.pdf');
  try {
    await page.click('.download-btn');
    await page.waitForSelector('.modal', { timeout: 15000 });
    const text = await page.textContent('.modal');
    assert.match(text, /thao tác quá nhiều lần/);
    assert.doesNotMatch(text, /Too many requests/);
    await page.click('.modal .btn.primary');
  } finally {
    await context.unroute('**/api/usage/consume');
  }
  await page.waitForTimeout(300);
  assert.equal(downloadCount(ctx, 'images.pdf'), before);
  assert.equal(await free(page), 21);
});

test('a payment provider error is explained in the page language', async () => {
  const { page, context } = ctx;
  await context.route('**/api/orders', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'provider_error', message: 'PayPal is not available right now' }) }) : route.continue(),
  );
  try {
    await page.click('.buy-btn');
    await page.waitForSelector('.modal.paywall [data-id="pay"]');
    await page.click('.modal.paywall [data-id="pay"]');
    await page.waitForSelector('.modal.paywall .pw-error', { timeout: 15000 });
    const text = await page.textContent('.modal.paywall .pw-error');
    assert.match(text, /Cổng thanh toán đang tạm thời không dùng được/);
    assert.doesNotMatch(text, /PayPal is not available/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal.paywall', { state: 'detached' });
  } finally {
    await context.unroute('**/api/orders');
  }
});

test('pages inserted twice from one file, a replaced page and a file merged twice are all charged', async () => {
  const { page } = ctx;
  const url = fileUrl(path.join(FIXTURES, 'standard.pdf'));
  // The same 3-page file inserted twice (as when it is dropped on the document).
  await page.click('.tab:has-text("standard.pdf")');
  let start = await free(page);
  await page.evaluate(async (u) => {
    const doc = window.__app.activeDoc;
    const bytes = new Uint8Array(await (await fetch(u)).arrayBuffer());
    await window.__app.features.pages.insertPdfBytes(doc, bytes.slice(), 'standard.pdf', 0);
    await window.__app.features.pages.insertPdfBytes(doc, bytes.slice(), 'standard.pdf', 0);
  }, url);
  // One page replaced by page 1 of the same file.
  await queueDialog(page, [path.join(FIXTURES, 'standard.pdf')]);
  await page.evaluate(() => {
    const doc = window.__app.activeDoc;
    window.__app.features.pages.replace(doc, [doc.session.state.pages.at(-1).uid]);
  });
  await page.waitForSelector('.modal input.input');
  await page.fill('.modal input.input', '1');
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.length === 12);
  let before = downloadCount(ctx, 'standard.pdf');
  await page.click('.download-btn');
  await waitNewDownload(ctx, 'standard.pdf', before);
  await waitQuota(page, start - 7);
  assert.equal(await free(page), start - 7);
  // The same file merged twice: a new 2-page document. (A file that was
  // not downloaded in this browser: a download replaces the kept copy.)
  start = await free(page);
  const one = fileUrl(path.join(FIXTURES, 'unicode.pdf'));
  await page.evaluate((u) => window.__app.features.combine.open(window.__app, { paths: [u, u] }), one);
  await page.waitForFunction(() => document.querySelectorAll('.modal .file-row').length === 2);
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.__app.activeDoc?.session.state.pages.length === 2, null, { timeout: 20000 });
  const name = await page.evaluate(() => window.__app.activeDoc.session.name);
  before = downloadCount(ctx, name);
  await page.click('.download-btn');
  const file = await waitNewDownload(ctx, name, before);
  assert.equal(await pageCount(file), 2);
  await waitQuota(page, start - 2);
  assert.equal(await free(page), start - 2);
});

test("the browser's own Print command prints none of the document", { skip: !hasPoppler() && 'needs pdftotext (poppler-utils)' }, async () => {
  const { page } = ctx;
  await page.click('.tab:has-text("standard.pdf")');
  await page.waitForSelector(`${ACTIVE} .textLayer span`, { timeout: 15000 });
  // Printed by the browser (print media): the open, changed document must
  // not appear, only the app's own print prepares pages.
  const pdf = await page.pdf({ printBackground: true });
  fs.writeFileSync(path.join(OUT, '14-browser-print.pdf'), pdf);
  const text = pdfText(pdf);
  assert.doesNotMatch(text, /Image page|quick brown fox/i, text.slice(0, 200));
  assert.equal(text.trim(), '');
});

test('what is edited while the pages are being charged is kept, not replaced by the downloaded file', async () => {
  // On a slow connection the charge takes seconds and the editor stays
  // usable meanwhile.
  const slow = await launchApp({ server });
  try {
    const { page, context } = slow;
    await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
    await touchDoc(page);
    let charging;
    const inFlight = new Promise((resolve) => (charging = resolve));
    await context.route('**/api/usage/consume', async (route) => {
      charging();
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    let before = downloadCount(slow, 'standard.pdf');
    await page.click('.download-btn');
    // (a download that never asks the server must fail this test, not hang it)
    await Promise.race([inFlight, new Promise((_, reject) => setTimeout(() => reject(new Error('the download did not charge any page within 20 s')), 20000))]);
    // Two more quarter turns of page 1 with the ribbon button.
    await page.click('.rb-btn[data-cmd="rotR"]');
    await page.click('.rb-btn[data-cmd="rotR"]');
    assert.deepEqual(await page.evaluate(() => window.__app.activeDoc.session.state.pages.map((p) => p.rotate)), [270, 0, 0]);
    const first = await waitNewDownload(slow, 'standard.pdf', before);
    await page.waitForSelector('.toast.success:has-text("chưa nằm trong tệp này")');
    // The file is what was built and paid for; the editor keeps the newer state.
    assert.equal((await PDFDocument.load(fs.readFileSync(first))).getPage(0).getRotation().angle, 90);
    assert.deepEqual(await page.evaluate(() => window.__app.activeDoc.session.state.pages.map((p) => p.rotate)), [270, 0, 0]);
    assert.equal(await page.evaluate(() => window.__app.activeDoc.session.dirty), true);
    assert.equal(await page.evaluate(() => window.__app.activeDoc.session.canUndo()), true);
    await waitQuota(page, 27);
    // Downloading again gives the latest state; the pages are not charged twice.
    await context.unroute('**/api/usage/consume');
    before = downloadCount(slow, 'standard.pdf');
    await page.click('.download-btn');
    const second = await waitNewDownload(slow, 'standard.pdf', before);
    assert.equal((await PDFDocument.load(fs.readFileSync(second))).getPage(0).getRotation().angle, 270);
    await page.waitForFunction(() => !window.__app.activeDoc.session.dirty);
    assert.equal(await free(page), 27);
    assert.deepEqual(appErrors(slow.logs), []);
  } finally {
    await slow.close();
  }
});

test('a stroke drawn while the pages are charged and ended after the file arrived is kept', async () => {
  // The file is handed over, then read back to continue on it: a hand that
  // started drawing during the charge and lets go after the file arrived
  // loses nothing.
  const slow = await launchApp({ server });
  try {
    const { page, context } = slow;
    await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
    await touchDoc(page);
    await page.click('.ribbon-tab[data-rtab="comment"]');
    await page.click('.rb-btn[data-cmd="ink"]');
    const b = await page.locator(`${ACTIVE} .page`).first().boundingBox();
    let charging;
    const inFlight = new Promise((resolve) => (charging = resolve));
    await context.route('**/api/usage/consume', async (route) => {
      charging();
      await new Promise((r) => setTimeout(r, 700));
      await route.continue();
    });
    const before = downloadCount(slow, 'standard.pdf');
    await page.keyboard.press('Control+s');
    await Promise.race([inFlight, new Promise((_, reject) => setTimeout(() => reject(new Error('the download did not charge any page within 20 s')), 20000))]);
    await page.mouse.move(b.x + 100, b.y + 450);
    await page.mouse.down();
    let arrived = false;
    // Small steps like a hand, until a while after the file arrived.
    for (let i = 1; i <= 400 && !arrived; i++) {
      await page.mouse.move(b.x + 100 + (i % 80) * 3, b.y + 450 + (i % 2) * 8);
      await page.waitForTimeout(10);
      if (i % 10 === 0) arrived = downloadCount(slow, 'standard.pdf') > before;
    }
    assert.ok(arrived, 'the file arrived while drawing');
    for (let i = 0; i < 30; i++) {
      await page.mouse.move(b.x + 200 + i * 3, b.y + 500);
      await page.waitForTimeout(10);
    }
    await page.mouse.up();
    await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 15000 });
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects.map((o) => o.type)), ['ink']);
    assert.equal(await page.evaluate(() => window.__app.activeDoc.session.dirty), true);
    await page.waitForSelector('.toast.success:has-text("chưa nằm trong tệp này")');
    await context.unroute('**/api/usage/consume');
    assert.deepEqual(appErrors(slow.logs), []);
  } finally {
    await slow.close();
  }
});

test('no errors were logged', () => {
  // Refused requests are expected while the server is unreachable or refuses
  // (the editor logs the refused download).
  assert.deepEqual(appErrors(ctx.logs).filter((l) => !/ERR_FAILED|status of (429|502)|Error: Too many requests/.test(l)), []);
});

test('a server not started by the tests gives the editor no test handles', async () => {
  const other = await launchApp({ serverOptions: { testHooks: false }, pagePath: '/app/?e2e=1' });
  try {
    const { page } = other;
    await page.waitForSelector('.home-card[data-action="open"]', { timeout: 30000 });
    assert.deepEqual(
      await page.evaluate(() => ({ app: typeof window.__app, api: typeof window.api, test: typeof window.api.test, hooks: JSON.parse(document.getElementById('pe-config').textContent).testHooks })),
      { app: 'undefined', api: 'object', test: 'undefined', hooks: undefined },
    );
    // Opening and downloading still work without them.
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.home-card[data-action="open"]')]);
    await chooser.setFiles(path.join(FIXTURES, 'standard.pdf'));
    await page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 30000 });
    const before = downloadCount(other, 'standard.pdf');
    await page.click('.download-btn');
    await waitNewDownload(other, 'standard.pdf', before);
    assert.deepEqual(appErrors(other.logs), []);
  } finally {
    await other.close();
  }
});
