// Text that was typed a moment ago.
//
// The text of a text box is measured with its font before it is stored in
// the document, and the font may still be on its way (a slow connection, the
// first text of a visit). A download started in that moment was built
// without the text. And the shortcuts for the file never reached the app
// from inside a text box: the browser answered Ctrl+S with "save this web
// page" and Ctrl+P by printing the screen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launchApp, closeBrowser, ensureFixtures, FIXTURES, OUT, ACTIVE, openDoc, pageBox, appErrors, downloadCount, waitNewDownload, waitUntil, quota } from './launch.mjs';

let ctx;
// Font files are held back while `hold` is a promise that is not settled.
let hold = null;
before(async () => {
  await ensureFixtures();
  ctx = await launchApp({ env: { FREE_PAGES: '100' } });
  await ctx.context.route('**/assets/fonts/**', async (route) => {
    if (hold) await hold;
    await route.continue();
  });
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

const textOf = (file) => execFileSync('pdftotext', ['-f', '1', '-l', '1', file, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' ');
const doc = (page) =>
  page.evaluate(() => {
    const d = window.__app.activeDoc;
    return { dirty: d.session.dirty, editing: !!d.overlay.editing, pages: d.session.state.pages.length, objects: d.session.state.pages[0].objects.map((o) => ({ text: o.text, size: o.size })) };
  });
const notices = (page) => page.$$eval('.toast', (els) => els.map((e) => e.textContent));

/** Starts typing into a new text box at (dx, dy) of the first page (the box stays open). */
async function typeOnPage(page, text, dx, dy) {
  await page.waitForSelector('.rb-btn[data-cmd="addText"]:not([disabled])');
  if ((await page.evaluate(() => window.__app.activeDoc.tools.tool)) !== 'addText') await page.click('.rb-btn[data-cmd="addText"]');
  const box = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await page.mouse.click(box.x + dx, box.y + dy);
  await page.keyboard.type(text);
  assert.equal(await page.evaluate(() => !!document.activeElement && document.activeElement.isContentEditable), true, 'the text box is being edited');
}

/** Presses the mouse on a control the way a hand does (90 ms). */
async function press(page, selector) {
  const at = await page.evaluate((sel) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);
  assert.ok(at, `${selector} is on the screen`);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
}

test('a download started right after typing has the text, also while the font is still on its way', async (t) => {
  const { page } = ctx;
  let release;
  hold = new Promise((resolve) => {
    release = resolve;
  });
  t.after(() => release());
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  const pages = (await doc(page)).pages;
  const free = await quota(page);
  await typeOnPage(page, 'Hop dong 2026', 200, 200);
  const had = downloadCount(ctx, 'standard.pdf');
  await press(page, '.download-btn');
  // The font is not there yet: no file is handed over without the text.
  await page.waitForTimeout(700);
  assert.equal(downloadCount(ctx, 'standard.pdf'), had, 'nothing is downloaded before the text is in the document');
  release();
  hold = null;
  const file = await waitNewDownload(ctx, 'standard.pdf', had);
  assert.match(textOf(file), /Hop dong 2026/);
  // One file, complete: nothing to download again, and the pages are charged once.
  await page.waitForFunction(() => !window.__app.activeDoc.session.dirty, null, { timeout: 10000 });
  assert.deepEqual((await notices(page)).filter((n) => /lần nữa|chưa nằm trong tệp/.test(n)), []);
  assert.equal(downloadCount(ctx, 'standard.pdf'), had + 1);
  assert.equal(await quota(page), free - pages);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('Ctrl+S and Ctrl+P pressed while typing are the download and the print of the app', async () => {
  const { page } = ctx;
  const free = await quota(page);
  await typeOnPage(page, 'Dieu 5 bo sung', 200, 300);
  let had = downloadCount(ctx, 'standard.pdf');
  await page.keyboard.press('Control+s');
  let file = await waitNewDownload(ctx, 'standard.pdf', had);
  assert.match(textOf(file), /Dieu 5 bo sung/);
  await page.waitForFunction(() => !window.__app.activeDoc.session.dirty, null, { timeout: 10000 });

  // From a field of the properties panel as well (the size being typed is applied first).
  await typeOnPage(page, 'Dieu 6', 200, 400);
  await page.click(`${ACTIVE} .props-panel .props-body input[type="number"]`);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('18');
  had = downloadCount(ctx, 'standard.pdf');
  await page.keyboard.press('Control+s');
  file = await waitNewDownload(ctx, 'standard.pdf', had);
  assert.match(textOf(file), /Dieu 6/);
  await page.waitForFunction(() => !window.__app.activeDoc.session.dirty, null, { timeout: 10000 });

  // Ctrl+P: the print dialog of the app, with the text already in the document.
  await typeOnPage(page, 'Dieu 7', 200, 500);
  await page.keyboard.press('Control+p');
  await page.waitForSelector('.modal', { timeout: 5000 });
  assert.match(await page.$eval('.modal', (e) => e.textContent), /In/);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'Dieu 7'), null, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
  // (pages that were paid for are not charged again: the same pages all along)
  assert.equal(await quota(page), free);
  assert.deepEqual(appErrors(ctx.logs), []);
});

// (A guard for what waits on the text box: this was right before, and stays so.)
test('undo right after typing takes the text back, not the step before it', async () => {
  const { page } = ctx;
  // (a clean start: the document as downloaded, one new rotation, then a text)
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__app.activeDoc.overlay.editing, null, { timeout: 5000 });
  const before = await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].rotate || 0);
  await press(page, '.rb-btn[data-cmd="rotR"]');
  await page.waitForFunction((r) => (window.__app.activeDoc.session.state.pages[0].rotate || 0) !== r, before, { timeout: 5000 });
  const turned = await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].rotate || 0);
  const texts = (await doc(page)).objects.map((o) => o.text).filter(Boolean);
  await typeOnPage(page, 'Go nham', 150, 150);
  // Undo while the box is open (the command, as the ribbon and Ctrl+Z call it).
  await page.evaluate(() => window.__app.undo());
  await page.waitForFunction(() => !window.__app.activeDoc.overlay.editing, null, { timeout: 5000 });
  // (what the text box still had to store is stored by now)
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({ rotate: window.__app.activeDoc.session.state.pages[0].rotate || 0, texts: window.__app.activeDoc.session.state.pages[0].objects.map((o) => o.text).filter(Boolean) }));
  assert.deepEqual(after, { rotate: turned, texts }, 'the text is gone, the rotation before it is kept');
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('characters that no font of the app can draw are named when the text is stored', async () => {
  const { page } = ctx;
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((el) => el.remove()));
  const said = async () => (await notices(page)).filter((n) => /phông chữ/.test(n));
  // Vietnamese is all there: nothing to say.
  await typeOnPage(page, 'Hợp đồng số 12 – điều khoản', 150, 120);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'Hợp đồng số 12 – điều khoản'), null, { timeout: 5000 });
  await page.waitForTimeout(300);
  assert.deepEqual(await said(), []);
  // Chinese is not. On the screen the browser fills in with a font of the
  // computer; the file would lack those characters without a word.
  await typeOnPage(page, '合同 so 12', 150, 220);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((el) => /phông chữ/.test(el.textContent)), null, { timeout: 5000 });
  const notice = (await said())[0];
  assert.match(notice, /合 同/, 'the characters are named');
  assert.doesNotMatch(notice, /\bs o\b|1 2/, 'and only those');
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('an open text box stays on its place on the page when the zoom changes', async () => {
  const { page } = ctx;
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((el) => el.remove()));
  await typeOnPage(page, 'Dieu 9', 220, 160);
  // Where the box is on the page (in parts of the page), its font, the zoom.
  const where = () =>
    page.evaluate((sel) => {
      const d = window.__app.activeDoc;
      const e = d.overlay.editing.el.getBoundingClientRect();
      const p = d.overlay.editing.el.closest('.page').getBoundingClientRect();
      return { x: (e.left - p.left) / p.width, y: (e.top - p.top) / p.height, font: parseFloat(d.overlay.editing.el.style.fontSize), zoom: d.viewer.scale, text: d.overlay.editing.el.innerText };
    }, ACTIVE);
  const before = await where();
  // Ctrl + wheel over the page zooms in (a pinch on a phone does the same).
  const box = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -240);
  await page.keyboard.up('Control');
  await page.waitForFunction((z) => window.__app.activeDoc.viewer.scale > z * 1.2, before.zoom, { timeout: 5000 });
  await page.waitForTimeout(500);
  const after = await where();
  assert.ok(Math.abs(after.x - before.x) < 0.01 && Math.abs(after.y - before.y) < 0.01, `the box is where it was on the page: ${JSON.stringify({ before, after })}`);
  assert.ok(Math.abs(after.font / before.font - after.zoom / before.zoom) < 0.02, `its text grew with the page: ${JSON.stringify({ before, after })}`);
  // Typing goes on, and all of it is stored.
  assert.equal(await page.evaluate(() => document.activeElement.isContentEditable), true);
  await page.keyboard.type(' bis');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'Dieu 9 bis'), null, { timeout: 5000 });
  await page.evaluate(() => window.__app.activeDoc.viewer.setZoomMode('page-width'));
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('in Edit mode text that was changed or typed opens again at one press, and nothing is lost on the way', async () => {
  const { page } = ctx;
  // (a copy: the tests above typed into the document itself)
  const file = path.join(OUT, 'pressed-again.pdf');
  fs.copyFileSync(path.join(FIXTURES, 'standard.pdf'), file);
  await openDoc(page, file);
  const blocks = page.locator(`${ACTIVE} .edit-block`);
  const open = page.locator(`${ACTIVE} .text-editor`);
  const hand = async ([x, y]) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(70);
    await page.mouse.up();
  };
  const middle = async (locator) => {
    const b = await locator.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const texts = () => page.evaluate(() => (window.__app.activeDoc.session.state.pages[0].objects || []).map((o) => o.text));
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await blocks.first().waitFor();
  const [first, second] = [await middle(blocks.nth(0)), await middle(blocks.nth(1))];
  await hand(first);
  await open.waitFor();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' (1)');
  // From one text straight to the next, and back to the one that was changed.
  await hand(second);
  await page.waitForFunction(() => /./.test(document.querySelector('.text-editor')?.textContent || '') && !document.querySelector('.text-editor').textContent.endsWith(' (1)'));
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' (2)');
  await hand(first);
  await page.waitForFunction(() => document.querySelector('.text-editor')?.textContent.endsWith(' (1)'), null, { timeout: 3000 });
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' (3)');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.text-editor'));
  await page.evaluate(() => window.__app.activeDoc.session.settled());
  const now = await texts();
  assert.equal(now.length, 2, now.join(' | '));
  assert.match(now[0], / \(1\) \(3\)$/);
  assert.match(now[1], / \(2\)$/);
  // Only looking at it changes nothing.
  const steps = () => page.evaluate(() => window.__app.activeDoc.session.undoStack.length);
  const had = await steps();
  await hand(first);
  await open.waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.text-editor'));
  assert.equal(await steps(), had);
  assert.deepEqual(await texts(), now);
  await page.click('.ribbon-tab[data-rtab="home"]');
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('Enter and Escape that accept or drop a word of an input method are not commands', async () => {
  // Input methods that compose a word before it is written (Telex of macOS,
  // Chinese, Japanese, Korean keyboards) take Enter to accept the word and
  // Escape to drop it. Neither may close the text box or press the main
  // button of a dialog.
  const { page } = ctx;
  const cdp = await ctx.context.newCDPSession(page);
  const compose = async (word) => {
    for (let i = 1; i <= word.length; i++) await cdp.send('Input.imeSetComposition', { text: word.slice(0, i), selectionStart: i, selectionEnd: i });
  };
  await typeOnPage(page, 'Hop ', 220, 260);
  await compose('đồng');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => !!window.__app.activeDoc.overlay.editing), true, 'the text box is still open');
  await cdp.send('Input.insertText', { text: 'đồng' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'Hop đồng'), null, { timeout: 5000 });
  // "Download as": the name is typed with the input method.
  const had = downloadCount(ctx, 'Hop đồng.pdf');
  await page.keyboard.press('Control+Shift+s');
  await page.waitForSelector('.modal input');
  await page.fill('.modal input', 'Hop ');
  await compose('đồng');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  assert.ok(await page.$('.modal input'), 'the dialog is still open');
  assert.equal(downloadCount(ctx, 'Hop đồng.pdf'), had);
  await cdp.send('Input.insertText', { text: 'đồng' });
  await page.keyboard.press('Enter');
  await waitNewDownload(ctx, 'Hop đồng.pdf', had);
  await cdp.detach();
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('text typed while the fonts cannot be fetched is kept, said, and downloaded once the connection is back', async () => {
  // The fonts are fetched at the first text of a visit. Without a connection
  // at that moment (a phone in a tunnel) the text vanished when the box was
  // closed, with errors on the page, and no text box worked any more in
  // that visit even once the connection was back.
  const off = await launchApp({ env: { FREE_PAGES: '100' } });
  try {
    const { page, context } = off;
    await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
    const refuse = (route) => route.abort();
    await context.route('**/assets/fonts/**', refuse);
    await typeOnPage(page, 'Hợp đồng số 7', 200, 300);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.toast.error:has-text("Không tải được phông chữ")', { timeout: 5000 });
    assert.deepEqual(await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects.map((o) => o.text)), ['Hợp đồng số 7']);
    assert.match(await page.textContent(`${ACTIVE} .page .text-svg`), /Hợp đồng số 7/);
    // The box can be made wider all the same (the change was lost, with an
    // error on the page).
    const width = () => page.evaluate(() => { const r = window.__app.activeDoc.session.state.pages[0].objects[0].rect; return r[2] - r[0]; });
    const wide = await width();
    await page.click('.rb-btn[data-cmd="select"]');
    const placed = await pageBox(page);
    if (!(await page.$(`${ACTIVE} .sel-box .handle.se`))) await page.mouse.click(placed.x + 203, placed.y + 306);
    const handle = await (await page.waitForSelector(`${ACTIVE} .sel-box .handle.se`, { timeout: 5000 })).boundingBox();
    const [hx, hy] = [handle.x + handle.width / 2, handle.y + handle.height / 2];
    await page.mouse.move(hx, hy);
    await page.mouse.down();
    await page.mouse.move(hx + 40, hy + 10, { steps: 5 });
    await page.mouse.move(hx + 80, hy + 20, { steps: 5 });
    await page.mouse.up();
    await waitUntil(page, (w) => { const r = window.__app.activeDoc.session.state.pages[0].objects[0].rect; return r[2] - r[0] > w + 30; }, wide, 5000);
    // The connection is back: the font is fetched again, the file has the text.
    await context.unroute('**/assets/fonts/**', refuse);
    const had = downloadCount(off, 'standard.pdf');
    await page.keyboard.press('Control+s');
    assert.match(textOf(await waitNewDownload(off, 'standard.pdf', had)), /Hợp đồng số 7/);
    // What is typed from now on is shown in its own font on the page as well.
    await typeOnPage(page, 'Hợp đồng số 8', 200, 420);
    await page.keyboard.press('Escape');
    await waitUntil(page, () => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'Hợp đồng số 8'));
    await waitUntil(page, () => [...document.fonts].some((f) => /pe-font-/.test(f.family) && f.status === 'loaded'));
    assert.deepEqual(appErrors(off.logs).filter((l) => !/ERR_FAILED/.test(l)), []);
  } finally {
    await off.close();
  }
});

test('a text that is still being stored when the redactions are applied is redacted as well', async () => {
  // It is stored once its font is there. "Apply" did not wait for it: the
  // text came into the document afterwards, on top of the black box.
  let release;
  const fonts = new Promise((resolve) => {
    release = resolve;
  });
  const own = await launchApp({ env: { FREE_PAGES: '100' } });
  try {
    const { page, context } = own;
    await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
    await page.click('.ribbon-tab[data-rtab="protect"]');
    await page.click('.rb-btn[data-cmd="redact"]:not([disabled])');
    const at = await pageBox(page);
    await page.mouse.move(at.x + 150, at.y + 250);
    await page.mouse.down();
    await page.mouse.move(at.x + 250, at.y + 300, { steps: 4 });
    await page.mouse.move(at.x + 480, at.y + 380, { steps: 4 });
    await page.mouse.up();
    await waitUntil(page, () => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'redact'));
    await context.route('**/assets/fonts/**', async (route) => {
      await fonts;
      await route.continue();
    });
    await page.evaluate(() => window.__app.activeDoc.setTool('addText'));
    await page.mouse.click(at.x + 200, at.y + 300);
    await page.keyboard.type('SECRETNAME');
    await page.click('.rb-btn[data-cmd="applyRedact"]:not([disabled])');
    await page.waitForTimeout(500);
    release();
    await page.click('.modal .btn.danger');
    await waitUntil(page, () => !window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'redact'));
    await page.evaluate(() => window.__app.activeDoc.session.settled());
    const had = downloadCount(own, 'standard.pdf');
    await page.keyboard.press('Control+s');
    const file = await waitNewDownload(own, 'standard.pdf', had);
    assert.doesNotMatch(textOf(file), /SECRET/);
    assert.deepEqual(appErrors(own.logs), []);
  } finally {
    release();
    await own.close();
  }
});
