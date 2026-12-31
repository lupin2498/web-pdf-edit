// Double clicks.
//
// Many people double click every button. The second click of a double click
// on "Buy more" landed beside the purchase dialog that the first click had
// just opened, and closed it again: the dialog flashed and was gone. On
// Download and on the conversions that deliver at once, the second click
// found the (quick) export already over and downloaded the same file again.
// On the page a double click opens what it hits: that one had stopped working
// when a drag began to hand the pointer to the layer of the page.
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

test('a double click with the Select tool opens a text, a text box, a note and a link', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  const ids = await page.evaluate(() => {
    const d = window.__app.activeDoc;
    const pv = d.viewer.pageViews.get(d.session.state.pages[0].uid);
    const font = { family: 'Liberation Sans', bold: false, italic: false };
    const add = (o) => d.addObject(pv, o, { select: false });
    return {
      text: add({ type: 'text', rect: [100, 640, 260, 656.8], rot: 0, text: 'Typed text', font, size: 14, color: [0, 0, 0], wrap: true, lineHeight: 1.2 }),
      box: add({ type: 'freetext', rect: [100, 580, 260, 610], rot: 0, text: 'Text box', font, size: 14, color: [0, 0, 0], border: [1, 0, 0], borderWidth: 1, wrap: true, padding: 4 }),
      note: add({ type: 'note', rect: [300, 640, 320, 660], color: [1, 0.8, 0.2], contents: 'A note', icon: 'Comment' }),
      link: add({ type: 'link', rect: [300, 580, 400, 610], action: { type: 'url', url: 'https://example.com/' } }),
    };
  });
  await page.click('.ribbon-tab[data-rtab="home"]');
  await page.click('.rb-btn[data-cmd="select"]');
  const open = () => page.evaluate(() => {
    const d = window.__app.activeDoc;
    return { editor: d.overlay.editing?.id || null, note: !!document.querySelector('.note-popup'), dialog: document.querySelector('.modal input')?.value ?? null };
  });
  const close = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__app.activeDoc.overlay.clearSelection());
    await page.waitForTimeout(500); // (the next press is not the third click of this one)
  };
  const at = (id) => `${ACTIVE} .obj[data-id="${id}"]`;
  for (const id of [ids.text, ids.box]) {
    await doubleClick(page, at(id));
    await page.waitForTimeout(200);
    assert.equal((await open()).editor, id, 'the text can be typed over');
    await close();
  }
  await doubleClick(page, at(ids.note));
  await page.waitForTimeout(200);
  assert.equal((await open()).note, true, 'the note opens');
  await close();
  assert.equal((await open()).note, false, 'the note is closed again: it would lie on the link');
  await doubleClick(page, at(ids.link));
  await page.waitForTimeout(200);
  assert.equal((await open()).dialog, 'https://example.com/', 'the address of the link can be changed');
  await close();

  // A click, and at once a drag from the same place, moves the box.
  const b = await page.locator(at(ids.text)).boundingBox();
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.up();
  await page.waitForTimeout(100);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.move(x + 40, y + 20, { steps: 5 });
  await page.waitForTimeout(60);
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(300);
  assert.equal((await open()).editor, null, 'a drag does not open the text');
  const now = await page.locator(at(ids.text)).boundingBox();
  assert.ok(Math.abs(now.x - b.x - 40) < 3 && Math.abs(now.y - b.y - 20) < 3, `the text was moved: ${JSON.stringify([b, now])}`);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a double click with the note tool puts one note on the page', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'forms.pdf'));
  const notes = () => page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects?.filter((o) => o.type === 'note').map((o) => o.contents) || []);
  await page.click('.ribbon-tab[data-rtab="comment"]');
  await page.click('.rb-btn[data-cmd="note"]');
  await doubleClick(page, `${ACTIVE} .page .interaction-layer`);
  await page.waitForSelector('.note-popup textarea');
  await page.waitForTimeout(300);
  await page.keyboard.type('Xin xem lại');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert.deepEqual(await notes(), ['Xin xem lại']);
  // Two notes at two places are two notes.
  const b = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await page.mouse.click(b.x + 60, b.y + 60);
  await page.waitForTimeout(100);
  await page.mouse.click(b.x + 60, b.y + 400); // (beyond the pop-up of the first)
  await page.waitForTimeout(300);
  assert.equal((await notes()).length, 3);
  assert.deepEqual(appErrors(ctx.logs), []);
});
