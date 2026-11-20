// Browser-specific parts of the editor: the real file picker, dropping
// files, recent files, switching the language, working offline and a site
// without payment methods.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, OUT, ACTIVE, account, unzipDownload, openDoc, touchDoc, pressInDoc, downloadCount, waitNewDownload, waitDownload, quota, appErrors } from './launch.mjs';

let server;
let ctx;
before(async () => {
  await ensureFixtures();
  server = await startServer({ FREE_PAGES: '8', CONTACT_EMAIL: 'hotro@example.com', PAYMENTS_TEST_MODE: '0' });
  ctx = await launchApp({ server });
});
after(async () => {
  await ctx?.close();
  await server?.close();
  await closeBrowser();
});

test('opens a file with the browser file picker', async () => {
  const { page } = ctx;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.home-card[data-action="open"]')]);
  assert.equal(chooser.isMultiple(), true);
  await chooser.setFiles(path.join(FIXTURES, 'standard.pdf'));
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'standard.pdf', null, { timeout: 20000 });
  await page.waitForSelector(`${ACTIVE} .page canvas`);
});

test('opens a file dropped on the window', async () => {
  const { page } = ctx;
  const bytes = [...fs.readFileSync(path.join(FIXTURES, 'images.pdf'))];
  await page.evaluate((data) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], 'dropped.pdf', { type: 'application/pdf' }));
    document.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'dropped.pdf', null, { timeout: 20000 });
  assert.equal(await page.evaluate(() => window.__app.activeDoc.session.state.pages.length), 3);
  assert.equal(await page.$eval('.drop-overlay', (e) => e.classList.contains('show')), false);
});

test('several pages converted to images arrive as one ZIP file', async () => {
  const { page } = ctx;
  assert.equal((await account(page)).free.remaining, 8);
  await page.click('.ribbon-tab[data-rtab="convert"]');
  await page.click('.rb-btn[data-cmd="toImage"]');
  await page.waitForSelector('.modal');
  await page.click('.modal .btn.primary');
  const names = await unzipDownload(ctx, 'dropped_png.zip', path.join(OUT, '13-images'));
  assert.deepEqual(names.sort(), ['dropped_001.png', 'dropped_002.png', 'dropped_003.png']);
  assert.equal((await account(page)).free.remaining, 5);
  await page.click('.ribbon-tab[data-rtab="home"]');
});

test('recently opened files can be opened again after a reload', async () => {
  const { page } = ctx;
  await page.reload();
  await page.waitForFunction(() => window.__app && window.__app.homeTab);
  await page.waitForSelector('.recent-item');
  const names = await page.$$eval('.recent-item .ri-name', (els) => els.map((e) => e.textContent));
  assert.ok(names.includes('standard.pdf') && names.includes('dropped.pdf'), names.join(','));
  await page.click('.recent-item:has-text("dropped.pdf")');
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'dropped.pdf', null, { timeout: 20000 });
  // Clearing the list.
  await page.click('.tab-home');
  await page.click('.home-section-title .btn');
  await page.waitForFunction(() => !document.querySelector('.recent-item'));
  assert.equal(await page.$eval('.home-recent', (e) => e.classList.contains('hidden')), true);
});

test('working offline: a download that costs pages is refused, nothing is charged or queued', async () => {
  const { page, context } = ctx;
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  await page.waitForFunction(() => Number(document.querySelector('.quota-pill')?.dataset.available) === 5);
  await context.route('**/api/**', (route) => route.abort());
  await touchDoc(page);
  const before = downloadCount(ctx, 'standard.pdf');
  await pressInDoc(page, 'Control+s');
  await page.waitForSelector('.modal.offline-notice', { timeout: 15000 });
  assert.match(await page.textContent('.modal.offline-notice'), /Không kết nối được máy chủ.*chưa được tải xuống/);
  await page.click('.modal.offline-notice .btn.primary');
  await page.waitForTimeout(300);
  assert.equal(downloadCount(ctx, 'standard.pdf'), before);
  assert.equal(await quota(page), 5);
  assert.equal(await page.evaluate(() => localStorage.getItem('pdfedit.pendingUsage')), null);
  assert.equal(await page.evaluate(() => window.__app.activeDoc.session.dirty), true);
  // A balance raised in the browser's storage, then the editor reloaded
  // while the server cannot be reached: still nothing to download.
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('pdfedit.account'));
    localStorage.setItem('pdfedit.account', JSON.stringify({ ...a, credits: 999 }));
    window.__app.skipLeaveGuard = true;
  });
  await page.reload();
  await page.waitForFunction(() => window.__app && window.__app.homeTab);
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  await touchDoc(page);
  await pressInDoc(page, 'Control+s');
  await page.waitForSelector('.modal.offline-notice', { timeout: 15000 });
  await page.click('.modal.offline-notice .btn.primary');
  await page.waitForTimeout(300);
  assert.equal(downloadCount(ctx, 'standard.pdf'), before);
  await context.unroute('**/api/**');
  assert.equal((await account(page)).free.remaining, 5);
  // Back online: the same download goes through and is charged once.
  await pressInDoc(page, 'Control+s');
  await waitNewDownload(ctx, 'standard.pdf', before);
  await page.waitForFunction(() => Number(document.querySelector('.quota-pill').dataset.available) === 2);
  assert.equal((await account(page)).free.remaining, 2);
});

test('working offline: pages already paid for and unchanged documents still download', async () => {
  const { page, context } = ctx;
  await context.route('**/api/**', (route) => route.abort());
  try {
    // Only pages that were paid for: rotated again, downloaded offline.
    await touchDoc(page);
    const before = downloadCount(ctx, 'standard.pdf');
    await pressInDoc(page, 'Control+s');
    await waitNewDownload(ctx, 'standard.pdf', before);
    // A document without changes costs nothing.
    await openDoc(page, path.join(FIXTURES, 'images.pdf'));
    const beforeImages = downloadCount(ctx, 'images.pdf');
    await pressInDoc(page, 'Control+s');
    await waitNewDownload(ctx, 'images.pdf', beforeImages);
    assert.equal(await page.$('.modal.offline-notice'), null);
  } finally {
    await context.unroute('**/api/**');
  }
  assert.equal((await account(page)).free.remaining, 2);
  await page.reload();
  await page.waitForFunction(() => window.__app && window.__app.homeTab);
  await page.waitForFunction(() => Number(document.querySelector('.quota-pill')?.dataset.available) === 2);
  assert.equal((await account(page)).free.remaining, 2);
});

test('working offline: converting to HTML or Word is refused too, and charged once when the server is back', async () => {
  // A browser of its own: 8 free pages, a document of 3 that was never paid for.
  const other = await launchApp({ server });
  try {
    const { page, context } = other;
    await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
    assert.equal((await account(page)).free.remaining, 8);
    let charges = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/usage/consume')) charges++;
    });
    await page.click('.ribbon-tab[data-rtab="convert"]');
    await context.route('**/api/**', (route) => route.abort());
    for (const cmd of ['toHtml', 'toWord', 'toText']) {
      await page.click(`.rb-btn[data-cmd="${cmd}"]`);
      await page.waitForSelector('.modal.offline-notice', { timeout: 15000 });
      assert.match(await page.textContent('.modal.offline-notice'), /Không kết nối được máy chủ.*chưa được tải xuống/);
      await page.click('.modal.offline-notice .btn.primary');
      await page.waitForSelector('.modal.offline-notice', { state: 'detached' });
    }
    await page.waitForTimeout(300);
    assert.deepEqual(other.downloads.map((d) => d.name), [], 'no file while the server cannot be reached');
    assert.equal(await page.evaluate(() => window.api.test.downloads().length), 0);
    await context.unroute('**/api/**');
    assert.equal((await account(page)).free.remaining, 8, 'nothing was charged');
    // Back online: the HTML file arrives and its 3 pages are charged...
    charges = 0;
    await page.click('.rb-btn[data-cmd="toHtml"]');
    const html = fs.readFileSync(await waitDownload(other, 'standard.html'), 'utf8');
    assert.match(html, /Page 1 heading/);
    await page.waitForFunction(() => Number(document.querySelector('.quota-pill').dataset.available) === 5);
    // ...and Word and text of the same pages cost nothing more.
    await page.click('.rb-btn[data-cmd="toWord"]');
    assert.equal(fs.readFileSync(await waitDownload(other, 'standard.docx', 60000)).subarray(0, 2).toString(), 'PK');
    await page.click('.rb-btn[data-cmd="toText"]');
    assert.match(fs.readFileSync(await waitDownload(other, 'standard.txt'), 'utf8'), /Page 1 heading/);
    assert.equal((await account(page)).free.remaining, 5);
    assert.equal(charges, 1, 'one charge for the three exports');
    assert.deepEqual(appErrors(other.logs).filter((l) => !/ERR_FAILED/.test(l)), []);
  } finally {
    await other.close();
  }
});

test('without payment methods the paywall says how to get in touch', async () => {
  const { page } = ctx;
  await page.click('.buy-btn');
  await page.waitForSelector('.modal.paywall .pw-empty');
  assert.match(await page.textContent('.modal.paywall .pw-empty'), /hotro@example\.com/);
  assert.equal(await page.$('.modal.paywall [data-id="pay"]'), null);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal.paywall', { state: 'detached' });
});

test('switching the language in the settings reloads the editor in that language', async () => {
  const { page } = ctx;
  await page.click('.ribbon-tabs .icon-btn[data-tip="Cài đặt"]');
  await page.waitForSelector('.modal select');
  await page.selectOption('.modal select >> nth=0', 'en');
  await Promise.all([page.waitForEvent('load'), page.click('.modal .btn.primary')]);
  await page.waitForFunction(() => window.__app && window.__app.homeTab);
  assert.equal(await page.textContent('.ribbon-tab[data-rtab="comment"]'), 'Comment');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
});

test('no errors were logged', () => {
  // Requests refused while offline are expected.
  assert.deepEqual(appErrors(ctx.logs).filter((l) => !/ERR_FAILED/.test(l)), []);
});
