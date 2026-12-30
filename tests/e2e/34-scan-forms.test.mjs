// Scanned forms and tables: text goes on the dotted lines, a digit that
// stands alone in a cell can be changed, borders and dots stay. And what
// else happens to a scanned page while it is edited: it is duplicated, has a
// hidden text layer, is closed while it is read, zoomed while one types.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { TextRenderingMode, StandardFonts, setTextRenderingMode } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, openDoc, appErrors, ACTIVE } from './launch.mjs';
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
