// Ways around the page allowance that must not work: copies of a page
// charged once, and the test handles of the editor on a server that was not
// started by the test suite.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, OUT, ACTIVE, account, openDoc, touchDoc, pressInDoc, downloadCount, waitNewDownload, unzipDownload, quota, appErrors } from './launch.mjs';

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

test('no errors were logged', () => {
  assert.deepEqual(appErrors(ctx.logs), []);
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
