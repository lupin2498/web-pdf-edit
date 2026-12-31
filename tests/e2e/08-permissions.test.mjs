import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, OUT, queueDialog, waitToast, waitDownload, appErrors, openDoc, clearToasts } from './launch.mjs';
import { hasPoppler } from '../unit/helpers.mjs';

const ACTIVE = '.doc-view:not(.hidden)';

async function protectedPdf(file, permissions) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([595, 842]).drawText('Protected document', { x: 60, y: 780, size: 18, font });
  await doc.encrypt({ userPassword: '', ownerPassword: 'owner-pw', permissions: { printing: true, modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true, ...permissions } });
  fs.writeFileSync(file, await doc.save());
  return file;
}

let ctx;
let noPrint;
let noModify;
before(async () => {
  noPrint = await protectedPdf(path.join(OUT, '08-no-print.pdf'), { printing: false });
  noModify = await protectedPdf(path.join(OUT, '08-no-modify.pdf'), { modifying: false });
  ctx = await launchApp({ files: [noPrint] });
  await ctx.page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 20000 });
});
after(async () => {
  await ctx?.app.close();
  await closeBrowser();
});

test('saving keeps the permission restrictions of the original', { skip: !hasPoppler() && 'poppler not installed' }, async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.session.rotatePages([d.session.state.pages[0].uid], 90);
  });
  const out = path.join(OUT, '08-no-print-saved.pdf');
  fs.rmSync(out, { force: true });
  await queueDialog(page, out);
  await page.keyboard.press('Control+Shift+S');
  await waitToast(page, /08-no-print-saved/);
  await waitDownload(ctx, out);
  const info = execFileSync('pdfinfo', [out], { encoding: 'utf8' });
  assert.match(info, /Encrypted:\s+yes \(print:no/);
});

test('a document that forbids changes opens read-only until unlocked', async () => {
  const { page } = ctx;
  await queueDialog(page, [noModify]);
  await page.keyboard.press('Control+o');
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === '08-no-modify.pdf', null, { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.__app.activeDoc.isReadOnly()), true);
  await page.click(`${ACTIVE} .banner .btn, ${ACTIVE} .doc-banner .btn`);
  await page.waitForSelector('.modal input[type=password]');
  await page.fill('.modal input[type=password]', 'owner-pw');
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => !window.__app.activeDoc.isReadOnly(), null, { timeout: 5000 });
});

test('the comments panel leaves a document alone that forbids changes, and says so', async () => {
  const { page } = ctx;
  const file = path.join(OUT, '08-note.pdf');
  const doc = await PDFDocument.create();
  const note = doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [80, 700, 100, 720], Contents: PDFString.of('Remark of the author'), NM: PDFString.of('n1'), F: 4 });
  doc.addPage([595, 842]).node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(note)]));
  await doc.encrypt({ userPassword: '', ownerPassword: 'owner-pw', permissions: { printing: 'highResolution', modifying: false, annotating: false } });
  fs.writeFileSync(file, await doc.save());
  await openDoc(page, file);
  assert.equal(await page.evaluate(() => window.__app.activeDoc.isReadOnly()), true);
  await page.click('.ribbon-tab[data-rtab="comment"]');
  await page.click('.rb-btn[data-cmd="commentsPanel"]');
  const card = page.locator('.comment-item', { hasText: 'Remark of the author' });
  for (const n of [0, 1]) {
    await clearToasts(page);
    await card.click({ button: 'right' });
    await page.locator('.menu-item').nth(n).click();
    await page.waitForSelector('.toast.error:has-text("hạn chế chỉnh sửa")', { timeout: 5000 });
    assert.equal(await page.$('.modal'), null, 'no dialog opens');
  }
  assert.equal(await card.count(), 1);
  assert.deepEqual(await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].annotEdits || {}), {});
});

test('no errors were logged', () => {
  assert.deepEqual(appErrors(ctx.logs), []);
});
