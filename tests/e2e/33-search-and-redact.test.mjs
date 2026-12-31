// "Search and redact" is the way to take a name out of a document. The marks
// have to stand on the letters themselves (pdf.js only tells where a line
// starts and how long it is), and what lies over the text goes with it:
// links, notes with their answers, fields, text the user typed. None of it is
// part of the page, it all stayed in the file under the black box.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';
import { buildPdf } from '../../src/core/builder.js';
import { launchApp, closeBrowser, openDoc, appErrors, downloadCount, waitNewDownload, waitToast, clearToasts, ACTIVE, OUT } from './launch.mjs';
import { hasPoppler, pdfText } from '../unit/helpers.mjs';
import { assetStore, leftIn, nodeFontRegistry } from '../unit/node-env.mjs';

const skip = !hasPoppler() && 'poppler not installed';
const NAME = 'Nguyễn Văn Kín';
const LINE = `Kính gửi: ông ${NAME}, WIMMWAM lilit, trưởng phòng Kế hoạch, số 0912 345 678.`;
// (not in OUT itself: that is where the downloads go)
const FILE = path.join(OUT, '33-source', '33-search-and-redact.pdf');
const SIZE = 11;
let ctx;
let nameAt; // where the name really is: [x0, x1]

before(async () => {
  const registry = nodeFontRegistry();
  const { measure } = await registry.getShaper('Liberation Serif', false, false, '');
  const start = 50 + measure('Kính gửi: ông ') * SIZE;
  nameAt = [start, start + measure(NAME) * SIZE];

  const blank = await PDFDocument.create();
  blank.addPage([595, 842]);
  const text = (t, y) => ({ id: `t${y}`, type: 'text', rect: [50, y, 545, y + 16], rot: 0, text: t, size: SIZE, font: { family: 'Liberation Serif' }, color: [0, 0, 0], align: 'left', wrap: true });
  const { bytes } = await buildPdf({
    registry,
    assets: assetStore(),
    sources: { a: { bytes: await blank.save() } },
    baseId: 'a',
    pages: [{ uid: 'p', src: { doc: 'a', index: 0 }, rotate: 0, objects: [text(LINE, 700), text('Dòng này không có gì phải giấu.', 660)], removals: [], imageEdits: [], annotEdits: {} }],
  });
  const doc = await PDFDocument.load(bytes);
  const ctxt = doc.context;
  const page = doc.getPage(0);
  const annot = (rect, more) => ctxt.register(ctxt.obj({ Type: 'Annot', Rect: rect, F: 4, ...more }));
  const str = (s) => PDFString.of(s);
  const link = (rect, uri) => annot(rect, { Subtype: 'Link', Border: [0, 0, 0], A: { S: 'URI', URI: str(uri) } });
  const [x0, x1] = nameAt;
  const note = annot([x1 - 4, 706, x1 + 14, 724], { Subtype: 'Text', Contents: str('SECRETNOTE') });
  const answer = annot([0, 0, 0, 0], { Subtype: 'Text', Contents: str('SECRETANSWER'), IRT: note, F: 2 });
  const field = annot([x0, 698, x0 + 40, 712], { Subtype: 'Widget', FT: 'Tx', T: str('who'), V: str('SECRETVALUE'), DA: str('/Helv 9 Tf 0 g') });
  // (written into the list itself, the way jsPDF writes its links)
  const own = (rect, uri) => ctxt.lookup(link(rect, uri));
  page.node.set(
    PDFName.of('Annots'),
    ctxt.obj([own([x0 + 2, 701, x1, 713], 'https://example.com/SECRETDIRECT'), own([300, 658, 400, 674], 'https://example.com/KEPTDIRECT'), link([x0, 700, x1, 714], 'https://example.com/SECRETLINK'), note, answer, field, link([50, 658, 200, 674], 'https://example.com/KEPTLINK'), annot([400, 600, 418, 618], { Subtype: 'Text', Contents: str('KEPTNOTE') })]),
  );
  doc.catalog.set(PDFName.of('AcroForm'), ctxt.obj({ Fields: [field] }));
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, await doc.save());
  ctx = await launchApp({ env: { FREE_PAGES: '100' } });
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

const state = (page) =>
  page.evaluate(() => {
    const [p] = window.__app.activeDoc.session.state.pages;
    return { marks: p.objects.filter((o) => o.type === 'redact').map((o) => o.rect), texts: p.objects.filter((o) => o.type === 'text').map((o) => o.text), deleted: Object.values(p.annotEdits).filter((e) => e.deleted).length };
  });
const notes = (page) => page.$$eval(`${ACTIVE} .page [data-annot], ${ACTIVE} .page .annotationLayer section`, (els) => els.length);

test('a name is searched, marked and redacted with everything that lies over it', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, FILE);
  // The same name once more, typed by the user, with words before and after it.
  await page.click('.rb-btn[data-cmd="addText"]:not([disabled])');
  const box = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  await page.mouse.click(box.x + 60, box.y + 330);
  await page.keyboard.type(`Người ký: ${NAME} (đã ký)`);
  await page.click('.rb-btn[data-cmd="select"]');
  await page.waitForFunction((n) => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'text' && o.text.includes(n)), NAME);

  await page.keyboard.press('Control+f');
  await page.fill(`${ACTIVE} .search-box input[type=search]`, NAME);
  await page.waitForFunction((sel) => /\b2\b/.test(document.querySelector(sel)?.textContent || ''), `${ACTIVE} .search-status`, { timeout: 10000 });
  // What is found is shown where it stands, not about there.
  const scale = box.width / 595;
  await page.waitForFunction(
    ([sel, x0, x1]) => {
      const hits = [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top);
      return hits.length === 2 && Math.abs(hits[0].left - x0) < 1.5 && Math.abs(hits[0].right - x1) < 1.5;
    },
    [`${ACTIVE} .page .search-hit`, box.x + nameAt[0] * scale, box.x + nameAt[1] * scale],
    { timeout: 10000 },
  );

  const shown = await notes(page);
  await page.click(`${ACTIVE} .search-box .btn.redact-results`);
  await waitToast(page);
  const marked = await state(page);
  assert.equal(marked.marks.length, 2);
  await clearToasts(page);
  await page.click('.ribbon-tab[data-rtab="protect"]');
  await page.click('.rb-btn[data-cmd="applyRedact"]');
  await page.click('.modal .btn.danger');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].removals?.length === 2 && !document.querySelector('.modal'));
  // (two links, note, its answer and the field)
  assert.equal((await state(page)).deleted, 5);
  await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length < n, [`${ACTIVE} .page [data-annot], ${ACTIVE} .page .annotationLayer section`, shown]);

  // What is covered is not found again.
  await page.fill(`${ACTIVE} .search-box input[type=search]`, '');
  await page.fill(`${ACTIVE} .search-box input[type=search]`, NAME);
  await page.waitForFunction(([sel, n]) => document.querySelector(sel).textContent && document.querySelectorAll(n).length === 0, [`${ACTIVE} .search-status`, `${ACTIVE} .page .search-hit`]);

  const name = path.basename(FILE);
  const had = downloadCount(ctx, name);
  await page.keyboard.press('Control+s');
  const bytes = fs.readFileSync(await waitNewDownload(ctx, name, had));
  const text = pdfText(bytes).normalize('NFC');
  const words = text.split(/\s+/).filter(Boolean).sort();
  const expected = 'Kính gửi: ông , WIMMWAM lilit, trưởng phòng Kế hoạch, số 0912 345 678. Dòng này không có gì phải giấu. Người ký: (đã ký)';
  assert.deepEqual(words, expected.split(' ').sort());
  assert.deepEqual(await leftIn(bytes, ['SECRETNOTE', 'SECRETANSWER', 'SECRETVALUE', 'SECRETLINK', 'SECRETDIRECT', 'KEPTLINK', 'KEPTDIRECT', 'KEPTNOTE']), ['KEPTDIRECT', 'KEPTLINK', 'KEPTNOTE']);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('until the file is handed over, undo brings all of it back', async () => {
  const { page } = ctx;
  // (a file that is open already is not opened again)
  const copy = path.join(path.dirname(FILE), '33-undo.pdf');
  fs.copyFileSync(FILE, copy);
  await openDoc(page, copy);
  const shown = await notes(page);
  await page.keyboard.press('Control+f');
  await page.fill(`${ACTIVE} .search-box input[type=search]`, NAME);
  await page.waitForFunction((sel) => document.querySelectorAll(sel).length === 1, `${ACTIVE} .page .search-hit`);
  await page.click(`${ACTIVE} .search-box .btn.redact-results`);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'redact'));
  await page.click('.rb-btn[data-cmd="applyRedact"]');
  await page.click('.modal .btn.danger');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].removals?.length === 1);
  assert.equal((await state(page)).deleted, 5);
  await page.click(`${ACTIVE} .viewer`, { position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => !window.__app.activeDoc.session.state.pages[0].removals?.length);
  assert.equal((await state(page)).deleted, 0);
  await page.waitForFunction(([sel, n]) => document.querySelectorAll(sel).length === n, [`${ACTIVE} .page [data-annot], ${ACTIVE} .page .annotationLayer section`, shown]);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a line that was rewritten and then redacted in part does not bring the old line back', { skip }, async () => {
  const { page } = ctx;
  const copy = path.join(path.dirname(FILE), '33-rewritten.pdf');
  fs.copyFileSync(FILE, copy);
  await openDoc(page, copy);
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await page.waitForSelector(`${ACTIVE} .edit-block`, { state: 'attached' });
  const box = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  const scale = box.width / 595;
  await page.mouse.click(box.x + 90 * scale, box.y + (842 - 668) * scale, { delay: 80 });
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Mã hồ sơ MATMA99 đã duyệt.');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'text' && o.text.includes('MATMA99')));
  await page.keyboard.press('Control+f');
  await page.fill(`${ACTIVE} .search-box input[type=search]`, 'MATMA99');
  await page.waitForFunction((sel) => document.querySelectorAll(sel).length === 1, `${ACTIVE} .page .search-hit`);
  await page.click(`${ACTIVE} .search-box .btn.redact-results`);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'redact'));
  await page.click('.ribbon-tab[data-rtab="protect"]');
  await page.click('.rb-btn[data-cmd="applyRedact"]');
  await page.click('.modal .btn.danger');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].removals?.some((r) => r.kind === 'redact'));
  const had = downloadCount(ctx, path.basename(copy));
  await page.keyboard.press('Control+s');
  const text = pdfText(fs.readFileSync(await waitNewDownload(ctx, path.basename(copy), had))).normalize('NFC');
  for (const gone of ['MATMA99', 'không có gì', 'giấu']) assert.ok(!text.includes(gone), `${gone}: ${text}`);
  for (const kept of ['Mã hồ sơ', 'đã duyệt.', 'WIMMWAM']) assert.ok(text.includes(kept), `${kept}: ${text}`);
  assert.deepEqual(appErrors(ctx.logs), []);
});
