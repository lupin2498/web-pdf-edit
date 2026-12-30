// Editing the text of scanned pages. The page is a picture: its text is
// recognised on the computer of the user, a line is opened with a press and
// typed over like text, and only the words that were changed leave the
// picture and are written anew.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, openDoc, appErrors, clearToasts, devices, ACTIVE, OUT } from './launch.mjs';
import { scan, startEdit, linesShown, lines, placeOf, press, editor, openAt, atRest, pressBeside, download, middleOf, greyOf, undoSteps, pageEntry, added, text, picture, drawn, inkIn, PX, compose } from './scan-pages.mjs';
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

test('a word of a scanned line is typed over: it leaves the picture, the other words keep their ink', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('bw'));
  await startEdit(page);
  const read = (await lines(page)).map((l) => l.text);
  for (const line of ['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'Hà Nội, ngày 12 tháng 3 năm 2024', 'QUYẾT ĐỊNH', 'số tiền là 25.000.000 đồng, thời gian thực hiện trong quý II, nguồn']) assert.ok(read.includes(line), `"${line}" in ${read.join(' | ')}`);

  const words = await page.evaluate(() => {
    const d = window.__app.activeDoc;
    const pv = d.viewer.pageViews.get(d.session.state.pages[0].uid);
    const { line } = pv.scan.lines.find((l) => l.text.includes('ngày 12'));
    return { base: line.base, slope: line.slope, em: line.em, height: pv.geometry.view[3], words: line.words.map((w) => [w.t, w.u0, w.u1]) };
  });
  await openAt(page, 'ngày 12', '12');
  await page.keyboard.type('25');
  await pressBeside(page);

  assert.equal(await undoSteps(page), 1, 'one step to undo');
  const entry = await pageEntry(page);
  assert.equal(added(entry), '25');
  assert.deepEqual((await lines(page)).filter((l) => l.changed).map((l) => l.text), ['Hà Nội, ngày 25 tháng 3 năm 2024']);

  const file = await download(ctx, page);
  assert.match(text(file), /\b25\b/, 'the new word is real text');
  const [was, is] = [picture(scan('bw')), picture(file)];
  assert.deepEqual([is.width, is.height], [was.width, was.height]);
  const [, u0, u1] = words.words.find((w) => w[0] === '12');
  const middle = (words.height - words.base - words.slope * ((u0 + u1) / 2)) * PX;
  const box = [u0 * PX - 3, middle - words.em * PX * 0.8, u1 * PX + 3, middle + words.em * PX * 0.2];
  assert.ok(inkIn(was, box), 'the word was there');
  assert.equal(inkIn(is, box), null, 'its ink is gone from the picture');
  let others = 0;
  for (let y = 0; y < is.height; y++) for (let x = 0; x < is.width; x++) if ((x < box[0] || x > box[2] || y < box[1] || y > box[3]) && was.at(x, y) !== is.at(x, y)) others++;
  assert.equal(others, 0, 'every other pixel is as it was');
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('undo, redo, a second change of the same line, and the old text typed back', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('jbig2'));
  await startEdit(page);
  await openAt(page, 'ngày 12', '12');
  await page.keyboard.type('25');
  await page.keyboard.press('Escape');
  await atRest(page);
  await openAt(page, 'ngày 25', 'tháng');
  await page.keyboard.type('Tháng');
  await page.keyboard.press('Escape');
  await atRest(page);
  assert.equal(added(await pageEntry(page)), '25 Tháng');
  assert.equal((await pageEntry(page)).removals.length, 1, 'one record for the line');
  await page.keyboard.press('Control+z');
  await atRest(page);
  assert.equal(added(await pageEntry(page)), '25');
  await page.keyboard.press('Control+z');
  await atRest(page);
  assert.equal(added(await pageEntry(page)), '');
  assert.equal((await pageEntry(page)).removals?.length || 0, 0);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  await atRest(page);
  assert.equal(added(await pageEntry(page)), '25 Tháng');
  // Typed back to what the paper says: the paper is shown again.
  await openAt(page, 'ngày 25', '12', { is: '25' });
  await page.keyboard.type('12');
  await page.keyboard.press('Escape');
  await atRest(page);
  await openAt(page, 'ngày 12', 'tháng', { is: 'Tháng' });
  await page.keyboard.type('tháng');
  await page.keyboard.press('Escape');
  await atRest(page);
  assert.deepEqual((await pageEntry(page)).removals, []);
  assert.equal(added(await pageEntry(page)), '');
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('from one line straight to the next: both are stored, and only looking changes nothing', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('jpx'));
  await startEdit(page);
  await openAt(page, 'QUYẾT ĐỊNH');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('THÔNG BÁO');
  // (no key and no press beside it in between: the press on the next line has to do both)
  await press(page, await placeOf(page, 'Căn cứ Quy chế'));
  await page.waitForFunction(() => document.querySelector('.text-editor.scan-line:not(.scan-cover)')?.textContent.startsWith('Căn cứ'), null, { timeout: 8000 });
  await page.keyboard.press('End');
  await page.keyboard.type(' và 2016');
  await press(page, await placeOf(page, 'Điều 2'));
  await page.waitForFunction(() => document.querySelector('.text-editor.scan-line:not(.scan-cover)')?.textContent.startsWith('Điều 2'), null, { timeout: 8000 });
  await pressBeside(page);
  const changed = (await lines(page)).filter((l) => l.changed).map((l) => l.text);
  assert.deepEqual(changed, ['THÔNG BÁO', 'Căn cứ Quy chế làm việc ngày 19 tháng 6 năm 2015; và 2016']);
  assert.equal(await undoSteps(page), 2);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('the style of a line is changed in the panel, and a line is deleted', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('bw'));
  await startEdit(page);
  await openAt(page, 'QUYẾT ĐỊNH');
  const panel = `${ACTIVE} .props-panel .props-body`;
  await press(page, await middleOf(page, `${panel} button[title="Nghiêng"]`));
  await page.waitForFunction((sel) => document.querySelector(`${sel} button[title="Nghiêng"]`).classList.contains('active'), panel);
  await page.waitForFunction(() => document.activeElement.classList.contains('text-editor'));
  await page.keyboard.press('End');
  await page.keyboard.type(' MỚI');
  await pressBeside(page);
  let entry = await pageEntry(page);
  assert.equal(added(entry), 'QUYẾT ĐỊNH MỚI');
  assert.deepEqual([entry.objects[0].font.bold, entry.objects[0].font.italic], [true, true]);
  assert.deepEqual(entry.removals[0].erase, [0, 1], 'the whole line is written anew');
  // Deleted from the panel.
  await openAt(page, 'Căn cứ Quy chế');
  await press(page, await middleOf(page, `${panel} .btn.danger`));
  await atRest(page);
  entry = await pageEntry(page);
  assert.equal(added(entry), 'QUYẾT ĐỊNH MỚI');
  assert.equal(entry.removals[1].erase.length, 12);
  const file = await download(ctx, page);
  const said = text(file).replace(/\s+/g, ' ');
  assert.match(said, /QUYẾT ĐỊNH MỚI/);
  // Nothing dark is left where the deleted line was (120 to 142 pt from the top).
  assert.equal(inkIn(picture(file), [60 * PX, 126 * PX, 330 * PX, 143 * PX], 128), null);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('pages that lay on their side in the scanner are edited like upright ones', { skip }, async () => {
  const { page } = ctx;
  // Four times the same page: turned in the file and shown upright. The last
  // one says nothing of it: the user turns it.
  const file = await compose('turned.pdf', [{ from: 'color' }, { from: 'color', turned: 90, rotate: 90 }, { from: 'color', turned: 180, rotate: 180 }, { from: 'color', turned: 270 }]);
  await openDoc(page, file);
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.session.rotatePages([d.session.state.pages[3].uid], 270);
  });
  await page.click('.ribbon-tab[data-rtab="edit"]');
  for (let i = 0; i < 4; i++) {
    await page.evaluate((k) => window.__app.activeDoc.viewer.goToIndex(k), i);
    await linesShown(page, i);
    assert.equal((await lines(page, i)).find((l) => l.text.includes('ngày 12')).rot, [0, 90, 180, 270][i]);
    await openAt(page, 'ngày 12', '12', { i });
    await page.keyboard.type('25');
    await page.keyboard.press('Escape');
    await atRest(page);
    assert.equal(added(await pageEntry(page, i)), '25');
  }
  const out = await download(ctx, page);
  const upright = drawn(out, 200, 1);
  const was = drawn(file, 200, 1);
  const line = [250 * PX, 66 * PX, 445 * PX, 86 * PX];
  const ink = inkIn(upright, line);
  assert.ok(Math.abs(ink.ink / inkIn(was, line).ink - 1) < 0.12, 'as dark as the line was');
  for (let i = 1; i < 4; i++) {
    const other = drawn(out, 200, i + 1);
    assert.deepEqual([other.width, other.height], [upright.width, upright.height]);
    const same = inkIn(other, line);
    for (const side of ['left', 'top', 'right', 'bottom']) assert.ok(Math.abs(same[side] - ink[side]) <= 2, `page ${i + 1}, ${side}: ${same[side]}, upright ${ink[side]}`);
    assert.ok(Math.abs(same.ink / ink.ink - 1) < 0.05);
  }
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('what the screen shows is what the file holds', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('color'));
  await startEdit(page);
  await openAt(page, 'số tiền là', '25.000.000');
  await page.keyboard.type('38.500.000');
  await page.keyboard.press('Escape');
  await atRest(page);
  await openAt(page, 'QUYẾT ĐỊNH');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('THÔNG BÁO');
  await page.keyboard.press('Escape');
  await atRest(page);
  await clearToasts(page);
  // (without the frames of Edit mode)
  await page.click('.ribbon-tab[data-rtab="home"]');
  await page.mouse.move(3, 3);
  const b = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  const s = b.width / 480;
  const areas = { 'the number': [98, 190, 160, 206], 'the title': [180, 98, 300, 118] };
  const shots = {};
  for (const [what, [x0, y0, x1, y1]] of Object.entries(areas)) {
    const png = await page.screenshot({ clip: { x: b.x + x0 * s, y: b.y + y0 * s, width: (x1 - x0) * s, height: (y1 - y0) * s } });
    shots[what] = await greyOf(page, png);
  }
  const file = await download(ctx, page);
  const paper = drawn(file, 72 * s);
  for (const [what, area] of Object.entries(areas)) {
    const [x0, y0, x1, y1] = area.map((v) => v * s);
    const onScreen = inkIn(shots[what], [0, 0, x1 - x0, y1 - y0], 140);
    const inFile = inkIn(paper, [x0, y0, x1, y1], 140);
    assert.ok(onScreen && inFile, what);
    for (const side of ['left', 'right']) assert.ok(Math.abs(onScreen[side] - (inFile[side] - x0)) <= 2, `${what}, ${side}: screen ${onScreen[side]}, file ${inFile[side] - x0}`);
    for (const side of ['top', 'bottom']) assert.ok(Math.abs(onScreen[side] - (inFile[side] - y0)) <= 2, `${what}, ${side}: screen ${onScreen[side]}, file ${inFile[side] - y0}`);
  }
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('after the download the lines can be edited again, next to what was written', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('jbig2'));
  await startEdit(page);
  await openAt(page, 'ngày 12', '12');
  await page.keyboard.type('25');
  await pressBeside(page);
  await download(ctx, page);
  await page.waitForFunction(() => {
    const d = window.__app.activeDoc;
    const pv = d.viewer.pageViews.get(d.session.state.pages[0].uid);
    return !d.session.dirty && pv.scan && pv.scan.state === 'done' && pv.editLayer.querySelector('.scan-block');
  });
  const now = (await lines(page)).map((l) => l.text);
  // The new word is real text now: it is no part of the picture any more.
  assert.ok(now.includes('Hà Nội, ngày') && now.includes('tháng 3 năm 2024'), now.join(' | '));
  assert.ok(await page.locator(`${ACTIVE} .edit-block:not(.scan-block)`).count(), 'and is edited as such');
  await openAt(page, 'tháng 3 năm', '2024');
  await page.keyboard.type('2025');
  await pressBeside(page);
  const file = await download(ctx, page);
  const said = text(file).replace(/\s+/g, ' ');
  assert.match(said, /25/);
  assert.match(said, /2025/);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('pages scrolled past are read when they are looked at; real text on a page stays real text', { skip }, async () => {
  const { page } = ctx;
  const real = async (p, doc) => {
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    p.drawText('Received on 3 March', { x: 300, y: 350, size: 11, font });
  };
  const file = await compose('five.pdf', [{ from: 'bw' }, { from: 'jbig2' }, { from: 'bw' }, { from: 'bw', draw: real }, { from: 'jbig2' }]);
  await openDoc(page, file);
  // Seen before Edit mode is on, and scrolled past quickly afterwards.
  for (const i of [1, 2, 0]) {
    await page.evaluate((k) => window.__app.activeDoc.viewer.goToIndex(k), i);
    await page.waitForTimeout(250);
  }
  await page.click('.ribbon-tab[data-rtab="edit"]');
  for (const i of [1, 2, 3, 4, 3, 2]) {
    await page.evaluate((k) => window.__app.activeDoc.viewer.goToIndex(k), i);
    await page.waitForTimeout(60);
  }
  await linesShown(page, 2);
  for (const i of [3, 1, 0, 4]) {
    await page.evaluate((k) => window.__app.activeDoc.viewer.goToIndex(k), i);
    await linesShown(page, i);
    assert.ok((await lines(page, i)).some((l) => l.text.includes('ngày 12')), `page ${i + 1}`);
  }
  await page.evaluate(() => window.__app.activeDoc.viewer.goToIndex(3));
  await linesShown(page, 3);
  assert.ok(!(await lines(page, 3)).some((l) => l.text.includes('March')), 'real text is not recognised a second time');
  const uid = (await pageEntry(page, 3)).uid;
  const block = page.locator(`${ACTIVE} .page[data-uid="${uid}"] .edit-block:not(.scan-block)`);
  assert.equal(await block.count(), 1);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('without a connection the user is told, nothing is lost, and it goes on when it is back', { skip }, async () => {
  const own = await launchApp({ env: { FREE_PAGES: '50' } });
  try {
    const { page } = own;
    page.setDefaultTimeout(10000);
    let refused = /\/assets\/ocr-/;
    await own.context.route('**/assets/**', (route) => (refused && refused.test(route.request().url()) ? route.abort() : route.continue()));
    await openDoc(page, scan('bw'));
    await page.click('.ribbon-tab[data-rtab="edit"]');
    const failed = page.locator(`${ACTIVE} .scan-chip[data-state="failed"]`);
    await failed.waitFor();
    assert.match(await failed.textContent(), /Chưa tải được bộ nhận dạng chữ/);
    refused = null;
    await failed.locator('button').click();
    await linesShown(page);
    // Now the font of the line does not come.
    refused = /\/assets\/fonts\//;
    await press(page, await placeOf(page, 'ngày 12'));
    await editor(page).waitFor();
    await page.keyboard.press('End');
    await page.keyboard.type(' (sao)');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => [...document.querySelectorAll('.toast.error')].some((t) => t.textContent.includes('2024 (sao)')));
    await atRest(page);
    assert.equal((await pageEntry(page)).removals?.length || 0, 0, 'the line stays as it was');
    refused = null;
    await openAt(page, 'ngày 12', '12');
    await page.keyboard.type('25');
    await page.keyboard.press('Escape');
    await atRest(page);
    assert.equal(added(await pageEntry(page)), '25');
  } finally {
    await own.close();
  }
});

test('a document that must not be changed offers no lines', { skip }, async () => {
  const { page } = ctx;
  const doc = await PDFDocument.load(fs.readFileSync(scan('bw')));
  await doc.encrypt({ userPassword: '', ownerPassword: 'owner', permissions: { modifying: false, printing: 'highResolution' } });
  const file = path.join(OUT, 'locked-scan.pdf');
  fs.writeFileSync(file, await doc.save({ useObjectStreams: false }));
  await openDoc(page, file);
  await page.waitForFunction(() => window.__app.activeDoc.session.restricted);
  await page.evaluate(() => window.__app.activeDoc.setTool('edit'));
  await page.waitForTimeout(600);
  assert.equal(await page.locator(`${ACTIVE} .scan-block, ${ACTIVE} .scan-chip`).count(), 0);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('with a finger on a phone', { skip }, async () => {
  const phone = await launchApp({ env: { FREE_PAGES: '50' }, context: { ...devices['iPhone 13'] } });
  try {
    const { page } = phone;
    page.setDefaultTimeout(10000);
    await openDoc(page, scan('color'));
    await page.evaluate(() => window.__app.activeDoc.setTool('edit'));
    await linesShown(page);
    // Lines close to each other: the finger still gets the one it is on.
    const [x, y] = await placeOf(page, 'số tiền là', '25.000.000');
    const cdp = await phone.context.newCDPSession(page);
    const tap = async (px, py) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py }] });
      await page.waitForTimeout(70);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await tap(x, y);
    await editor(page).waitFor();
    assert.match(await editor(page).textContent(), /^số tiền là/);
    await page.keyboard.press('Home');
    await page.keyboard.type('Tổng ');
    await tap(x, y + 60);
    await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects?.some((o) => o.fromScan));
    assert.match(added(await pageEntry(page)), /^Tổng/);
    assert.deepEqual(appErrors(phone.logs), []);
  } finally {
    await phone.close();
  }
});
