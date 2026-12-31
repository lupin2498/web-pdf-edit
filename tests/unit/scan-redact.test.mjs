// Changed lines of a scanned page and redactions on the same page: the order
// of the removals is the order in which things happened to the picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from '@cantoo/pdf-lib';
import { redactionMarks } from '../../src/core/annotations.js';
import { buildPdf } from '../../src/core/builder.js';
import { N, build, entry, picture, redaction } from './redact-env.mjs';
import { nodeFontRegistry, assetStore } from './node-env.mjs';

globalThis.__FONT_BASE__ = '/fonts/'; // (the build puts it in)
globalThis.document = { baseURI: 'http://localhost/app/' };
const { scanRecords, removalsBelow, redactLines, coveredRects, linesOf } = await import('../../src/renderer/js/scan/scan-edit.js');

const line = (base, words = ['mot', 'hai', 'ba']) => ({
  rot: 0, base, slope: 0, em: 10, left: 50, right: 50 + words.length * 30, limit: 300,
  words: words.map((t, k) => ({ t, u0: 50 + k * 30, u1: 75 + k * 30, top: 7, bottom: 0, conf: 95 })),
});
// For the picture a line is less: where its words are and how far its ink may reach.
const inkOf = (l) => ({ rot: l.rot, base: l.base, slope: l.slope, em: l.em, above: 12, below: 12, rules: [], words: l.words.map((w) => [w.u0, w.u1]) });
const record = (id, base) => ({ id, kind: 'scan', line: inkOf(line(base)), source: line(base), erase: [1], move: [], cut: [], regions: [[80, base - 3, 105, base + 10]], order: [['w', 0], ['p', 0], ['w', 2]], whole: false, extent: [50, 140] });
const typed = (record, rect) => ({ id: `o-${record}`, type: 'text', text: 'HAI', rect, fromScan: record, piece: 0 });

test('a redaction on a changed line closes it; a line somewhere else can still be changed', () => {
  const page = { removals: [record('a', 700), record('b', 500)], objects: [typed('a', [80, 697, 110, 710]), typed('b', [80, 497, 110, 510])] };
  const mark = redaction([82, 698, 100, 708]);
  redactLines(page, [mark]);
  assert.deepEqual(page.removals.map((r) => r.id), ['a', mark.id, 'b']);
  assert.deepEqual(scanRecords(page).map((r) => r.id), ['b']);
  assert.deepEqual(removalsBelow(page).map((r) => r.id), ['a', mark.id]);
  // The word that was typed is a text of its own now, and not read again as part of the picture.
  assert.deepEqual(page.objects.map((o) => [o.fromScan, o.piece]), [[undefined, undefined], ['b', 0]]);
  assert.deepEqual(coveredRects(page), [[80, 697, 110, 710], mark.region]);
  // Only the line that is still open is described by its record.
  assert.deepEqual(linesOf(page, [line(700), line(500)]).map((l) => l.record?.id), ['b', undefined]);
});

test('a redaction beside every changed line closes none', () => {
  const page = { removals: [record('a', 700)], objects: [] };
  redactLines(page, [redaction([50, 100, 100, 120])]);
  assert.deepEqual(scanRecords(page).map((r) => r.id), ['a']);
  redactLines(page, [redaction([200, 702, 210, 706])]); // (where the line may grow)
  assert.deepEqual(scanRecords(page), []);
});

test('the picture is told which redactions were there before a line was changed', async () => {
  const doc = await PDFDocument.create();
  const p = doc.addPage([400, 400]);
  p.node.set(N('Resources'), doc.context.obj({ XObject: { Im: picture(doc.context, 'OLD') } }));
  p.node.set(N('Contents'), doc.context.register(doc.context.stream('400 0 0 400 0 0 cm /Im Do')));
  const [first, second] = [redaction([10, 10, 60, 30]), redaction([200, 300, 260, 320])];
  let asked = null;
  const imageReplacer = async (base, image, change) => {
    asked = change;
    return picture(base.context, 'NEW');
  };
  await buildPdf({
    registry: nodeFontRegistry(), assets: assetStore(), sources: { a: { bytes: await doc.save({ useObjectStreams: false }) } }, baseId: 'a', imageReplacer,
    pages: [entry(0, { removals: [record('a', 100), first, record('b', 200), second, record('c', 300)] })],
  });
  assert.deepEqual(asked.scan.map((s) => s.after), [[], [first.region], [first.region, second.region]]);
  assert.equal(asked.redact.length, 2);
});

test('redaction marks that are in the file are found, wherever they are written', async () => {
  const doc = await PDFDocument.create();
  const p = doc.addPage([400, 400]);
  const { context } = doc;
  const own = context.register(context.obj({ Type: 'Annot', Subtype: 'Redact', Rect: [10, 10, 100, 50], QuadPoints: [10, 50, 100, 50, 10, 40, 100, 40, 10, 20, 60, 20, 10, 10, 60, 10], IC: [1, 0, 0] }));
  p.node.set(N('Annots'), context.obj([own, { Type: 'Annot', Subtype: 'Redact', Rect: [200, 200, 220, 230] }, { Type: 'Annot', Subtype: 'Text', Rect: [1, 1, 20, 20] }]));
  const marks = redactionMarks(context, p, 0, {});
  assert.deepEqual(marks.map((m) => m.rects), [[[10, 40, 100, 50], [10, 10, 60, 20]], [[200, 200, 220, 230]]]);
  assert.deepEqual(marks.map((m) => m.fill), [[1, 0, 0], [0, 0, 0]]);
  // One was moved, the other deleted.
  const [a, b] = marks.map((m) => m.id);
  assert.deepEqual(redactionMarks(context, p, 0, { [a]: { dx: 5, dy: -5 }, [b]: { deleted: true } }).map((m) => m.rects), [[[15, 35, 105, 45], [15, 5, 65, 15]]]);
  // What they are called is what the builder takes them away by.
  const out = await PDFDocument.load((await build(doc, [entry(0, { annotEdits: { [a]: { deleted: true }, [b]: { deleted: true } } })])).bytes);
  assert.equal(out.getPages()[0].node.Annots().size(), 1);
});
