// Moving and resizing what was put on a page, with the mouse, through the
// interface only.
//
// The page is drawn anew at every step of a drag, and the selection box that
// was pressed goes with the old drawing. The drag listened on that box: the
// browser lets go of a pointer captured by an element that left the page, so
// after the first step nothing moved any more - a shape, a text box, a
// picture or a signature stayed where it was first put, and could not be
// resized either. (Moving an annotation that came with the file worked: it
// is previewed without drawing the page again, and that was the only drag
// the tests had.)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchApp, closeBrowser, ensureFixtures, FIXTURES, ACTIVE, openDoc, appErrors } from './launch.mjs';

let ctx;
before(async () => {
  await ensureFixtures();
  ctx = await launchApp({ env: { FREE_PAGES: '100' } });
  await openDoc(ctx.page, path.join(FIXTURES, 'ten-pages.pdf'));
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

const objects = (page) => page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects.map((o) => ({ type: o.type, text: o.text || '', rect: o.rect.map((n) => Math.round(n)) })));
/** Screen pixels per PDF unit (the zoom of the viewer is relative to 96 dpi, a PDF unit is 1/72 inch). */
const scale = (page) => page.evaluate(() => (window.__app.activeDoc.viewer.scale * 96) / 72);
const pageBox = (page) => page.locator(`${ACTIVE} .page`).first().boundingBox();
const middle = (page, selector) =>
  page.evaluate((sel) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);

/** Drags with the mouse the way a hand does: press, move in small steps, release. */
async function drag(page, from, to, step = 6) {
  const n = Math.max(2, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / step));
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.waitForTimeout(60);
  for (let i = 1; i <= n; i++) {
    await page.mouse.move(from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n);
    await page.waitForTimeout(8);
  }
  await page.waitForTimeout(60);
  await page.mouse.up();
}
const near = (actual, expected, tolerance, what) => assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual}, expected about ${expected}`);

test('a shape is moved by dragging it, and resized by dragging a corner', async () => {
  const { page } = ctx;
  const b = await pageBox(page);
  const s = await scale(page);
  await page.click('.ribbon-tab[data-rtab="comment"]');
  await page.click('.rb-btn[data-cmd="rect"]');
  await drag(page, [b.x + 100, b.y + 100], [b.x + 260, b.y + 200]);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.length === 1, null, { timeout: 5000 });
  const [drawn] = await objects(page);
  await page.click('.ribbon-tab[data-rtab="home"]');
  await page.click('.rb-btn[data-cmd="select"]');
  await page.mouse.click(b.x + 100, b.y + 150);
  await page.waitForSelector(`${ACTIVE} .sel-box .move-area`, { timeout: 5000 });
  // Moved: 120 px to the right and 90 px down (PDF units grow upwards).
  const at = await middle(page, `${ACTIVE} .sel-box .move-area`);
  await drag(page, [at.x, at.y], [at.x + 120, at.y + 90]);
  await page.waitForFunction((x) => Math.round(window.__app.activeDoc.session.state.pages[0].objects[0].rect[0]) !== x, drawn.rect[0], { timeout: 5000 });
  const [moved] = await objects(page);
  near(moved.rect[0] - drawn.rect[0], 120 / s, 3, 'moved to the right');
  near(moved.rect[1] - drawn.rect[1], -90 / s, 3, 'moved down');
  near(moved.rect[2] - moved.rect[0], drawn.rect[2] - drawn.rect[0], 2, 'the width is kept');
  // Resized by the corner at the bottom right: 60 px wider, 50 px higher.
  await page.waitForSelector(`${ACTIVE} .sel-box .handle.se`, { timeout: 5000 });
  const corner = await middle(page, `${ACTIVE} .sel-box .handle.se`);
  await drag(page, [corner.x, corner.y], [corner.x + 60, corner.y + 50]);
  await page.waitForFunction((w) => { const r = window.__app.activeDoc.session.state.pages[0].objects[0].rect; return Math.round(r[2] - r[0]) !== w; }, moved.rect[2] - moved.rect[0], { timeout: 5000 });
  const [sized] = await objects(page);
  near(sized.rect[2] - sized.rect[0] - (moved.rect[2] - moved.rect[0]), 60 / s, 3, 'wider');
  near(sized.rect[3] - sized.rect[1] - (moved.rect[3] - moved.rect[1]), 50 / s, 3, 'higher');
  // Each drag is one step to undo.
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__app.undo());
  await page.evaluate(() => window.__app.undo());
  assert.deepEqual((await objects(page))[0].rect, drawn.rect);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a text box is moved by dragging it, also in one go without selecting it first', async () => {
  const { page } = ctx;
  const b = await pageBox(page);
  const s = await scale(page);
  await page.click('.rb-btn[data-cmd="addText"]');
  await page.mouse.click(b.x + 120, b.y + 420);
  await page.waitForSelector('.text-editor', { timeout: 5000 });
  await page.keyboard.type('Dieu khoan bo sung');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.text === 'Dieu khoan bo sung'), null, { timeout: 5000 });
  await page.click('.rb-btn[data-cmd="select"]');
  const text = async () => (await objects(page)).find((o) => o.text === 'Dieu khoan bo sung');
  const placed = await text();
  // Selected first, then dragged.
  await page.mouse.click(b.x + 140, b.y + 428);
  await page.waitForSelector(`${ACTIVE} .sel-box .move-area`, { timeout: 5000 });
  const at = await middle(page, `${ACTIVE} .sel-box .move-area`);
  await drag(page, [at.x, at.y], [at.x + 100, at.y + 80]);
  await page.waitForFunction((x) => Math.round(window.__app.activeDoc.session.state.pages[0].objects.find((o) => o.text === 'Dieu khoan bo sung').rect[0]) !== x, placed.rect[0], { timeout: 5000 });
  const moved = await text();
  near(moved.rect[0] - placed.rect[0], 100 / s, 3, 'moved to the right');
  near(moved.rect[1] - placed.rect[1], -80 / s, 3, 'moved down');
  // Nothing selected: pressing on the text and dragging moves it in one go.
  await page.mouse.click(b.x + 500, b.y + 60);
  await page.waitForSelector(`${ACTIVE} .sel-box`, { state: 'detached', timeout: 5000 });
  await drag(page, [at.x + 100, at.y + 80], [at.x + 40, at.y + 140]);
  await page.waitForFunction((x) => Math.round(window.__app.activeDoc.session.state.pages[0].objects.find((o) => o.text === 'Dieu khoan bo sung').rect[0]) !== x, moved.rect[0], { timeout: 5000 });
  const again = await text();
  near(again.rect[0] - moved.rect[0], -60 / s, 3, 'moved to the left');
  near(again.rect[1] - moved.rect[1], -60 / s, 3, 'moved down');
  assert.equal(again.text, 'Dieu khoan bo sung');
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a quick click on an object selects it and leaves it where it is when the mouse moves on', async () => {
  const { page } = ctx;
  const b = await pageBox(page);
  // (nothing selected)
  await page.mouse.click(b.x + 500, b.y + 60);
  await page.waitForSelector(`${ACTIVE} .sel-box`, { state: 'detached', timeout: 5000 });
  const shown = () =>
    page.evaluate((sel) => {
      const r = document.querySelector(`${sel} .page .obj.rect-obj`).getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top), rect: window.__app.activeDoc.session.state.pages[0].objects.find((o) => o.type === 'rect').rect.map((n) => Math.round(n)) };
    }, ACTIVE);
  const before = await shown();
  // A click that is over within one frame (a tap on a touch pad): the drag
  // that selecting prepares for must not begin after the release - the
  // rectangle then went along with the mouse although no button was down.
  await page.mouse.click(before.x + 1, before.y + 40);
  await page.waitForSelector(`${ACTIVE} .sel-box .move-area`, { timeout: 5000 });
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(before.x + 1 + 8 * i, before.y + 40 + 6 * i);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(200);
  assert.deepEqual(await shown(), before);
  // The next click, somewhere else, must not drop it there either.
  await page.mouse.click(b.x + 500, b.y + 60);
  await page.waitForTimeout(300);
  assert.deepEqual(await shown(), before);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('the arrow keys move a selected object the way they point, also on a page that is turned', async () => {
  const { page } = ctx;
  const b = await pageBox(page);
  const shown = () =>
    page.evaluate((sel) => {
      const r = document.querySelector(`${sel} .page .obj.rect-obj`).getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }, ACTIVE);
  // (selected directly: how thin the border is to click on changes with the zoom)
  const select = async () => {
    await page.evaluate(() => {
      const d = window.__app.activeDoc;
      const first = d.session.state.pages[0];
      d.overlay.select(first.uid, first.objects.find((o) => o.type === 'rect').id, 'object');
    });
    await page.waitForSelector(`${ACTIVE} .sel-box .move-area`, { timeout: 5000 });
  };
  for (const turned of [0, 90, 180, 270]) {
    if (turned) {
      await page.keyboard.press('Escape');
      await page.click('.rb-btn[data-cmd="rotR"]');
      await page.waitForFunction((r) => (window.__app.activeDoc.session.state.pages[0].rotate || 0) === r, turned, { timeout: 5000 });
      await page.waitForTimeout(300);
    }
    await select();
    // (the zoom follows the shape of the page: measured for each turn)
    const px = await scale(page);
    const start = await shown();
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await page.waitForFunction((x) => Math.round(document.querySelector('.doc-view:not(.hidden) .page .obj.rect-obj').getBoundingClientRect().left) !== x, (await page.evaluate((sel) => Math.round(document.querySelector(`${sel} .page .obj.rect-obj`).getBoundingClientRect().left), ACTIVE)) - 1, { timeout: 5000 });
    await page.waitForTimeout(150);
    const right = await shown();
    near(right.x - start.x, 20 * px, 3, `page turned by ${turned}: to the right`);
    near(right.y - start.y, 0, 2, `page turned by ${turned}: not up or down`);
    await page.keyboard.press('Shift+ArrowDown');
    await page.waitForTimeout(250);
    const down = await shown();
    near(down.y - right.y, 10 * px, 3, `page turned by ${turned}: down`);
    near(down.x - right.x, 0, 2, `page turned by ${turned}: not sideways`);
  }
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a right click on an object that is selected opens the menu of the object, not the one of the page', async () => {
  const { page } = ctx;
  // (a fresh rectangle with a fill, so that its middle can be clicked; the select tool)
  await page.keyboard.press('Escape');
  const pages = await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.setTool('select');
    d.overlay.clearSelection();
    d.session.addObject(d.session.state.pages[0].uid, { type: 'ellipse', rect: [300, 150, 420, 230], stroke: [0.1, 0.4, 0.9], fill: [0.8, 0.9, 1], width: 2, opacity: 1 });
    return d.session.state.pages.length;
  });
  await page.waitForSelector(`${ACTIVE} .page .obj.ellipse-obj`, { timeout: 5000 });
  const at = await middle(page, `${ACTIVE} .page .obj.ellipse-obj`);
  const menu = async () => {
    await page.waitForSelector('.menu .menu-item', { timeout: 5000 });
    await page.waitForTimeout(150);
    return page.$$eval('.menu .menu-item', (els) => els.map((e) => e.textContent.trim()));
  };
  // Not selected yet: the menu of the object.
  await page.mouse.click(at.x, at.y, { button: 'right' });
  const first = await menu();
  assert.ok(first.some((label) => /^Xóa/.test(label)) && !first.some((label) => /Xóa trang/.test(label)), first.join(' | '));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.menu', { state: 'detached', timeout: 5000 });
  // Selected (as it is after that first menu, or after a click): the same menu.
  await page.mouse.click(at.x, at.y);
  await page.waitForSelector(`${ACTIVE} .sel-box .move-area`, { timeout: 5000 });
  await page.mouse.click(at.x, at.y, { button: 'right' });
  assert.deepEqual(await menu(), first);
  // "Delete" takes the object away, and the page stays.
  await page.locator('.menu .menu-item', { hasText: /^Xóa/ }).click();
  await page.waitForSelector(`${ACTIVE} .page .obj.ellipse-obj`, { state: 'detached', timeout: 5000 });
  assert.equal(await page.evaluate(() => window.__app.activeDoc.session.state.pages.length), pages);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('in Edit mode a picture of the page is moved in one go, follows the mouse, and a quick click leaves it where it is', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'images.pdf'));
  await page.click('.ribbon-tab[data-rtab="edit"]');
  const picture = page.locator(`${ACTIVE} .edit-image`).first();
  await picture.waitFor();
  const moves = () => page.evaluate(() => (window.__app.activeDoc.session.state.pages[0].imageEdits || []).map((e) => e.matrix.slice(4).map(Math.round)));
  const was = await picture.boundingBox();
  const at = [was.x + was.width / 2, was.y + was.height / 2];
  // A quick click selects it, and the mouse goes on without it.
  await page.mouse.click(at[0], at[1]);
  await page.waitForSelector(`${ACTIVE} .edit-image.selected`, { timeout: 5000 });
  await page.mouse.move(at[0] + 90, at[1] + 60, { steps: 6 });
  await page.waitForTimeout(150);
  assert.deepEqual(await moves(), []);
  near((await picture.boundingBox()).x, was.x, 1.5, 'where it was');
  // Not selected any more: pressed and dragged in one go. It is seen to move.
  await page.keyboard.press('Escape');
  await page.mouse.click(was.x + was.width + 60, was.y + was.height + 40);
  await page.waitForSelector(`${ACTIVE} .edit-image.selected`, { state: 'detached', timeout: 5000 });
  await page.mouse.move(at[0], at[1]);
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.move(at[0] + 80, at[1] + 50, { steps: 8 });
  await page.waitForTimeout(60);
  const during = await picture.boundingBox();
  near(during.x - was.x, 80, 2, 'it follows the mouse to the right');
  near(during.y - was.y, 50, 2, 'and down');
  await page.mouse.up();
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].imageEdits?.length === 1, null, { timeout: 5000 });
  const s = await scale(page);
  const [[dx, dy]] = await moves();
  near(dx, 80 / s, 2, 'moved to the right on the page');
  near(dy, -50 / s, 2, 'moved down on the page');
  assert.deepEqual(appErrors(ctx.logs), []);
});
