// Scanned forms and tables: text goes on the dotted lines, a digit that
// stands alone in a cell can be changed, borders and dots stay. And what
// else happens to a scanned page while it is edited: it is duplicated, has a
// hidden text layer, is closed while it is read, zoomed while one types.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { TextRenderingMode, StandardFonts, setTextRenderingMode } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, openDoc, appErrors, devices, ACTIVE } from './launch.mjs';
import { scan, startEdit, linesShown, lines, placeOf, press, editor, openAt, atRest, pressBeside, download, pageEntry, added, text, picture, drawn, inkIn, PX, compose } from './scan-pages.mjs';
import { hasPoppler } from '../unit/helpers.mjs';

const skip = !hasPoppler() && 'poppler not installed';
let ctx;
before(async () => {
  ctx = await launchApp({ env: { FREE_PAGES: '500' } });
  ctx.page.setDefaultTimeout(10000);
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

/** Where the words of a line are in the picture: { word: [x0, y0, x1, y1] } in pixels, from its top left. */
const boxes = (page, find, i = 0) =>
  page.evaluate(
    ([k, t, px]) => {
      const d = window.__app.activeDoc;
      const pv = d.viewer.pageViews.get(d.session.state.pages[k].uid);
      const { line } = pv.scan.lines.find((l) => l.text.includes(t));
      const top = pv.geometry.view[3];
      return line.words.map(({ t: word, u0, u1 }) => {
        const base = top - line.base - line.slope * ((u0 + u1) / 2);
        return { word, box: [u0 * px, (base - line.em * 0.8) * px, u1 * px, (base + line.em * 0.25) * px] };
      });
    },
    [i, find, PX],
  );
const inside = (x, y, [x0, y0, x1, y1], room = 0) => x >= x0 - room && x <= x1 + room && y >= y0 - room && y <= y1 + room;
/** Number of pixels that differ between two pictures outside of some places. */
function otherChanges(a, b, places, room = 3) {
  assert.deepEqual([a.width, a.height], [b.width, b.height]);
  let n = 0;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (a.at(x, y) !== b.at(x, y) && !places.some((p) => inside(x, y, p, room))) n++;
  return n;
}

test('a form: what is typed stands on the dotted line, digits alone in a cell are changed, borders and dots stay', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('form'));
  await startEdit(page);
  const read = (await lines(page)).map((l) => l.text.replace(/\.{4,}/g, '…'));
  for (const t of ['GIẤY ĐỀ NGHỊ CẤP VẬT TƯ', 'Họ và tên: …', 'Lý do: …', 'STT', 'Tên vật tư', 'Số lượng', '1', '2', 'Giấy in khổ nhỏ', 'Bút bi màu xanh', '5', '8']) assert.ok(read.includes(t), `${t} is not in ${read.join(' | ')}`);

  // A press into the dots, right behind the label: the text starts there.
  const label = await boxes(page, 'Họ và tên');
  const dots = label.find((w) => /^\.+$/.test(w.word));
  await press(page, await placeOf(page, 'Họ và tên', dots.word, 0, 0.03));
  await editor(page).waitFor();
  await page.keyboard.type('Nguyễn Thị Hoa');
  await pressBeside(page);
  const cell = (await boxes(page, '5'))[0].box;
  await openAt(page, '5', '5');
  await page.keyboard.type('12');
  await pressBeside(page);
  const changed = (await lines(page)).filter((l) => l.changed).map((l) => l.text);
  assert.match(changed.join(' | '), /^Họ và tên: \.{0,6} ?Nguyễn Thị Hoa \.{40,} \| 12$/);

  const file = await download(ctx, page);
  const said = text(file).replace(/\s+/g, ' ');
  assert.match(said, /Nguyễn Thị Hoa/);
  assert.match(said, /\b12\b/);
  const [was, is] = [picture(scan('form')), picture(file)];
  // Only dots under the name and the digit left the picture.
  assert.equal(otherChanges(was, is, [dots.box, cell]), 0);
  assert.ok(inkIn(was, cell) && !inkIn(is, cell), 'the 5 is gone');
  const early = [dots.box[0] + 40, dots.box[1], dots.box[0] + 180, dots.box[3]];
  assert.ok(inkIn(was, early) && !inkIn(is, early), 'no dots under the name');
  const late = [dots.box[2] - 400, dots.box[1], dots.box[2], dots.box[3]];
  assert.equal(inkIn(is, late).ink, inkIn(was, late).ink, 'the dots behind it stay');
  // On the drawn page the name is there, on the height of the dots.
  const paper = drawn(file, 200);
  const name = inkIn(paper, [early[0], early[1], early[2], dots.box[1] + (dots.box[3] - dots.box[1]) * 0.78]);
  assert.ok(name && name.ink > 200);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a scan with a hidden text layer: the old word is not left in it', { skip }, async () => {
  const { page } = ctx;
  // Where the words are, from the same page without such a layer.
  await openDoc(page, scan('bw'));
  await startEdit(page);
  const { base, em, words } = await page.evaluate(() => {
    const d = window.__app.activeDoc;
    const pv = d.viewer.pageViews.get(d.session.state.pages[0].uid);
    return pv.scan.lines.find((l) => l.text.includes('ngày 12')).line;
  });
  const hidden = async (p, doc) => {
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    p.pushOperators(setTextRenderingMode(TextRenderingMode.Invisible));
    for (const [t, w] of [['HANOI', 'Hà'], ['12', '12'], ['MARCH', '3'], ['2024', '2024']]) p.drawText(t, { x: words.find((v) => v.t === w).u0, y: base, size: em * 0.6, font });
  };
  await openDoc(page, await compose('searchable.pdf', [{ from: 'bw', draw: hidden }]));
  await startEdit(page);
  await openAt(page, 'ngày 12', '12');
  await page.keyboard.type('25');
  await pressBeside(page);
  const said = text(await download(ctx, page)).split(/\s+/).filter(Boolean).sort();
  assert.deepEqual(said, ['2024', '25', 'HANOI', 'MARCH']);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a page is duplicated after a line of it was changed: each has its own lines from then on', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, await compose('twice.pdf', [{ from: 'jbig2' }]));
  await startEdit(page);
  await openAt(page, 'ngày 12', '12');
  await page.keyboard.type('25');
  await pressBeside(page);
  await page.click('.ribbon-tab[data-rtab="page"]');
  await page.click('.rb-btn[data-cmd="dup"]:not([disabled])');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.length === 2);
  await page.evaluate(() => window.__app.activeDoc.viewer.goToIndex(1));
  await startEdit(page, 1);
  assert.ok((await lines(page, 1)).some((l) => l.changed && l.text.includes('ngày 25')), 'the copy has the change');
  await openAt(page, 'ngày 25', '12', { i: 1, is: '25' });
  await page.keyboard.type('30');
  await page.keyboard.press('Escape');
  await atRest(page);
  assert.deepEqual([added(await pageEntry(page, 0)), added(await pageEntry(page, 1))], ['25', '30']);
  const file = await download(ctx, page);
  assert.deepEqual([text(file, 1).trim(), text(file, 2).trim()], ['25', '30']);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a tab that is closed while its page is read leaves the next one alone', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, await compose('closed.pdf', [{ from: 'jbig2' }, { from: 'bw' }, { from: 'jbig2' }]));
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await page.waitForFunction(() => {
    const d = window.__app.activeDoc;
    return ['waiting', 'reading'].includes(d.viewer.pageViews.get(d.session.state.pages[0].uid)?.scan?.state);
  });
  await page.click('.tab.active .tab-close');
  await page.waitForFunction(() => window.__app.activeDoc?.session.name !== 'closed.pdf');
  await openDoc(page, scan('jpx'));
  await startEdit(page);
  assert.ok((await lines(page)).some((l) => l.text.includes('ngày 12')));
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('with the Edit tab shown, a document that is opened or brought to the front is in Edit mode', { skip }, async () => {
  const { page } = ctx;
  await page.click('.ribbon-tab[data-rtab="home"]');
  await openDoc(page, await compose('first.pdf', [{ from: 'form' }]));
  const tool = () => page.evaluate(() => window.__app.activeDoc.tools.tool);
  assert.equal(await tool(), 'select');
  await page.click('.ribbon-tab[data-rtab="edit"]');
  assert.equal(await tool(), 'edit');
  await openDoc(page, await compose('second.pdf', [{ from: 'form' }]));
  await linesShown(page);
  // Left on another tab of the ribbon, the first document is not in it any more, and comes back to it.
  const bring = async (name) => {
    await page.click(`.tab:has(.tab-title:text-is("${name}"))`);
    await page.waitForFunction((n) => window.__app.activeDoc.session.name === n, name);
  };
  await page.click('.ribbon-tab[data-rtab="home"]');
  await bring('first.pdf');
  assert.equal(await tool(), 'select');
  await bring('second.pdf');
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await bring('first.pdf');
  assert.equal(await tool(), 'edit');
  await linesShown(page);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a text that opens lets go of the selected picture: Delete does not take the page away', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, await compose('delete.pdf', [{ from: 'form' }]));
  await startEdit(page);
  const selected = page.locator(`${ACTIVE} .edit-image.selected`);
  const b = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await press(page, [b.x + b.width - 8, b.y + 8]);
  await selected.waitFor();
  const [line] = await lines(page);
  await press(page, await placeOf(page, line.text));
  await editor(page).waitFor();
  assert.equal(await selected.count(), 0, 'the picture of the page');
  await page.keyboard.press('Escape');
  await atRest(page);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(150);
  assert.deepEqual((await pageEntry(page)).removals || [], []);
  assert.equal(await page.locator(`${ACTIVE} .edit-image`).count(), 1);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('zooming keeps the line that is typed in, another tool stores it', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, await compose('zoomed.pdf', [{ from: 'bw' }]));
  await startEdit(page);
  await openAt(page, 'QUYẾT ĐỊNH');
  await page.keyboard.press('End');
  await page.keyboard.type(' SỐ');
  // (the zoom keys are the ones of the app, in the text box as well)
  const size = () => page.evaluate((sel) => [window.__app.activeDoc.viewer.scale, document.querySelector(sel).getBoundingClientRect().width], `${ACTIVE} .text-editor.scan-line:not(.scan-cover)`);
  const [scale, width] = await size();
  await page.keyboard.press('Control+=');
  await page.keyboard.press('Control+=');
  await page.waitForFunction((was) => window.__app.activeDoc.viewer.scale > was * 1.1, scale);
  await page.waitForTimeout(200);
  const [larger, wider] = await size();
  assert.ok(Math.abs(wider / width - larger / scale) < 0.02, `the line grew with the page: ${JSON.stringify({ scale, width, larger, wider })}`);
  await page.keyboard.type(' 7');
  await page.click('.ribbon-tab[data-rtab="home"]');
  await page.click('.rb-btn[data-cmd="select"]');
  await atRest(page);
  assert.equal(added(await pageEntry(page)), 'SỐ 7');
  assert.equal(await page.locator(`${ACTIVE} .scan-block`).count(), 0, 'Edit mode is over');
  assert.match(text(await download(ctx, page)), /SỐ 7/);
  await startEdit(page);
  await linesShown(page);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('text that was added on a scanned page opens at one press in Edit mode, not the picture under it', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, await compose('added.pdf', [{ from: 'form' }]));
  await page.click('.ribbon-tab[data-rtab="home"]');
  await page.click('.rb-btn[data-cmd="addText"]');
  const paper = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  // Between the title and the edge of the paper, where nothing is printed.
  const at = [paper.x + paper.width * 0.12, paper.y + paper.height * 0.12];
  await press(page, at);
  await page.keyboard.type('Mau so 01');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects?.some((o) => o.text === 'Mau so 01'));
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await page.click('.rb-btn[data-cmd="edit"]');
  await linesShown(page);
  const own = await page.locator(`${ACTIVE} .text-obj`).first().boundingBox();
  await press(page, [own.x + own.width / 2, own.y + own.height / 2]);
  const open = page.locator(`${ACTIVE} .text-editor`);
  await open.waitFor({ timeout: 3000 });
  assert.equal(await open.textContent(), 'Mau so 01');
  await page.keyboard.press('End');
  await page.keyboard.type('/VP');
  // Straight to a line of the scan, and from there straight back.
  await openAt(page, 'GIẤY ĐỀ NGHỊ');
  await press(page, [own.x + own.width / 2, own.y + own.height / 2]);
  await page.waitForFunction(() => document.querySelector('.text-editor')?.textContent === 'Mau so 01/VP', null, { timeout: 3000 });
  await page.keyboard.press('Escape');
  await atRest(page);
  assert.deepEqual((await pageEntry(page)).objects.map((o) => o.text), ['Mau so 01/VP']);
  assert.equal((await pageEntry(page)).imageEdits?.length || 0, 0);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('on a phone a scanned page scrolls from its lines and its margins, and nothing on it opens or moves', { skip }, async () => {
  const phone = await launchApp({ env: { FREE_PAGES: '50' }, context: { ...devices['iPhone 13'] } });
  try {
    const { page } = phone;
    page.setDefaultTimeout(10000);
    await openDoc(page, await compose('three.pdf', [{ from: 'bw' }, { from: 'bw' }, { from: 'bw' }, { from: 'bw' }, { from: 'bw' }]));
    await page.evaluate(() => window.__app.activeDoc.setTool('edit'));
    await linesShown(page);
    const cdp = await phone.context.newCDPSession(page);
    const finger = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
    const swipe = async ([x, y], dy) => {
      await finger('touchStart', [x, y]);
      for (let i = 1; i <= 10; i++) {
        await page.waitForTimeout(16);
        await finger('touchMove', [x, y + (dy * i) / 10]);
      }
      await finger('touchEnd');
      await page.waitForTimeout(700);
    };
    const tap = async (at) => {
      await finger('touchStart', at);
      await page.waitForTimeout(70);
      await finger('touchEnd');
      await page.waitForTimeout(400);
    };
    const state = () =>
      page.evaluate(() => {
        const d = window.__app.activeDoc;
        return { top: Math.round(d.viewer.container.scrollTop), typing: !!document.querySelector('.text-editor'), changed: d.session.undoStack.length };
      });
    const scrolls = async (at, what) => {
      await page.evaluate(() => (window.__app.activeDoc.viewer.container.scrollTop = 0));
      await page.waitForTimeout(200);
      const was = await state();
      await swipe(at, -120);
      const now = await state();
      assert.ok(now.top > was.top + 60, `${what}: ${JSON.stringify({ was, now })}`);
      assert.deepEqual([now.typing, now.changed], [false, 0], what);
      await page.evaluate(() => (window.__app.activeDoc.viewer.container.scrollTop = 0));
      await page.waitForTimeout(300);
    };
    const line = await placeOf(page, 'số tiền là', '25.000.000');
    await scrolls(line, 'from a line');
    const paper = await page.locator(`${ACTIVE} .page`).first().boundingBox();
    const margin = [Math.round(paper.x + 8), Math.round(paper.y + paper.height * 0.6)];
    await scrolls(margin, 'from the margin');
    // Beside the lines is the picture of the page: a tap selects it, but the
    // finger goes on scrolling, and the next tap does not carry it along.
    await tap(margin);
    assert.equal(await page.locator(`${ACTIVE} .edit-image.selected`).count(), 1);
    await scrolls(margin, 'from the picture that is selected');
    await tap(await placeOf(page, 'số tiền là', '25.000.000'));
    await editor(page).waitFor();
    assert.match(await editor(page).textContent(), /^số tiền là/);
    assert.equal((await pageEntry(page)).imageEdits?.length || 0, 0, 'the page is where it was');
    assert.deepEqual(appErrors(phone.logs), []);
  } finally {
    await phone.close();
  }
});
