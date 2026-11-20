// Double clicks.
//
// Many people double click every button. The second click of a double click
// on "Buy more" landed beside the purchase dialog that the first click had
// just opened, and closed it again: the dialog flashed and was gone. On
// Download and on the conversions that deliver at once, the second click
// found the (quick) export already over and downloaded the same file again.
// Presses here are a hand's: 90 ms down, 120 ms apart, the second one marked
// as the second click of a double click, as browsers do.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, ACTIVE, openDoc, appErrors, quota } from './launch.mjs';

const ADMIN = 'admin-token-123456';
let server;
let ctx;
before(async () => {
  await ensureFixtures();
  server = await startServer({ PAYMENTS_TEST_MODE: '1', BANK_CODE: 'MB', BANK_ACCOUNT: '1903456789012', ADMIN_TOKEN: ADMIN, FREE_PAGES: '100' });
  ctx = await launchApp({ server, files: [path.join(FIXTURES, 'standard.pdf')] });
  await ctx.page.waitForSelector(`${ACTIVE} .page canvas`);
});
after(async () => {
  await ctx?.close();
  await server?.close();
  await closeBrowser();
});

/** A double click on the middle of a control, the way a hand and a browser do it. */
async function doubleClick(page, selector) {
  const at = await page.evaluate((sel) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);
  assert.ok(at, `${selector} is on the screen`);
  await page.mouse.move(at.x, at.y);
  for (const clickCount of [1, 2]) {
    await page.mouse.down({ clickCount });
    await page.waitForTimeout(90);
    await page.mouse.up({ clickCount });
    if (clickCount === 1) await page.waitForTimeout(120);
  }
}
const files = (page) => page.evaluate(() => window.api.test.downloads().map((d) => d.name));
const orders = async () => (await (await fetch(`${server.url}/api/admin/orders`, { headers: { Authorization: `Bearer ${ADMIN}` } })).json()).orders.length;

test('a double click on "Buy more" opens the purchase dialog, and the dialog stays', async () => {
  const { page } = ctx;
  await doubleClick(page, '.buy-btn');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.modal.paywall .pw-pack').count() >= 2, true, 'the purchase dialog is open, with its packs');
  // A double click on the pay button makes one order.
  const had = await orders();
  await doubleClick(page, '.modal.paywall [data-id="pay"]');
  await page.waitForSelector('.modal.paywall [data-step="bank"]', { timeout: 15000 });
  await page.waitForTimeout(500);
  assert.equal(await orders(), had + 1);
  // A press beside the dialog still closes it (a single one, once it has been there for a moment).
  await page.mouse.click(8, 300);
  await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a double click on Download, or on a conversion that delivers at once, hands over one file', async () => {
  const { page } = ctx;
  const free = await quota(page);
  const pages = await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.session.rotatePages([d.session.state.pages[0].uid], 90);
    return d.session.state.pages.length;
  });
  await page.waitForSelector('.download-btn:not([disabled])');
  await doubleClick(page, '.download-btn');
  await page.waitForFunction(() => window.api.test.downloads().length >= 1 && !window.__app.activeDoc.session.dirty && !document.querySelector('.busy'), null, { timeout: 20000 });
  await page.waitForTimeout(800);
  assert.deepEqual(await files(page), ['standard.pdf']);
  await page.click('.ribbon-tab[data-rtab="convert"]');
  for (const [cmd, name] of [
    ['toText', 'standard.txt'],
    ['toHtml', 'standard.html'],
    ['toWord', 'standard.docx'],
  ]) {
    const had = (await files(page)).length;
    await page.waitForSelector(`.rb-btn[data-cmd="${cmd}"]:not([disabled])`);
    await doubleClick(page, `.rb-btn[data-cmd="${cmd}"]`);
    await page.waitForFunction((n) => window.api.test.downloads().length > n && !document.querySelector('.busy'), had, { timeout: 30000 });
    await page.waitForTimeout(800);
    assert.deepEqual((await files(page)).slice(had), [name], cmd);
  }
  assert.equal(await quota(page), free - pages, 'the pages were charged once');
  // Clicking again on purpose still downloads again (and costs nothing).
  await page.click('.download-btn');
  await page.waitForFunction(() => window.api.test.downloads().filter((d) => d.name === 'standard.pdf').length === 2, null, { timeout: 20000 });
  assert.equal(await quota(page), free - pages);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a double click on the close button of a tab closes that document only', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'ten-pages.pdf'));
  await openDoc(page, path.join(FIXTURES, 'forms.pdf'));
  const open = () => page.evaluate(() => window.__app.tabs.filter((t) => t.kind === 'doc').map((t) => t.view.session.name));
  assert.deepEqual(await open(), ['standard.pdf', 'ten-pages.pdf', 'forms.pdf']);
  // The tab after it slides under the pointer when the first click closed
  // the document: the second click of the double click used to close that one, too.
  await doubleClick(page, '.tab[title$="standard.pdf"] .tab-close');
  await page.waitForTimeout(600);
  assert.deepEqual(await open(), ['ten-pages.pdf', 'forms.pdf']);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a double click on a tool switches the tool on (it does not switch it on and off again)', async () => {
  const { page } = ctx;
  const tool = () => page.evaluate(() => window.__app.activeDoc.tools.tool);
  await page.click('.tab[title$="ten-pages.pdf"]');
  await page.click('.ribbon-tab[data-rtab="home"]');
  await page.waitForSelector('.rb-btn[data-cmd="addText"]:not([disabled])');
  assert.notEqual(await tool(), 'addText');
  await doubleClick(page, '.rb-btn[data-cmd="addText"]');
  await page.waitForTimeout(400);
  assert.equal(await tool(), 'addText');
  // ...and it works: a click on the page opens a text box.
  const box = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await page.mouse.click(box.x + 200, box.y + 200);
  await page.waitForSelector('.text-editor', { timeout: 5000 });
  await page.keyboard.press('Escape');
  // A single click on the active tool still switches it off.
  await page.click('.rb-btn[data-cmd="addText"]');
  await page.waitForFunction(() => window.__app.activeDoc.tools.tool !== 'addText', null, { timeout: 5000 });
  assert.deepEqual(appErrors(ctx.logs), []);
});
