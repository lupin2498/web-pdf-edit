// Redaction inside pictures. A scanned page is one picture: what is blacked
// out has to be gone from its pixels, whatever way the scanner compressed
// them, not only be covered by a black box.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, openDoc, appErrors, downloadCount, waitNewDownload, quota, ACTIVE, ROOT, OUT } from './launch.mjs';
import { hasPoppler } from '../unit/helpers.mjs';

const SCANS = path.join(ROOT, 'tests', 'fixtures');
const skip = !hasPoppler() && 'poppler not installed';
let ctx;
before(async () => {
  ctx = await launchApp({ env: { FREE_PAGES: '500' } });
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

/** The pictures of the first page as poppler reads them: [{ width, height, at(x, y) -> [r, g, b] }]. */
function pictures(file) {
  const dir = fs.mkdtempSync(path.join(OUT, 'pictures-'));
  try {
    execFileSync('pdfimages', ['-f', '1', '-l', '1', file, path.join(dir, 'p')]);
    return fs
      .readdirSync(dir)
      .sort()
      .map((name) => {
        const raw = fs.readFileSync(path.join(dir, name));
        const [, kind, w, h] = /^(P[456])\s+(\d+)\s+(\d+)\s(?:255\s)?/.exec(raw.subarray(0, 40).toString('latin1'));
        const start = /^P[456]\s+\d+\s+\d+\s(?:255\s)?/.exec(raw.subarray(0, 40).toString('latin1'))[0].length;
        const width = Number(w);
        const row = (width + 7) >> 3;
        return {
          width,
          height: Number(h),
          at(x, y) {
            if (kind === 'P4') {
              const v = raw[start + y * row + (x >> 3)] & (128 >> (x & 7)) ? 0 : 255;
              return [v, v, v];
            }
            const o = start + (y * width + x) * (kind === 'P6' ? 3 : 1);
            return kind === 'P6' ? [raw[o], raw[o + 1], raw[o + 2]] : [raw[o], raw[o], raw[o]];
          },
        };
      });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const pageWidth = (page) => page.evaluate(() => window.__app.activeDoc.session.pageGeometry(window.__app.activeDoc.session.state.pages[0]).then((g) => g.width));

/** Marks an area ([x0, y0, x1, y1] in points from the top left) with the redaction tool and applies it. */
async function redact(page, area) {
  await page.click('.ribbon-tab[data-rtab="protect"]');
  await page.click('.rb-btn[data-cmd="redact"]:not([disabled])');
  await page.waitForFunction(() => document.querySelector('.rb-btn[data-cmd="redact"]')?.classList.contains('active'));
  const b = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  const s = b.width / (await pageWidth(page));
  await page.mouse.move(b.x + area[0] * s, b.y + area[1] * s);
  await page.mouse.down();
  await page.mouse.move(b.x + (area[0] + area[2]) * 0.5 * s, b.y + (area[1] + area[3]) * 0.5 * s, { steps: 4 });
  await page.mouse.move(b.x + area[2] * s, b.y + area[3] * s, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'redact'));
  await page.click('.rb-btn[data-cmd="applyRedact"]');
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].removals?.length && !document.querySelector('.modal'));
}

async function download(page) {
  const name = await page.evaluate(() => window.__app.activeDoc.session.name);
  const had = downloadCount(ctx, name);
  await page.keyboard.press('Control+s');
  return waitNewDownload(ctx, name, had);
}

/** Share of pixels of a rectangle ([x0, y0, x1, y1] in pixels) that are black. */
function blackShare(pic, [x0, y0, x1, y1]) {
  let black = 0;
  let n = 0;
  for (let y = Math.round(y0); y < y1; y++) {
    for (let x = Math.round(x0); x < x1; x++) {
      n++;
      if (Math.max(...pic.at(x, y)) < 40) black++;
    }
  }
  return black / n;
}

// "số tiền là 25.000.000 đồng" on the scanned page.
const LINE = [36, 190, 250, 207];
const PX = 200 / 72;

for (const [name, what, lossless] of [
  ['scan-bw.pdf', 'CCITT fax', true],
  ['scan-jbig2.pdf', 'JBIG2', true],
  ['scan-color.pdf', 'a JPEG inside Flate', false],
  ['scan-jpx.pdf', 'JPEG 2000', false],
]) {
  test(`redacting a part of a scanned page takes its pixels out of the file (${what})`, { skip }, async () => {
    const { page } = ctx;
    await openDoc(page, path.join(SCANS, name));
    const [before_] = pictures(path.join(SCANS, name));
    await redact(page, LINE);
    // On the screen, the picture itself is black there: the black box that
    // can be moved away lies on the page above it, not on this canvas.
    await page.waitForFunction(
      ([sel, [x, y], w]) => {
        const c = document.querySelector(`${sel} .page canvas.page-canvas`);
        return c && Math.max(...c.getContext('2d').getImageData(Math.round((x * c.width) / w), Math.round((y * c.width) / w), 1, 1).data.slice(0, 3)) < 40;
      },
      [ACTIVE, [140, 193.5], await pageWidth(page)],
      { timeout: 15000 },
    );
    const file = await download(page);
    const [after_] = pictures(file);
    assert.deepEqual([after_.width, after_.height], [before_.width, before_.height], 'the picture keeps its resolution');
    const area = LINE.map((v) => v * PX);
    assert.ok(blackShare(before_, area) < 0.4);
    assert.equal(blackShare(after_, [area[0] + 2, area[1] + 2, area[2] - 2, area[3] - 2]), 1);
    // Everything else is as it was.
    let sum = 0;
    let n = 0;
    let most = 0;
    for (let y = 0; y < after_.height; y += 2) {
      for (let x = 0; x < after_.width; x += 2) {
        if (x > area[0] - 16 && x < area[2] + 16 && y > area[1] - 16 && y < area[3] + 16) continue;
        const d = Math.max(...after_.at(x, y).map((v, i) => Math.abs(v - before_.at(x, y)[i])));
        sum += d;
        n++;
        if (d > most) most = d;
      }
    }
    if (lossless) assert.equal(most, 0);
    else assert.ok(sum / n < 2.5, `mean difference ${sum / n}`);
    // The original is not in the file either, beside the one that is shown.
    const doc = await PDFDocument.load(fs.readFileSync(file));
    const images = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
    assert.equal(images.length, 1);
    const [was, is] = [fs.statSync(path.join(SCANS, name)).size, fs.statSync(file).size];
    assert.ok(is < was * 1.3 + 10000, `${was} -> ${is} bytes`);
    assert.deepEqual(appErrors(ctx.logs), []);
  });
}

/** The first page of a PDF drawn by poppler, one pixel per point. */
function drawn(file) {
  const raw = execFileSync('pdftoppm', ['-r', '72', '-f', '1', '-l', '1', '-aa', 'no', '-aaVector', 'no', file], { maxBuffer: 1 << 26 });
  const head = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(raw.subarray(0, 40).toString('latin1'));
  const width = Number(head[1]);
  return (x, y) => [...raw.subarray(head[0].length + (y * width + x) * 3, head[0].length + (y * width + x) * 3 + 3)];
}

const near = (a, b, by = 14) => a.every((v, i) => Math.abs(v - b[i]) <= by);

/** A page of 420 x 220 points with a row of pictures of 50 x 50, each of another kind. */
async function manyKinds() {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const im = (data, dict) => ctx.register(ctx.flateStream(Uint8Array.from(data), { Type: 'XObject', Subtype: 'Image', Width: 10, Height: 10, BitsPerComponent: 8, ...dict }));
  const each = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
  const rgb = each(300, (i) => [40, 160, 90][i % 3]);
  const soft = im(each(100, () => 200), { ColorSpace: 'DeviceGray' });
  const pictures_ = {
    stencil: im(each(20, () => 0), { ImageMask: true, BitsPerComponent: 1 }),
    soft: im(rgb, { ColorSpace: 'DeviceRGB', SMask: soft }),
    keyed: im(rgb, { ColorSpace: 'DeviceRGB', Mask: [250, 255, 250, 255, 250, 255] }),
    indexed: im(each(50, () => 0x12), { ColorSpace: ['Indexed', 'DeviceRGB', 2, ctx.obj(Uint8Array.from([0, 0, 0, 250, 200, 0, 0, 120, 250]))], BitsPerComponent: 4 }),
    inverted: im(each(100, () => 60), { ColorSpace: 'DeviceGray', Decode: [1, 0] }),
    cmyk: im(each(400, (i) => [0, 200, 200, 0][i % 4]), { ColorSpace: 'DeviceCMYK' }),
  };
  // One lies in a form that is drawn turned by a quarter.
  const form = ctx.register(ctx.flateStream('q 50 0 0 50 0 0 cm /X Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 50, 50], Matrix: [0, 1, -1, 0, 50, 0], Resources: { XObject: { X: im(rgb, { ColorSpace: 'DeviceRGB' }) } } }));
  const p = doc.addPage([420, 220]);
  p.node.set(PDFName.of('Resources'), ctx.obj({ XObject: { ...pictures_, form } }));
  const names = [...Object.keys(pictures_), 'inline', 'form'];
  let content = '1 0 0 rg\n';
  names.forEach((name, k) => {
    const x = 10 + k * 50;
    if (name === 'inline') content += `q 50 0 0 50 ${x} 100 cm BI /W 10 /H 10 /CS /RGB /BPC 8 /F /AHx ID ${'3C5AB4'.repeat(100)}> EI Q\n`;
    else if (name === 'form') content += `q 1 0 0 1 ${x} 100 cm /form Do Q\n`;
    else content += `q 50 0 0 50 ${x} 100 cm /${name} Do Q\n`;
  });
  p.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(content)));
  const file = path.join(OUT, 'many-kinds.pdf');
  fs.writeFileSync(file, await doc.save());
  return { file, names };
}

test('pictures of every kind lose what is blacked out: stencils, soft masks, palettes, CMYK, inline, inside forms', { skip }, async () => {
  const { page } = ctx;
  const { file, names } = await manyKinds();
  const was = drawn(file);
  await openDoc(page, file);
  // A band across the row; the pictures are 100 to 150 points above the bottom of the page.
  await redact(page, [6, 88, 414, 104]);
  // The black box is taken away, as anybody can do with the file.
  await page.evaluate(() => window.__app.activeDoc.session.update('look', (s) => (s.pages[0].objects = [])));
  const is = drawn(await download(page));
  names.forEach((name, k) => {
    const x = 35 + k * 50;
    assert.notDeepEqual(was(x, 96), [255, 255, 255], `${name}: there was something`);
    // A stencil paints nothing there any more, everything else is black.
    assert.deepEqual(is(x, 96), name === 'stencil' ? [255, 255, 255] : [0, 0, 0], name);
    // (CMYK is written back as RGB, the way pdf.js shows it: poppler mixes the inks a little differently)
    for (const y of [75, 80, 112, 116]) assert.ok(near(is(x, y), was(x, y), name === 'cmyk' ? 30 : 4), `${name} at ${y}: ${was(x, y)} -> ${is(x, y)}`);
  });
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a picture that was moved first is blacked out where it is now', { skip }, async () => {
  const { page } = ctx;
  const doc = await PDFDocument.create();
  const p = doc.addPage([420, 220]);
  const data = Uint8Array.from({ length: 100 * 100 * 3 }, (_, i) => [40, 160, 90][i % 3]);
  p.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Im0: doc.context.register(doc.context.flateStream(data, { Type: 'XObject', Subtype: 'Image', Width: 100, Height: 100, BitsPerComponent: 8, ColorSpace: 'DeviceRGB' })) } }));
  p.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream('q 100 0 0 100 20 60 cm /Im0 Do Q')));
  const file = path.join(OUT, 'moved.pdf');
  fs.writeFileSync(file, await doc.save());
  await openDoc(page, file);
  // 200 points to the right.
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.session.updatePage(d.session.state.pages[0].uid, 'moveImage', (q) => q.imageEdits.push({ path: [2], action: 'transform', matrix: [1, 0, 0, 1, 200, 0] }));
  });
  await redact(page, [210, 100, 350, 120]);
  await page.evaluate(() => window.__app.activeDoc.session.update('look', (s) => (s.pages[0].objects = [])));
  const is = drawn(await download(page));
  assert.deepEqual(is(70, 80), [255, 255, 255], 'not where it was');
  assert.deepEqual(is(270, 80), [40, 160, 90], 'the picture is where it was moved');
  assert.deepEqual(is(270, 110), [0, 0, 0]);
  assert.deepEqual(is(270, 130), [40, 160, 90]);
});

test('a picture whose pixels cannot be read: the user is told at once and no file is handed over', async () => {
  const { page } = ctx;
  // The data of the picture is damaged beyond reading.
  const raw = Buffer.from(fs.readFileSync(path.join(SCANS, 'scan-jpx.pdf')));
  const start = raw.indexOf('/JPXDecode');
  const from = raw.indexOf('stream\n', start) + 7;
  raw.fill(0x41, from, raw.indexOf('\nendstream', from));
  const file = path.join(OUT, 'damaged-scan.pdf');
  fs.writeFileSync(file, raw);
  await openDoc(page, file);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove()));
  await redact(page, LINE);
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((e) => /Không xóa được phần ảnh.*trang 1/.test(e.textContent)), null, { timeout: 15000 });
  const pages = await quota(page);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove()));
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast, .modal')].some((e) => /Không xóa được phần ảnh.*trang 1/.test(e.textContent)), null, { timeout: 15000 });
  assert.equal(downloadCount(ctx, 'damaged-scan.pdf'), 0);
  assert.equal(await quota(page), pages, 'nothing is charged');
  await page.evaluate(() => document.querySelectorAll('.modal .btn').forEach((b) => b.click()));
  // Undone, the file can be had again.
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => !window.__app.activeDoc.session.state.pages[0].removals?.length);
  await download(page);
});
