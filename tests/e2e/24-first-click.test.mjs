// The first click after typing.
//
// Pressing a button ends the text edit that is going on (the text box loses
// the focus), which changes the document, which redraws the ribbon and the
// strip of tabs. A button that is replaced between mouse down and mouse up
// never gets its click: the first click did nothing and had to be repeated.
// Mouse presses here take 90 ms, like a hand's (a test tool's instant click
// is over before the redraw and never showed this).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchApp, closeBrowser, ensureFixtures, FIXTURES, ACTIVE, openDoc, appErrors } from './launch.mjs';

let ctx;
before(async () => {
  await ensureFixtures();
  ctx = await launchApp({ env: { FREE_PAGES: '100' } });
  await openDoc(ctx.page, path.join(FIXTURES, 'standard.pdf'));
  await openDoc(ctx.page, path.join(FIXTURES, 'ten-pages.pdf'));
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

/**
 * The middle of an element, read in one go inside the page: the ribbon is
 * redrawn after every change of the document, and an element handle taken a
 * moment earlier may belong to the ribbon that was just replaced.
 */
async function middle(page, selector) {
  const at = await page.evaluate((sel) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);
  assert.ok(at, `${selector} is on the screen`);
  return at;
}

/** Presses and releases the mouse on the middle of an element the way a hand does. */
async function press(page, selector, hold = 90) {
  const at = await middle(page, selector);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.waitForTimeout(hold);
  await page.mouse.up();
}

/** Starts typing into a new text box at (dx, dy) of the page shown (the box stays in edit mode). */
async function typeOnPage(page, text, dx, dy) {
  await page.waitForSelector('.rb-btn[data-cmd="addText"]:not([disabled])');
  // (the button switches the tool on and off: it stays on after a text was placed)
  if ((await page.evaluate(() => window.__app.activeDoc.tools.tool)) !== 'addText') await page.click('.rb-btn[data-cmd="addText"]');
  const box = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await page.mouse.click(box.x + dx, box.y + dy);
  await page.keyboard.type(text);
  assert.equal(await page.evaluate(() => !!document.activeElement && (document.activeElement.isContentEditable || /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName))), true, 'the text box is being edited');
}
const state = (page) =>
  page.evaluate(() => {
    const d = window.__app.activeDoc;
    return d ? { name: d.session.name, rotate: d.session.state.pages[0].rotate, texts: d.session.state.pages[0].objects.map((o) => o.text || o.contents || '').filter(Boolean) } : { name: 'home' };
  });

test('a ribbon button pressed while a text box is being edited works at the first click', async () => {
  const { page } = ctx;
  await typeOnPage(page, 'First', 120, 100);
  await press(page, '.rb-btn[data-cmd="rotR"]');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].rotate === 90, null, { timeout: 5000 });
  assert.deepEqual(await state(page), { name: 'ten-pages.pdf', rotate: 90, texts: ['First'] }, 'the text is kept and the page was turned by the one click');
  // A slow press too (half a second between down and up).
  await typeOnPage(page, 'Second', 420, 180);
  await press(page, '.rb-btn[data-cmd="rotR"]', 500);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].rotate === 180, null, { timeout: 5000 });
  assert.deepEqual((await state(page)).texts, ['First', 'Second']);
  // The ribbon is up to date again afterwards: undo is offered.
  await page.waitForSelector('.rb-btn[data-cmd="undo"]:not([disabled])');
});

test('the tab of another document and the close button of a tab work at the first click, too', async () => {
  const { page } = ctx;
  await typeOnPage(page, 'Third', 150, 320);
  await press(page, '.tab[title$="standard.pdf"]');
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'standard.pdf', null, { timeout: 5000 });
  // Back, type again, and close the other document with one click on its close button.
  await press(page, '.tab[title$="ten-pages.pdf"]');
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'ten-pages.pdf', null, { timeout: 5000 });
  assert.deepEqual((await state(page)).texts, ['First', 'Second', 'Third']);
  await typeOnPage(page, 'Fourth', 450, 400);
  await press(page, '.tab[title$="standard.pdf"] .tab-close');
  await page.waitForFunction(() => window.__app.tabs.length === 2, null, { timeout: 5000 });
  assert.deepEqual((await state(page)).texts, ['First', 'Second', 'Third', 'Fourth']);
});

test('typing goes on in the text box after a button of the properties panel was pressed', async () => {
  const { page } = ctx;
  // (the properties panel is shown next to the document)
  if (await page.evaluate(() => document.querySelector('.doc-view:not(.hidden) .props-panel').classList.contains('hidden'))) await page.click('.ribbon-tabs .icon-btn[data-tip="Thuộc tính"]');
  await typeOnPage(page, 'Hop dong', 300, 300);
  // Bold, pressed with the mouse while the text box is open: the box stays
  // open (by design), and the next keys must land in it, not nowhere.
  await press(page, `${ACTIVE} .props-panel .props-body button[title="Đậm"]`);
  await page.waitForFunction(() => document.activeElement && document.activeElement.isContentEditable, null, { timeout: 5000 });
  await page.keyboard.type(' so 12');
  await press(page, `${ACTIVE} .props-panel .props-body button[title="Nghiêng"]`);
  await page.waitForFunction(() => document.activeElement && document.activeElement.isContentEditable, null, { timeout: 5000 });
  await page.keyboard.type('3');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('4');
  await page.keyboard.press('Escape');
  // (the text is measured before it is put into the document: wait for it)
  await page.waitForFunction(() => !window.__app.activeDoc.overlay.editing && window.__app.activeDoc.session.state.pages[0].objects.at(-1).text !== '', null, { timeout: 5000 });
  const last = await page.evaluate(() => {
    const o = window.__app.activeDoc.session.state.pages[0].objects.at(-1);
    return { text: o.text, bold: o.font.bold, italic: o.font.italic };
  });
  assert.deepEqual(last, { text: 'Hop dong so 124', bold: true, italic: true });
});

test('a size typed into the properties panel and confirmed with Enter is applied, and the panel stays whole', async () => {
  const { page } = ctx;
  await typeOnPage(page, 'Co chu', 300, 420);
  const field = `${ACTIVE} .props-panel .props-body input[type="number"]`;
  // Several sizes one after the other: Enter used to draw the panel again
  // while the field was being taken out of it, which failed half way through
  // (an exception, and a panel with rows of two drawings) on some of them.
  for (const size of ['20', '21', '22', '23', '24']) {
    await page.click(field);
    await page.keyboard.press('Control+a');
    await page.keyboard.type(size);
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'INPUT', 'the size field still has the focus while typing');
    await page.keyboard.press('Enter');
    await page.waitForFunction((v) => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.size === Number(v)), size, { timeout: 5000 });
    assert.deepEqual(await page.$$eval(field, (els) => els.map((e) => e.value)), [size], 'one size field, showing the new size');
    assert.deepEqual(appErrors(ctx.logs), []);
  }
  // Back into the text (the box is still open), and done.
  await page.evaluate(() => window.__app.activeDoc.overlay.editing.el.focus());
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__app.activeDoc.overlay.editing && window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'Co chu'), null, { timeout: 5000 });
  const sized = await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects.filter((o) => o.text === 'Co chu').map((o) => o.size));
  assert.deepEqual(sized, [24]);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a redraw that fell into a press is made up for, and a press that never ends does not block redrawing', async () => {
  const { page } = ctx;
  // Mouse down on the ribbon, the document changes, mouse up somewhere else:
  // no click, but the ribbon shows the new state (redo is offered after undo).
  let at = await middle(page, '.rb-btn[data-cmd="rotL"]');
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.evaluate(() => window.__app.activeDoc.session.undo());
  await page.mouse.move(700, 600);
  await page.mouse.up();
  await page.waitForSelector('.rb-btn[data-cmd="redo"]:not([disabled])', { timeout: 5000 });
  // Mouse down and no mouse up at all (released outside the window): after a
  // few seconds the ribbon is redrawn anyway.
  at = await middle(page, '.rb-btn[data-cmd="rotL"]');
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.evaluate(() => {
    window.__app.activeDoc.session.redo();
    // The release never arrives.
    window.addEventListener('pointerup', (e) => e.stopImmediatePropagation(), { capture: true, once: true });
  });
  await page.mouse.up();
  await page.waitForSelector('.rb-btn[data-cmd="redo"][disabled]', { timeout: 10000 });
  assert.deepEqual(appErrors(ctx.logs), []);
});
