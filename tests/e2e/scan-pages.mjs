// What the browser tests of scanned pages share (32-scan-edit, 34-scan-forms).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { downloadCount, waitNewDownload, ACTIVE, ROOT, OUT } from './launch.mjs';

const SCANS = path.join(ROOT, 'tests', 'fixtures');
export const scan = (name) => path.join(SCANS, `scan-${name}.pdf`);

/** Turns Edit mode on with its button and waits until page `i` was read. */
export async function startEdit(page, i = 0) {
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await linesShown(page, i);
}

export const linesShown = (page, i = 0) =>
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
export const lines = (page, i = 0) =>
  page.evaluate((k) => {
    const d = window.__app.activeDoc;
    const pv = d.viewer.pageViews.get(d.session.state.pages[k].uid);
    return pv.scan.lines.map((l) => ({ id: l.id, text: l.text, changed: !!l.record, em: l.line.em, align: l.line.align, rot: l.line.rot, font: l.line.font, words: l.line.words.map(({ t, bold, italic }) => ({ t, bold, italic })) }));
  }, i);

/** Where a word of a line (by default the middle of the line) is in the window; share: how far into the word. */
export async function placeOf(page, find, word, i = 0, share = 0.5) {
  const at = await page.evaluate(
    ([k, text, w, part]) => {
      const d = window.__app.activeDoc;
      const pv = d.viewer.pageViews.get(d.session.state.pages[k].uid);
      const l = pv.scan.lines.find((x) => x.text.includes(text));
      if (!l) return null;
      const { rot, base, slope, em, left, right, words } = l.line;
      const hit = w && words.find((x) => x.t === w);
      const u = hit ? hit.u0 + (hit.u1 - hit.u0) * part : (left + right) / 2;
      const v = base + slope * u + em * 0.3;
      const [x, y] = { 0: [u, v], 90: [-v, u], 180: [-u, -v], 270: [v, -u] }[rot];
      pv.editLayer.querySelector(`[data-line="${l.id}"]`).scrollIntoView({ block: 'nearest' });
      const [px, py] = pv.getViewport().convertToViewportPoint(x, y);
      const r = pv.el.getBoundingClientRect();
      return [r.left + px, r.top + py];
    },
    [i, find, word, share],
  );
  assert.ok(at, `no line with "${find}": ${(await lines(page, i)).map((l) => l.text).join(' | ')}`);
  return at;
}

/** Presses like a hand (70 ms). */
export async function press(page, [x, y], clickCount = 1) {
  await page.mouse.move(x, y);
  await page.mouse.down({ clickCount });
  await page.waitForTimeout(70);
  await page.mouse.up({ clickCount });
}

export const editor = (page) => page.locator(`${ACTIVE} .text-editor.scan-line:not(.scan-cover)`);

/**
 * Opens a line and selects one of its words with a double click where the
 * paper has it. is: what stands there now, where the word was changed.
 */
export async function openAt(page, find, word, { i = 0, is = word } = {}) {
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
export async function atRest(page) {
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
export async function pressBeside(page) {
  const b = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await press(page, [b.x + b.width - 6, b.y + 6]);
  await atRest(page);
}

/** Downloads the document with the key; returns the path of a copy of the file. */
export async function download(ctx, page) {
  const name = await page.evaluate(() => window.__app.activeDoc.session.name);
  const had = downloadCount(ctx, name);
  await page.keyboard.press('Control+s');
  const file = await waitNewDownload(ctx, name, had, 60000);
  const copy = path.join(OUT, `edited-${had}-${name}`);
  fs.copyFileSync(file, copy);
  return copy;
}

export async function middleOf(page, selector) {
  const b = await page.locator(selector).first().boundingBox();
  assert.ok(b, `${selector} is on the screen`);
  return [b.x + b.width / 2, b.y + b.height / 2];
}

/** A screenshot as grey values. */
export async function greyOf(page, png) {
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

export const undoSteps = (page) => page.evaluate(() => window.__app.activeDoc.session.undoStack.length);
export const pageEntry = (page, i = 0) => page.evaluate((k) => JSON.parse(JSON.stringify(window.__app.activeDoc.session.state.pages[k])), i);
export const added = (entry) => (entry.objects || []).filter((o) => o.fromScan).map((o) => o.text).join(' ');
export const text = (file, page = 1) => execFileSync('pdftotext', ['-f', String(page), '-l', String(page), '-layout', file, '-'], { encoding: 'utf8' });

/** The picture of a page (poppler), as grey values. */
export function picture(file, page = 1) {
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
export const drawn = (file, dpi, page = 1) => netpbm(execFileSync('pdftoppm', ['-r', String(dpi), '-f', String(page), '-l', String(page), file], { maxBuffer: 1 << 28 }));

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
export function inkIn(pic, [x0, y0, x1, y1], dark = 128) {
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

export const PX = 200 / 72; // pixels of the scans per point

/**
 * A document of scanned pages: [{ from, turned, rotate, draw }]. turned: the
 * paper lay that way in the scanner (degrees); rotate: how the file says the
 * page is to be shown.
 */
export async function compose(name, pages) {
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
