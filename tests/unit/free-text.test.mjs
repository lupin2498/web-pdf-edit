// A text box that is already in the file is drawn by an appearance of its own.
// Another text for it means a new box: these are the boxes the editor makes of
// what a file says, its own files and those of other programs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFString } from '@cantoo/pdf-lib';
import { freeTextObject } from '../../src/core/annotations.js';
import { refToString } from '../../src/core/pdf-objects.js';
import { pdfText } from './helpers.mjs';
import { leftIn } from './node-env.mjs';
import { N, build, entry } from './redact-env.mjs';

const at = { created: '2026-01-02T03:04:05.000Z', modified: '2026-01-02T03:04:05.000Z' };
const ownBox = {
  id: 'o1', type: 'freetext', wrap: true, rect: [50, 300, 250, 340], text: 'OLDWORDS here\nsecond line', font: { family: 'Carlito', bold: true, italic: false },
  size: 14, color: [1, 0, 0], border: [0, 0, 1], fill: [1, 1, 0.8], borderWidth: 2, align: 'center', rot: 0, lineHeight: 1.3, padding: 6, opacity: 0.5, author: 'Me', ...at,
};

const blank = async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]);
  return doc;
};
const firstId = (doc) => refToString(doc.getPage(0).node.Annots().get(0));

test('a box made here is read back as it was made', async () => {
  const { bytes } = await build(await blank(), [entry(0, { objects: [ownBox] })]);
  const doc = await PDFDocument.load(bytes);
  const box = freeTextObject(doc.context, doc.getPage(0), 0, firstId(doc), undefined);
  assert.equal(box.text, ownBox.text);
  for (const key of ['type', 'size', 'color', 'border', 'fill', 'borderWidth', 'align', 'rot', 'lineHeight', 'padding', 'opacity', 'author']) assert.deepEqual(box[key], ownBox[key], key);
  assert.deepEqual(box.font, ownBox.font);
  box.rect.forEach((v, k) => assert.ok(Math.abs(v - ownBox.rect[k]) < 2, `${box.rect}`));
  // Moved and given other words, but not downloaded yet.
  const moved = freeTextObject(doc.context, doc.getPage(0), 0, firstId(doc), { dx: 10, dy: -20, contents: 'NEW' });
  assert.equal(moved.text, 'NEW');
  assert.deepEqual(moved.rect, [box.rect[0] + 10, box.rect[1] - 20, box.rect[2] + 10, box.rect[3] - 20]);
});

test('written anew, the old words are neither on the page nor in the file', async () => {
  const { bytes } = await build(await blank(), [entry(0, { objects: [ownBox] })]);
  const doc = await PDFDocument.load(bytes);
  const id = firstId(doc);
  const { pdfFont, ...box } = freeTextObject(doc.context, doc.getPage(0), 0, id, undefined);
  const out = await build(doc, [entry(0, { objects: [{ ...box, id: 'o2', ...at, text: 'NEWWORDS' }], annotEdits: { [id]: { deleted: true } } })]);
  assert.deepEqual(await leftIn(out.bytes, ['OLDWORDS', 'NEWWORDS']), ['NEWWORDS']);
  assert.match(pdfText(out.bytes), /NEWWORDS/);
  assert.doesNotMatch(pdfText(out.bytes), /OLDWORDS/);
});

test('a comment that was changed is not kept in what the editor notes about it', async () => {
  const note = { id: 'n1', type: 'note', rect: [100, 300, 120, 320], contents: 'OLDWORDS', color: [1, 1, 0], ...at, author: 'Me' };
  const { bytes } = await build(await blank(), [entry(0, { objects: [note] })]);
  assert.deepEqual(await leftIn(bytes, ['OLDWORDS']), ['OLDWORDS']);
  const doc = await PDFDocument.load(bytes);
  const out = await build(doc, [entry(0, { annotEdits: { [firstId(doc)]: { contents: 'NEWWORDS' } } })]);
  assert.deepEqual(await leftIn(out.bytes, ['OLDWORDS', 'NEWWORDS']), ['NEWWORDS']);
});

// `extra`: entries of the annotation; returns what the editor makes of it.
async function foreign(extra, subtype = 'FreeText') {
  const doc = await blank();
  const ref = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: subtype, Rect: [10, 20, 110, 60], Contents: PDFString.of('Words'), ...extra }));
  doc.getPage(0).node.set(N('Annots'), doc.context.obj([ref]));
  return freeTextObject(doc.context, doc.getPage(0), 0, refToString(ref), undefined);
}

test('a box of another program: font, size, colours and turn as its entries say', async () => {
  const a = await foreign({ DA: PDFString.of('0 0 1 rg /HeBo 11.5 Tf'), Q: 2, C: [1, 1, 0], BS: { W: 0 } });
  assert.deepEqual([a.pdfFont, a.size, a.color, a.align, a.fill, a.border], ['HeBo', 11.5, [0, 0, 1], 'right', [1, 1, 0], undefined]);
  assert.deepEqual(a.font, { bold: true, italic: false });
  assert.deepEqual(a.rect, [10, 20, 110, 60]);
  const b = await foreign({ DA: PDFString.of('/TiIt 0 Tf 0.5 g'), C: [1, 0, 0], IC: [1, 1, 1], BS: { W: 3 }, Rotate: 90, CA: 0.4 });
  assert.deepEqual([b.pdfFont, b.size, b.color, b.fill, b.border, b.borderWidth, b.rot, b.opacity], ['TiIt', 12, [0.5, 0.5, 0.5], [1, 1, 1], [1, 0, 0], 3, 90, 0.4]);
  assert.equal(b.font.italic, true);
  const c = await foreign({ DA: PDFString.of('0 1 1 0 k /Helv 9 Tf') });
  assert.deepEqual([c.color, c.size, c.fill], [[1, 0, 0], 9, undefined]);
  // Nothing said at all, and nonsense.
  assert.deepEqual([(await foreign({})).size, (await foreign({ DA: PDFString.of('x y Tf rg') })).size], [12, 12]);
  assert.equal(await foreign({}, 'Square'), null);
});

test('what a file claims about a box is taken only where it has the right form', async () => {
  const claim = (v) => foreign({ PDFEditData: PDFString.of(JSON.stringify(v)) });
  const odd = await claim({ type: 'freetext', size: '1e9', color: ['red', 1, 1], fill: 'x', border: [9, -1, 0.5], align: 'zigzag', rot: 45, font: 7, lineHeight: 900, padding: -5, borderWidth: 1e6, opacity: 7, text: 'Other', rect: [0, 0, 1, 1], uid: 'x', type2: 1 });
  assert.deepEqual([odd.size, odd.color, odd.fill, odd.border, odd.align, odd.rot, odd.padding, odd.borderWidth, odd.opacity], [12, [0, 0, 0], undefined, [1, 0, 0.5], 'left', 0, 4, 1, 1]);
  assert.deepEqual([odd.text, odd.rect, odd.lineHeight, 'uid' in odd, 'type2' in odd], ['Words', [10, 20, 110, 60], undefined, false, false]);
  assert.deepEqual(odd.font, { family: '', bold: false, italic: false });
  for (const v of [null, 1, 'x', { type: 'square' }]) assert.equal((await claim(v)).text, 'Words');
});
