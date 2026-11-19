// Image files as users have them: phone photos that store their rotation in
// EXIF, and browsers without OffscreenCanvas (Safari before 16.4, Firefox
// before 105).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, OUT, ROOT, ACTIVE, queueDialog, openDoc, downloadCount, waitNewDownload, unzipDownload, clearToasts, appErrors } from './launch.mjs';
import { hasPoppler } from '../unit/helpers.mjs';

const PHOTO = path.join(OUT, '15-photo-exif6.jpg');
let server;
let ctx;
before(async () => {
  await ensureFixtures();
  server = await startServer({ FREE_PAGES: '1000' });
  ctx = await launchApp({ server });
  // A 400x200 JPEG, left half red, right half blue, tagged "rotate 90°
  // clockwise" (EXIF orientation 6) as phones do: shown upright it is 200x400,
  // red on top and blue below.
  const bytes = await ctx.page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 200;
    const g = c.getContext('2d');
    g.fillStyle = '#ff0000';
    g.fillRect(0, 0, 200, 200);
    g.fillStyle = '#0000ff';
    g.fillRect(200, 0, 200, 200);
    const jpg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95))).arrayBuffer());
    const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0];
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
    return [...jpg.subarray(0, 2), ...app1, ...jpg.subarray(2)];
  });
  fs.writeFileSync(PHOTO, Buffer.from(bytes));
});
after(async () => {
  await ctx?.close();
  await server?.close();
  await closeBrowser();
});

/** Renders page 1 of a PDF and returns a function giving the colour at (x, y) in 0..1 coordinates. */
function rendered(file) {
  const prefix = file.replace(/\.pdf$/, '');
  execFileSync('pdftoppm', ['-r', '36', '-singlefile', file, prefix]);
  const ppm = fs.readFileSync(`${prefix}.ppm`);
  const m = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.toString('latin1', 0, 40));
  const [w, h, off] = [Number(m[1]), Number(m[2]), m[0].length];
  return (x, y) => {
    const o = off + (Math.min(h - 1, Math.round(y * h)) * w + Math.min(w - 1, Math.round(x * w))) * 3;
    return [ppm[o], ppm[o + 1], ppm[o + 2]];
  };
}
// The first page of the document on screen (other tabs stay in the page, hidden).
const pageBox = async (page) => (await page.$(`${ACTIVE} .page`)).boundingBox();
const isRed = ([r, g, b]) => r > 180 && g < 80 && b < 80;
const isBlue = ([r, g, b]) => b > 180 && r < 80 && g < 80;

test('a phone photo with EXIF rotation becomes an upright page (Images to PDF)', { skip: !hasPoppler() && 'needs pdftoppm (poppler-utils)' }, async () => {
  const { page } = ctx;
  await queueDialog(page, [PHOTO]);
  await page.click('.home-card[data-action="images"]');
  await page.waitForSelector('.modal .btn.primary');
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === '15-photo-exif6.pdf', null, { timeout: 20000 });
  const before = downloadCount(ctx, '15-photo-exif6.pdf');
  await page.click('.download-btn');
  const file = await waitNewDownload(ctx, '15-photo-exif6.pdf', before);
  const doc = await PDFDocument.load(fs.readFileSync(file));
  const { width, height } = doc.getPage(0).getSize();
  assert.ok(height > width * 1.9, `portrait page (${width}x${height})`);
  const px = rendered(file);
  assert.ok(isRed(px(0.5, 0.2)), `top is red: ${px(0.5, 0.2)}`);
  assert.ok(isBlue(px(0.5, 0.8)), `bottom is blue: ${px(0.5, 0.8)}`);
  assert.deepEqual([isRed(px(0.1, 0.25)), isRed(px(0.9, 0.25))], [true, true], 'the top half is red from left to right');
});

test('a rotated photo placed on a page stays upright in the downloaded file', { skip: !hasPoppler() && 'needs pdftoppm (poppler-utils)' }, async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  await queueDialog(page, [PHOTO]);
  await page.click('.rb-btn[data-cmd="addImage"]');
  await page.waitForTimeout(400);
  // Toasts sit at the bottom of the window: place the picture higher up.
  await clearToasts(page);
  const pb = await pageBox(page);
  await page.mouse.click(pb.x + pb.width / 2, pb.y + 250);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'image'));
  const obj = await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects.find((o) => o.type === 'image'));
  const [x0, y0, x1, y1] = obj.rect;
  assert.ok(Math.abs(y1 - y0) > Math.abs(x1 - x0) * 1.9, `placed upright (${obj.rect})`);
  const before = downloadCount(ctx, 'standard.pdf');
  await page.click('.download-btn');
  const file = await waitNewDownload(ctx, 'standard.pdf', before);
  const size = (await PDFDocument.load(fs.readFileSync(file))).getPage(0).getSize();
  const px = rendered(file);
  // Inside the placed picture: its upper part red, its lower part blue.
  const at = (fx, fy) => px((x0 + (x1 - x0) * fx) / size.width, 1 - (y0 + (y1 - y0) * fy) / size.height);
  assert.ok(isRed(at(0.5, 0.8)), `upper part red: ${at(0.5, 0.8)}`);
  assert.ok(isBlue(at(0.5, 0.2)), `lower part blue: ${at(0.5, 0.2)}`);
  assert.deepEqual([isRed(at(0.15, 0.75)), isRed(at(0.85, 0.75))], [true, true], 'the upper half is red from left to right');
});

test('a photo kept in a PDF with its EXIF rotation looks the same after compression and in HTML', { skip: !hasPoppler() && 'needs pdftoppm (poppler-utils)' }, async () => {
  // Phone apps often put photos into PDFs as they are. PDF viewers ignore
  // EXIF, so this page shows the picture as stored: red left, blue right.
  const file = path.join(OUT, '15-exif-in-pdf.pdf');
  const doc = await PDFDocument.create();
  const img = await doc.embedJpg(fs.readFileSync(PHOTO));
  doc.addPage([200, 100]).drawImage(img, { x: 0, y: 0, width: 200, height: 100 });
  fs.writeFileSync(file, await doc.save());
  const { page } = ctx;
  await openDoc(page, file);
  await page.click('.ribbon-tab[data-rtab="tools"]');
  await queueDialog(page, path.join(OUT, '15-exif-compressed.pdf'));
  await page.click('.rb-btn[data-cmd="compress"]');
  await page.selectOption('.modal select', 'high');
  await page.click('.modal .btn.primary');
  const compressed = await waitNewDownload(ctx, '15-exif-compressed.pdf', 0);
  // The picture was re-encoded at 96 dpi (or the check below proves nothing).
  const out = await PDFDocument.load(fs.readFileSync(compressed));
  const xobjects = out.getPage(0).node.Resources().lookup(PDFName.of('XObject'));
  const image = out.context.lookup(xobjects.get(xobjects.keys()[0]));
  assert.ok(image.dict.lookup(PDFName.of('Width')).asNumber() < 300, 'the picture was made smaller');
  const px = rendered(compressed);
  assert.ok(isRed(px(0.25, 0.5)), `left is red: ${px(0.25, 0.5)}`);
  assert.ok(isBlue(px(0.75, 0.5)), `right is blue: ${px(0.75, 0.5)}`);
  assert.deepEqual([isRed(px(0.25, 0.1)), isRed(px(0.25, 0.9))], [true, true], 'red from top to bottom');
  // HTML: the browser shows the picture as wide as on the page, not turned.
  await page.click('.ribbon-tab[data-rtab="convert"]');
  await queueDialog(page, path.join(OUT, '15-exif-in-pdf.html'));
  await page.click('.rb-btn[data-cmd="toHtml"]');
  const html = await waitNewDownload(ctx, '15-exif-in-pdf.html', 0);
  const view = await ctx.context.newPage();
  try {
    await view.goto(`file://${html}`);
    await view.waitForFunction(() => document.querySelector('img')?.complete);
    const [w, h] = await view.$eval('img', (i) => [i.naturalWidth, i.naturalHeight]);
    assert.deepEqual([w, h], [400, 200]);
  } finally {
    await view.close();
  }
  await page.click('.ribbon-tab[data-rtab="home"]');
});

test('a picture can be placed right where the hint toast is shown', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'unicode.pdf'));
  await clearToasts(page);
  await queueDialog(page, [path.join(ROOT, 'tests', 'fixtures', 'sample.png')]);
  await page.click('.rb-btn[data-cmd="addImage"]');
  const hint = page.locator('.toast', { hasText: /Nhấp vào trang/ });
  await hint.waitFor();
  const b = await hint.boundingBox();
  const pb = await pageBox(page);
  assert.ok(b.y > pb.y && b.y + b.height < pb.y + pb.height, 'the hint lies over the page');
  // The hint does not swallow the click: the picture is placed under it.
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'image'), null, { timeout: 5000 });
  assert.equal(await page.$eval('.toasts', (e) => e.getAttribute('aria-live')), 'polite');
});

test('without OffscreenCanvas thumbnails, images, conversion and compression still work', async () => {
  const other = await launchApp({ server });
  try {
    const { page } = other;
    await page.addInitScript(() => {
      delete window.OffscreenCanvas;
      delete globalThis.OffscreenCanvas;
    });
    await page.reload();
    await page.waitForFunction(() => window.__app && window.__app.homeTab);
    assert.equal(await page.evaluate(() => typeof OffscreenCanvas), 'undefined');
    await openDoc(page, path.join(FIXTURES, 'images.pdf'));
    // Thumbnails are drawn (not left blank).
    await page.waitForFunction(
      () => {
        const c = document.querySelector(`.doc-view:not(.hidden) .thumb canvas`);
        if (!c || !c.width) return false;
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        for (let i = 0; i < d.length; i += 4) if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) return true;
        return false;
      },
      null,
      { timeout: 20000 },
    );
    // A photo that has to be redrawn (EXIF rotation).
    await queueDialog(page, [PHOTO]);
    await page.click('.rb-btn[data-cmd="addImage"]');
    await page.waitForTimeout(400);
    await clearToasts(page);
    const pb = await pageBox(page);
    await page.mouse.click(pb.x + pb.width / 2, pb.y + 250);
    await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'image'));
    // Pages to PNG images (ZIP) and compression.
    await page.click('.ribbon-tab[data-rtab="convert"]');
    await page.click('.rb-btn[data-cmd="toImage"]');
    await page.waitForSelector('.modal .btn.primary');
    await page.click('.modal .btn.primary');
    const names = await unzipDownload(other, 'images_png.zip', path.join(OUT, '15-images'));
    assert.equal(names.length, 3);
    await page.click('.ribbon-tab[data-rtab="tools"]');
    await queueDialog(page, path.join(OUT, '15-compressed.pdf'));
    await page.click('.rb-btn[data-cmd="compress"]');
    await page.waitForSelector('.modal .btn.primary');
    await page.click('.modal .btn.primary');
    const file = await waitNewDownload(other, '15-compressed.pdf', 0);
    assert.equal((await PDFDocument.load(fs.readFileSync(file))).getPageCount(), 3);
    assert.deepEqual(appErrors(other.logs), []);
  } finally {
    await other.close();
  }
});

test('an image the browser cannot read is reported in the page language, wherever it is picked', async () => {
  const { page } = ctx;
  const broken = path.join(OUT, '15-broken.png');
  fs.writeFileSync(broken, Buffer.from('this is not really a PNG file'));
  const expectAlert = async () => {
    await page.waitForFunction(() => [...document.querySelectorAll('.modal')].some((m) => /không đọc được ảnh/.test(m.textContent)), null, { timeout: 15000 });
    const text = await page.evaluate(() => [...document.querySelectorAll('.modal')].map((m) => m.textContent).find((x) => /không đọc được ảnh/.test(x)));
    assert.doesNotMatch(text, /could not be decoded|InvalidStateError/i);
    // Close the alert (the top-most dialog).
    await page.click('.modal-backdrop >> nth=-1 >> .btn.primary');
  };
  // Images to PDF.
  await page.click('.tab-home');
  await queueDialog(page, [broken]);
  await page.click('.home-card[data-action="images"]');
  await page.waitForSelector('.modal .btn.primary');
  await page.click('.modal .btn.primary');
  await expectAlert();
  // Background image of the pages.
  await openDoc(page, path.join(FIXTURES, 'images.pdf'));
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await page.click('.rb-btn[data-cmd="background"]');
  await page.click('.menu-item >> nth=0');
  await page.waitForSelector('.modal .btn.small');
  await queueDialog(page, [broken]);
  await page.click('.modal .btn.small');
  await expectAlert();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal', { state: 'detached' });
  // Picture signature.
  await page.click('.ribbon-tab[data-rtab="comment"]');
  await page.click('.rb-btn[data-cmd="signature"]');
  await page.click('.menu-item >> nth=-1');
  await page.waitForSelector('.modal .seg button');
  await page.click('.modal .seg button >> nth=2');
  await queueDialog(page, [broken]);
  await page.click('.modal .btn.small:visible');
  await expectAlert();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal', { state: 'detached' });
  await page.click('.ribbon-tab[data-rtab="home"]');
});

test('no errors were logged', () => {
  // The unreadable test image is logged once by Images to PDF.
  assert.deepEqual(appErrors(ctx.logs).filter((l) => !/Cannot read the image/.test(l)), []);
});
