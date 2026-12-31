// What a redaction covers must be gone from the downloaded file, whatever
// happened on the page before or happens after it: lines of a scan that were
// or are typed over, marks that went through a download, a black box that is
// moved or copied.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFHexString, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { buildPdf } from '../../src/core/builder.js';
import { launchApp, closeBrowser, openDoc, appErrors, clearToasts, waitUntil, OUT } from './launch.mjs';
import { inkIn, scan, startEdit, linesShown, lines, openAt, atRest, pressBeside, download, pageEntry, added, text, picture, PX, compose } from './scan-pages.mjs';
import { hasPoppler } from '../unit/helpers.mjs';
import { assetStore, nodeFontRegistry } from '../unit/node-env.mjs';

const skip = !hasPoppler() && 'poppler not installed';
const SOURCES = path.join(OUT, '36-source'); // (not OUT itself: that is where the downloads go)
let letterBytes;
let ctx;

/** The letter under a name of its own: a file that is open already is not opened twice. */
function letter(name) {
  const file = path.join(SOURCES, name);
  fs.writeFileSync(file, letterBytes);
  return file;
}

before(async () => {
  const blank = await PDFDocument.create();
  blank.addPage([595, 842]);
  const line = (t, y) => ({ id: `t${y}`, type: 'text', rect: [50, y, 545, y + 16], rot: 0, text: t, size: 11, font: { family: 'Liberation Serif' }, color: [0, 0, 0], align: 'left', wrap: true });
  const { bytes } = await buildPdf({
    registry: nodeFontRegistry(),
    assets: assetStore(),
    sources: { a: { bytes: await blank.save() } },
    baseId: 'a',
    pages: [{ uid: 'p', src: { doc: 'a', index: 0 }, rotate: 0, objects: [line('Kính gửi SECRETONE cùng SECRETTWO phòng Kế hoạch', 700), line('Dòng SECRETTHREE ở dưới', 640)], removals: [], imageEdits: [], annotEdits: {} }],
  });
  fs.mkdirSync(SOURCES, { recursive: true });
  letterBytes = bytes;
  ctx = await launchApp({ env: { FREE_PAGES: '500' } });
  ctx.page.setDefaultTimeout(10000);
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

/** Waits for a message to the user, of any kind. */
const told = (page, re) => page.waitForFunction((src) => [...document.querySelectorAll('.toast')].some((t) => new RegExp(src).test(t.textContent)), re.source);
const toldAbout = async (page, re) => (await page.locator('.toast').allTextContents()).some((x) => re.test(x));

/** Presses "Apply redactions" and confirms. */
async function apply(page) {
  await page.click('.ribbon-tab[data-rtab="protect"]');
  await page.click(`.rb-btn[data-cmd="applyRedact"]`);
  await page.click('.modal .btn.danger');
  await page.waitForSelector('.modal', { state: 'detached' });
  // What was typed is stored first, then the marks are applied.
  await waitUntil(page, () => !window.__app.activeDoc.session.state.pages.some((p) => p.objects.some((o) => o.type === 'redact')));
}

/** Marks a rectangle of the first page for redaction, and applies it. */
async function redact(page, rect) {
  await page.evaluate((r) => {
    const { session } = window.__app.activeDoc;
    session.updatePage(session.state.pages[0].uid, 'mark', (p) => { p.objects = [...p.objects, { id: 'mark', type: 'redact', rect: r, fill: [0, 0, 0] }]; });
  }, rect);
  await apply(page);
  await startEdit(page);
  await atRest(page);
  await linesShown(page);
}

/** The place where a word of a scanned line is seen on the page, in points (a change before may have moved it). */
const wordBox = (page, find, word) =>
  page.evaluate(([f, w]) => {
    const { session, viewer } = window.__app.activeDoc;
    const { line, record } = viewer.pageViews.get(session.state.pages[0].uid).scan.lines.find((l) => l.text.includes(f));
    const k = line.words.findIndex((x) => x.t === w);
    const moved = record?.move.find(([i]) => i === k)?.[1] ?? 0;
    const u0 = line.words[k].u0 + moved;
    const u1 = line.words[k].u1 + moved;
    const v = line.base + (line.slope * (u0 + u1)) / 2;
    return [u0 - 1, v - line.em * 0.3, u1 + 1, v + line.em * 0.95];
  }, [find, word]);

/** How many pixels of the pictures of two files differ much, in a rectangle of the page. */
function changedPixels(a, b, [x0, y0, x1, y1]) {
  const [p, q] = [picture(a), picture(b)];
  assert.deepEqual([p.width, p.height], [q.width, q.height]);
  let n = 0;
  for (let y = Math.round((372 - y1) * PX); y < (372 - y0) * PX; y++) for (let x = Math.round(x0 * PX); x < x1 * PX; x++) if (Math.abs(p.at(x, y) - q.at(x, y)) > 60) n++;
  return n;
}

test('a scanned word was typed, then redacted: another change of the line does not bring it back', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('bw'));
  await startEdit(page);
  await openAt(page, 'ngày 12', '12');
  await page.keyboard.type('25');
  await pressBeside(page);
  const typed = (await pageEntry(page)).objects.find((o) => o.fromScan);
  await redact(page, typed.rect);
  const now = await pageEntry(page);
  assert.ok(!now.objects.some((o) => o.text === '25'), 'the typed word is gone from the page');
  // What is left of the line can be edited like any other.
  await openAt(page, 'năm 2024', 'tháng');
  await page.keyboard.type('Tháng');
  await pressBeside(page);
  assert.equal(added(await pageEntry(page)), 'Tháng');
  const file = await download(ctx, page);
  const said = text(file);
  assert.match(said, /Tháng/);
  assert.doesNotMatch(said, /\b(25|12)\b/);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a scanned word was redacted: words before it can grow, its ink does not come out from under the box', { skip }, async () => {
  const { page } = ctx;
  for (const [name, typedBefore] of [['color', false], ['bw', true]]) {
    const source = await compose(`36-${name}.pdf`, [{ from: name }]);
    const paper = path.join(SOURCES, `${name}.pdf`); // (the download overwrites the source)
    fs.copyFileSync(source, paper);
    await openDoc(page, source);
    await startEdit(page);
    if (typedBefore) { // (the line was changed already when the redaction comes)
      await openAt(page, 'ngày 12', '12');
      await page.keyboard.type('12'); // the same, so nothing moves yet
      await openAt(page, 'ngày 12', 'Nội,', { is: 'Nội' });
      await page.keyboard.type('Nam');
      await pressBeside(page);
    }
    const box = await wordBox(page, 'ngày 12', 'tháng');
    await redact(page, box);
    await openAt(page, typedBefore ? 'ngày 12' : 'Nội, ngày', 'ngày');
    await page.keyboard.type('ngàyy');
    await pressBeside(page);
    assert.match(added(await pageEntry(page)), /ngàyy/);
    const file = await download(ctx, page);
    // Neither the word under the box nor what follows it has moved.
    const gap = [box[2] + 0.5, box[1], box[2] + 1.4, box[3]];
    assert.equal(inkIn(picture(file), [gap[0] * PX, (372 - gap[3]) * PX, gap[2] * PX, (372 - gap[1]) * PX]), null, name);
    if (!typedBefore) assert.equal(changedPixels(file, paper, [box[2] + 1, box[1], box[2] + 80, box[3]]), 0, name);
    assert.doesNotMatch(text(file), /tháng/);
  }
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('undo of the redaction makes the changed line one line again', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, scan('jbig2'));
  await startEdit(page);
  const [old] = (await lines(page)).filter((l) => l.text.includes('ngày 12'));
  await openAt(page, 'ngày 12', '12');
  await page.keyboard.type('25');
  await pressBeside(page);
  const was = await pageEntry(page);
  await redact(page, was.objects.find((o) => o.fromScan).rect);
  await page.evaluate(() => window.__app.activeDoc.session.undo());
  assert.equal((await pageEntry(page)).removals.filter((r) => r.kind === 'redact').length, 0);
  await page.evaluate(() => window.__app.activeDoc.session.undo()); // the mark of this test
  assert.deepEqual(await pageEntry(page), was);
  await atRest(page);
  await linesShown(page);
  const line = (await lines(page)).find((l) => l.changed);
  assert.equal(line.text, old.text.replace('12', '25'));
});

test('marks that were downloaded before they were applied: the user is told, and can still apply them', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, letter('36-marked.pdf'));
  await clearToasts(page);
  await page.evaluate(() => window.__app.activeDoc.searchAndRedact('SECRETONE', {}));
  const marked = await download(ctx, page);
  await told(page, /còn 1 vùng mới đánh dấu/);
  assert.match(text(marked), /SECRETONE/); // (that is what the user is told)
  await clearToasts(page);
  await apply(page);
  await told(page, /Đã áp dụng biên tập/);
  await clearToasts(page);
  const file = await download(ctx, page);
  await told(page, /Đã tải xuống/);
  assert.equal(await toldAbout(page, /mới đánh dấu/), false);
  assert.doesNotMatch(text(file), /SECRETONE/);
  assert.match(text(file), /Kính gửi\s+cùng SECRETTWO/);
  const doc = await PDFDocument.load(fs.readFileSync(file));
  assert.equal(doc.getPage(0).node.Annots()?.size() ?? 0, 0, 'the mark is no note of the file any more');
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('a black box that is moved or copied is a mark again: what it covers then goes as well', { skip }, async () => {
  const { page } = ctx;
  await openDoc(page, letter('36-boxes.pdf'));
  await page.evaluate(() => window.__app.activeDoc.searchAndRedact('SECRETONE', {}));
  await apply(page);
  const boxes = () => page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects.map((o) => (o.redaction ? 'applied' : o.type)));
  assert.deepEqual(await boxes(), ['applied']);
  await page.click('.ribbon-tab[data-rtab="home"]');
  // Copied: Ctrl+D, then dragged onto the second name.
  await page.evaluate(() => { const d = window.__app.activeDoc; const p = d.session.state.pages[0]; d.overlay.select(p.uid, p.objects[0].id); });
  await page.keyboard.press('Control+d');
  assert.deepEqual(await boxes(), ['applied', 'redact']);
  const place = await page.evaluate(() => {
    const d = window.__app.activeDoc;
    const pv = d.viewer.pageViews.get(d.session.state.pages[0].uid);
    const r = pv.el.getBoundingClientRect();
    const o = d.session.state.pages[0].objects[1].rect;
    const k = r.width / 595;
    return { from: [r.left + ((o[0] + o[2]) / 2) * k, r.top + (842 - (o[1] + o[3]) / 2) * k], k };
  });
  // From the first line down to the third name (60 points below).
  await page.mouse.move(...place.from);
  await page.mouse.down();
  await page.mouse.move(place.from[0] - 30 * place.k, place.from[1] + 30 * place.k, { steps: 4 });
  await page.mouse.move(place.from[0] - 45 * place.k, place.from[1] + 50 * place.k, { steps: 4 });
  await page.mouse.up();
  await apply(page);
  assert.deepEqual(await boxes(), ['applied', 'applied']);
  // Moved with a key: the box that was applied is a mark again.
  await page.evaluate(() => { const d = window.__app.activeDoc; const p = d.session.state.pages[0]; d.overlay.select(p.uid, p.objects[0].id); });
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await boxes(), ['redact', 'applied']);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await boxes(), ['applied', 'applied']);
  const file = await download(ctx, page);
  assert.doesNotMatch(text(file), /SECRETONE|SECRETTHREE/);
  assert.match(text(file), /SECRETTWO/);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('scanned pages are not searched, and the user is told how many there are', { skip }, async () => {
  const { page } = ctx;
  const file = await compose('36-mixed.pdf', [{ from: 'bw' }]);
  const doc = await PDFDocument.load(fs.readFileSync(file));
  doc.addPage([595, 842]).drawText('SECRETWORD and nothing else', { x: 50, y: 700, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  fs.writeFileSync(file, await doc.save());
  await openDoc(page, file);
  await clearToasts(page);
  await page.evaluate(() => window.__app.activeDoc.searchAndRedact('SECRETWORD', {}));
  await told(page, /Có 1 trang chưa tìm được/);
  await clearToasts(page);
  await page.evaluate(() => window.__app.activeDoc.searchAndRedact('NOTTHERE', {}));
  await told(page, /Có 1 trang chưa tìm được/);
  await clearToasts(page);
  await openDoc(page, letter('36-text-only.pdf'));
  await page.evaluate(() => window.__app.activeDoc.searchAndRedact('SECRETONE', {}));
  await told(page, /Đã đánh dấu 1 vị trí/);
  assert.equal(await toldAbout(page, /chưa tìm được/), false);
  assert.deepEqual(appErrors(ctx.logs), []);
});

test('search and redact says where else the words are, and which pages could not be read', { skip }, async () => {
  const { page } = ctx;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const [one, two, three] = [1, 2, 3].map((n) => { const p = doc.addPage([595, 842]); p.drawText(`Page ${n} of the letter`, { x: 50, y: 800, size: 12, font }); return p; });
  const annot = (p, d) => p.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', F: 4, ...d })));
  one.drawText('Dear SECRETONE and SECRETTWO', { x: 50, y: 700, size: 12, font });
  // (over the word on the page: goes with it, nothing to say)
  annot(one, { Subtype: 'Link', Rect: [75, 695, 150, 715], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of('https://example.test/SECRETONE') } });
  annot(two, { Subtype: 'Link', Rect: [50, 500, 150, 520], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of('https://example.test/SECRETTWO') } });
  annot(two, { Subtype: 'Text', Rect: [300, 500, 320, 520], T: PDFHexString.fromText('SECRETTWO'), Contents: PDFHexString.fromText('Seen') });
  const form = doc.getForm();
  for (const [name, p, value] of [['who', two, 'Mrs SECRETTWO'], ['other', three, '']]) {
    const f = form.createTextField(name);
    f.setText(value);
    f.addToPage(p, { x: 50, y: 300, width: 200, height: 20, font });
  }
  doc.setTitle('Letter to SECRETTWO');
  await doc.attach(new Uint8Array([1, 2, 3]), 'about SECRETTWO.txt', { mimeType: 'text/plain' });
  const file = path.join(SOURCES, '36-beside.pdf');
  fs.writeFileSync(file, await doc.save());
  await openDoc(page, file);
  const search = async (q) => { await clearToasts(page); await page.evaluate((w) => window.__app.activeDoc.searchAndRedact(w, {}), q); return page.locator('.toast').allTextContents(); };

  assert.deepEqual(await search('SECRETONE'), ['Đã đánh dấu 1 vị trí cần biên tập.']);
  const said = await search('SECRETTWO');
  assert.equal(said.length, 2, said.join(' | '));
  assert.match(said[0], /ô biểu mẫu \(trang 2\); ghi chú \(trang 2\); địa chỉ liên kết \(trang 2\); thuộc tính tài liệu [^;]*; tên tệp đính kèm/);
  assert.match(said[1], /Đã đánh dấu 1 vị trí/);
  // What was typed into the form here and what was changed or deleted here counts, not what the file said.
  await page.evaluate(async () => {
    const { session } = window.__app.activeDoc;
    const [, second, third] = session.state.pages;
    const src = session.sources.get(second.src.doc);
    const id = (await session.getAllAnnotations(third)).find((a) => a.fieldName === 'other').id;
    src.pdf.annotationStorage.setValue(id, { value: 'for secrettwo' });
    for (const a of await session.getAllAnnotations(second)) window.__app.activeDoc.setAnnotEdit(second.uid, a.id, { deleted: true });
    session.update('meta', (s) => { s.meta = { title: 'Letter' }; });
    session.update('outline', (s) => { s.outline = [{ id: 'x', title: 'All', pageUid: null, children: [{ id: 'y', title: 'Of SecretTwo', pageUid: second.uid, children: [] }] }]; });
  });
  assert.match((await search('SECRETTWO')).join(' | '), /có ở: ô biểu mẫu \(trang 3\); dấu trang; tên tệp đính kèm\./);

  // A page whose text cannot be read: once it is said, and it is read again the next time.
  await page.evaluate(() => {
    const { session } = window.__app.activeDoc;
    const getRenderPage = session.getRenderPage.bind(session);
    let broken = true;
    session.textContents.clear();
    session.getRenderPage = async (entry) => (broken && entry === session.state.pages[1] ? { getTextContent: async () => { throw new Error('unreadable'); } } : getRenderPage(entry));
    window.mendPage = () => { broken = false; };
  });
  assert.match((await search('of the letter')).join(' | '), /Không đọc được chữ ở trang 2 nên.*Đã đánh dấu 2 vị trí/);
  await page.evaluate(() => window.mendPage());
  assert.deepEqual(await search('of the letter'), ['Đã đánh dấu 3 vị trí cần biên tập.']);
  assert.deepEqual(appErrors(ctx.logs), []);
});
