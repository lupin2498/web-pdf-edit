// The built-in browsers of other apps (Zalo, Messenger, Facebook, TikTok...)
// usually ignore downloads: an export would be charged and no file would
// arrive. The editor recognises them by their User-Agent, says so on its
// home screen and asks before the first charge of a visit.
//
// The real apps cannot be driven from here: these tests give Chromium the
// User-Agent such a browser sends.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, openDoc, touchDoc, pressInDoc, downloadCount, waitNewDownload, quota, account, appErrors } from './launch.mjs';

const ZALO = 'Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.134 Mobile Safari/537.36 Zalo android/12100753 ZaloTheme/light ZaloLanguage/vi';
const WEBVIEW_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const NOTICE = '.modal.inapp-notice';

let server;
let ctx;
let charges = 0;
before(async () => {
  await ensureFixtures();
  server = await startServer({ FREE_PAGES: '8', PAYMENTS_TEST_MODE: '0' });
  ctx = await launchApp({ server, context: { userAgent: ZALO, permissions: ['clipboard-read', 'clipboard-write'] } });
  ctx.page.on('request', (r) => {
    if (r.url().endsWith('/api/usage/consume')) charges++;
  });
});
after(async () => {
  await ctx?.close();
  await server?.close();
  await closeBrowser();
});

test('the home screen says that the page runs inside another app and how to leave it', async () => {
  const { page } = ctx;
  const note = await page.textContent('.home .inapp-note');
  assert.match(note, /Bạn đang mở trang bên trong ứng dụng Zalo/);
  assert.match(note, /thường không lưu được tệp tải xuống.*Chrome hoặc Safari/);
  assert.match(note, /Mở bằng trình duyệt/);
  // The link to paste into a real browser.
  await page.click('.home .inapp-note .copy-btn');
  await page.waitForFunction(() => document.querySelector('.home .inapp-note .copy-btn.copied'));
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${server.url}/app/`);
});

test('before the first charge the editor warns; cancelling charges and downloads nothing', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  await touchDoc(page);
  const before = downloadCount(ctx, 'standard.pdf');
  await pressInDoc(page, 'Control+s');
  await page.waitForSelector(NOTICE);
  assert.match(await page.textContent(NOTICE), /Trình duyệt bên trong ứng dụng Zalo thường không lưu được tệp.*3 trang sẽ bị trừ mà tệp có thể không về máy/);
  assert.equal(charges, 0, 'nothing is charged while the question is open');
  await page.click(`${NOTICE} .btn.primary`);
  await page.waitForSelector(NOTICE, { state: 'detached' });
  await page.waitForTimeout(300);
  assert.equal(charges, 0);
  assert.equal(downloadCount(ctx, 'standard.pdf'), before);
  assert.equal(await quota(page), 8);
  assert.equal(await page.evaluate(() => window.__app.activeDoc.session.dirty), true);
  // Escape is "no" as well.
  await pressInDoc(page, 'Control+s');
  await page.waitForSelector(NOTICE);
  await page.keyboard.press('Escape');
  await page.waitForSelector(NOTICE, { state: 'detached' });
  await page.waitForTimeout(200);
  assert.equal(charges, 0);
});

test('"continue anyway" goes on, and the question is not asked again in this visit', async () => {
  const { page } = ctx;
  const before = downloadCount(ctx, 'standard.pdf');
  await pressInDoc(page, 'Control+s');
  await page.waitForSelector(NOTICE);
  await page.click(`${NOTICE} .modal-footer .btn:not(.primary)`);
  await waitNewDownload(ctx, 'standard.pdf', before);
  await page.waitForFunction(() => Number(document.querySelector('.quota-pill').dataset.available) === 5);
  assert.equal(charges, 1);
  // The editor continues on the downloaded file once the download is done.
  await page.waitForFunction(() => !window.__app.activeDoc.session.dirty);
  // A page copied afterwards costs a page: charged without another question.
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.session.duplicatePages([d.session.state.pages[0].uid]);
  });
  await pressInDoc(page, 'Control+s');
  await waitNewDownload(ctx, 'standard.pdf', before + 1);
  await page.waitForFunction(() => Number(document.querySelector('.quota-pill').dataset.available) === 4);
  assert.equal(await page.$(NOTICE), null);
  assert.equal((await account(page)).free.remaining, 4);
});

test('a web view of an app that is not known is treated the same; real browsers see nothing', async () => {
  const other = await launchApp({ server, context: { userAgent: WEBVIEW_IOS } });
  try {
    assert.match(await other.page.textContent('.home .inapp-note'), /Bạn đang mở trang bên trong một ứng dụng khác/);
    await openDoc(other.page, path.join(FIXTURES, 'standard.pdf'));
    await touchDoc(other.page);
    await pressInDoc(other.page, 'Control+s');
    await other.page.waitForSelector(NOTICE);
    assert.match(await other.page.textContent(NOTICE), /Trình duyệt bên trong ứng dụng này thường không lưu được tệp/);
    await other.page.keyboard.press('Escape');
  } finally {
    await other.close();
  }
  // Chromium with its own User-Agent: no note, and the download starts at once.
  const plain = await launchApp({ server });
  try {
    assert.equal(await plain.page.$('.inapp-note'), null);
    await openDoc(plain.page, path.join(FIXTURES, 'standard.pdf'));
    await touchDoc(plain.page);
    const before = downloadCount(plain, 'standard.pdf');
    await pressInDoc(plain.page, 'Control+s');
    await waitNewDownload(plain, 'standard.pdf', before);
    assert.equal(await plain.page.$(NOTICE), null);
  } finally {
    await plain.close();
  }
});

test('no errors were logged', () => {
  assert.deepEqual(appErrors(ctx.logs), []);
});
