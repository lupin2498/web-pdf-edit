// Editing the text of scanned pages. The page is a picture: its text is
// recognised on the computer of the user, a line is opened with a press and
// typed over like text, and only the words that were changed leave the
// picture and are written anew.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, degrees } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, openDoc, appErrors, clearToasts, devices, downloadCount, waitNewDownload, ACTIVE, ROOT, OUT } from './launch.mjs';
import { hasPoppler } from '../unit/helpers.mjs';

const SCANS = path.join(ROOT, 'tests', 'fixtures');
const scan = (name) => path.join(SCANS, `scan-${name}.pdf`);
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

// ------------------------------------------------------------------ helpers

/** Turns Edit mode on with its button and waits until page `i` was read. */
async function startEdit(page, i = 0) {
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await linesShown(page, i);
}

const linesShown = (page, i = 0) =>
  page.waitForFunction(
    (k) => {
      const d = window.__app.activeDoc;
      const pv = d.viewer.pageViews.get(d.session.state.pages[k].uid);
      return !!pv && !!pv.editLayer.querySelector('.scan-block');
    },
    i,
    { timeout: 60000 },
  );

/** The lines of a page as the editor offers them. */
const lines = (page, i = 0) =>
  page.evaluate((k) => {
    const d = window.__app.activeDoc;
    const pv = d.viewer.pageViews.get(d.session.state.pages[k].uid);
    return pv.scan.lines.map((l) => ({ id: l.id, text: l.text, changed: !!l.record, em: l.line.em, align: l.line.align, rot: l.line.rot, font: l.line.font, words: l.line.words.map(({ t, bold, italic }) => ({ t, bold, italic })) }));
  }, i);

/** Where a word of a line (by default its middle) is in the window. */
async function placeOf(page, find, word, i = 0) {
  const at = await page.evaluate(
    ([k, text, w]) => {
      const d = window.__app.activeDoc;
      const pv = d.viewer.pageViews.get(d.session.state.pages[k].uid);
      const l = pv.scan.lines.find((x) => x.text.includes(text));
      if (!l) return null;
      const { rot, base, slope, em, left, right, words } = l.line;
      const hit = w && words.find((x) => x.t === w);
      const u = hit ? (hit.u0 + hit.u1) / 2 : (left + right) / 2;
      const v = base + slope * u + em * 0.3;
      const [x, y] = { 0: [u, v], 90: [-v, u], 180: [-u, -v], 270: [v, -u] }[rot];
      pv.editLayer.querySelector(`[data-line="${l.id}"]`).scrollIntoView({ block: 'nearest' });
      const [px, py] = pv.getViewport().convertToViewportPoint(x, y);
      const r = pv.el.getBoundingClientRect();
      return [r.left + px, r.top + py];
    },
    [i, find, word],
  );
  assert.ok(at, `no line with "${find}": ${(await lines(page, i)).map((l) => l.text).join(' | ')}`);
  return at;
}

/** Presses like a hand (70 ms). */
async function press(page, [x, y], clickCount = 1) {
  await page.mouse.move(x, y);
  await page.mouse.down({ clickCount });
  await page.waitForTimeout(70);
  await page.mouse.up({ clickCount });
}

const editor = (page) => page.locator(`${ACTIVE} .text-editor.scan-line:not(.scan-cover)`);

/**
 * Opens a line and selects one of its words with a double click where the
 * paper has it. is: what stands there now, where the word was changed.
 */
async function openAt(page, find, word, { i = 0, is = word } = {}) {
  const at = await placeOf(page, find, word, i);
  await press(page, at);
  await editor(page).waitFor({ timeout: 5000 });
  if (word) {
    await page.waitForTimeout(450);
    await press(page, at, 1);
    await press(page, at, 2);
    assert.equal((await page.evaluate(() => getSelection().toString())).trim(), is, 'the word stands in the text box where it stands on the paper');
  }
  return at;
}

/** Waits until nothing is open, measured or drawn any more. */
async function atRest(page) {
  await page.waitForFunction(() => !document.querySelector('.text-editor'), null, { timeout: 15000 });
  await page.evaluate(() => window.__app.activeDoc.session.settled());
  await page.waitForFunction(
    () => {
      const { viewer } = window.__app.activeDoc;
      return !viewer.rendering && !viewer.renderQueue.size;
    },
    null,
    { timeout: 15000 },
  );
}

/** A press on the page where nothing is. */
async function pressBeside(page) {
  const b = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await press(page, [b.x + b.width - 6, b.y + 6]);
  await atRest(page);
}

async function download(page) {
  const name = await page.evaluate(() => window.__app.activeDoc.session.name);
  const had = downloadCount(ctx, name);
  await page.keyboard.press('Control+s');
  const file = await waitNewDownload(ctx, name, had, 60000);
  const copy = path.join(OUT, `edited-${had}-${name}`);
  fs.copyFileSync(file, copy);
  return copy;
}

async function middleOf(page, selector) {
  const b = await page.locator(selector).first().boundingBox();
  assert.ok(b, `${selector} is on the screen`);
  return [b.x + b.width / 2, b.y + b.height / 2];
}

/** A screenshot as grey values. */
async function greyOf(page, png) {
  const { width, height, data } = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.width, img.height];
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const out = [];
    for (let i = 0; i < d.length; i += 4) out.push((d[i] * 77 + d[i + 1] * 151 + d[i + 2] * 28) >> 8);
    return { width: c.width, height: c.height, data: out };
  }, png.toString('base64'));
  return { width, height, at: (x, y) => data[y * width + x] };
}

const undoSteps = (page) => page.evaluate(() => window.__app.activeDoc.session.undoStack.length);
const pageEntry = (page, i = 0) => page.evaluate((k) => JSON.parse(JSON.stringify(window.__app.activeDoc.session.state.pages[k])), i);
const added = (entry) => (entry.objects || []).filter((o) => o.fromScan).map((o) => o.text).join(' ');
const text = (file, page = 1) => execFileSync('pdftotext', ['-f', String(page), '-l', String(page), '-layout', file, '-'], { encoding: 'utf8' });

/** The picture of a page (poppler), as grey values. */
function picture(file, page = 1) {
  const dir = fs.mkdtempSync(path.join(OUT, 'picture-'));
  try {
    execFileSync('pdfimages', ['-f', String(page), '-l', String(page), file, path.join(dir, 'p')]);
    const names = fs.readdirSync(dir).sort();
    assert.equal(names.length, 1, 'one picture on the page');
    return netpbm(fs.readFileSync(path.join(dir, names[0])));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** A page drawn by poppler, as grey values. */
const drawn = (file, dpi, page = 1) => netpbm(execFileSync('pdftoppm', ['-r', String(dpi), '-f', String(page), '-l', String(page), file], { maxBuffer: 1 << 28 }));

function netpbm(raw) {
  const [head, kind, w, h] = /^(P[456])\s+(\d+)\s+(\d+)\s(?:255\s)?/.exec(raw.subarray(0, 40).toString('latin1'));
  const [width, height, o] = [Number(w), Number(h), head.length];
  const row = (width + 7) >> 3;
  const at = {
    P4: (x, y) => (raw[o + y * row + (x >> 3)] & (128 >> (x & 7)) ? 0 : 255),
    P5: (x, y) => raw[o + y * width + x],
    P6: (x, y) => (raw[o + (y * width + x) * 3] * 77 + raw[o + (y * width + x) * 3 + 1] * 151 + raw[o + (y * width + x) * 3 + 2] * 28) >> 8,
  }[kind];
  return { width, height, at };
}

/** Extent of what is dark in an area ([x0, y0, x1, y1]): { left, top, right, bottom, ink } or null. */
function inkIn(pic, [x0, y0, x1, y1], dark = 128) {
  const r = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, ink: 0 };
  for (let y = Math.max(0, Math.round(y0)); y < Math.min(pic.height, y1); y++) {
    for (let x = Math.max(0, Math.round(x0)); x < Math.min(pic.width, x1); x++) {
      const v = pic.at(x, y);
      r.ink += (255 - v) / 255;
      if (v >= dark) continue;
      r.left = Math.min(r.left, x);
      r.right = Math.max(r.right, x);
      r.top = Math.min(r.top, y);
      r.bottom = Math.max(r.bottom, y);
    }
  }
  return r.right >= r.left ? r : null;
}

const PX = 200 / 72; // pixels of the scans per point

// ------------------------------------------------------------------ tests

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

  const file = await download(page);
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
  const file = await download(page);
  const said = text(file).replace(/\s+/g, ' ');
  assert.match(said, /QUYẾT ĐỊNH MỚI/);
  // Nothing dark is left where the deleted line was (120 to 142 pt from the top).
  assert.equal(inkIn(picture(file), [60 * PX, 126 * PX, 330 * PX, 143 * PX], 128), null);
  assert.deepEqual(appErrors(ctx.logs), []);
});

/**
 * A document of scanned pages: [{ from, turned, rotate, draw }]. turned: the
 * paper lay that way in the scanner (degrees); rotate: how the file says the
 * page is to be shown.
 */
async function compose(name, pages) {
  const doc = await PDFDocument.create();
  for (const { from, turned = 0, rotate = 0, draw } of pages) {
    const [form] = await doc.embedPdf(fs.readFileSync(scan(from)));
    const [w, h] = [form.width, form.height];
    const side = turned % 180 !== 0;
    const p = doc.addPage(side ? [h, w] : [w, h]);
    const [x, y] = { 0: [0, 0], 90: [h, 0], 180: [w, h], 270: [0, w] }[turned];
    p.drawPage(form, { x, y, rotate: degrees(turned) });
    if (rotate) p.setRotation(degrees(rotate));
    if (draw) await draw(p, doc);
  }
  const file = path.join(OUT, name);
  fs.writeFileSync(file, await doc.save());
  return file;
}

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
  const out = await download(page);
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
  const file = await download(page);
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
  await download(page);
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
  const file = await download(page);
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
