// Text search over pdf.js text content: what is found and where it is drawn
// (the same rectangles are used by "search and redact").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument } from '@cantoo/pdf-lib';
import { buildPdf } from '../../src/core/builder.js';
import { analyzePageContent } from '../../src/core/content-editor.js';
import { allTextRuns } from '../../src/core/interpreter.js';
import { exactRects, findInObject, findInPage, redactionRects } from '../../src/renderer/js/doc/search.js';
import { hasPoppler, pdfText } from './helpers.mjs';
import { assetStore, nodeFontRegistry } from './node-env.mjs';

// One text item per string, 10 units per character, starting at x = 100.
const page = (...strs) => ({
  items: strs.map((str, i) => ({ str, transform: [10, 0, 0, 10, 100, 700 - i * 20], width: str.length * 10, fontName: 'f', hasEOL: true })),
  styles: {},
});
const xs = (r) => [r[0], r[2]];

test('decomposed accents (NFD text): the right letters are found and covered', () => {
  // The item is as wide as its letters: accents take no room of their own.
  const str = 'Ông Nguyễn Văn A'.normalize('NFD');
  const p = { items: [{ str, transform: [10, 0, 0, 10, 100, 700], width: str.normalize('NFC').length * 10, fontName: 'f' }], styles: {} };
  const [m, ...more] = findInPage(p, 'nguyễn');
  assert.equal(more.length, 0);
  assert.equal(m.match.normalize('NFC'), 'Nguyễn');
  assert.equal(m.before.normalize('NFC'), 'Ông ');
  // "Ông " is 4 letters wide, "Nguyễn" 6.
  assert.deepEqual(xs(m.rects[0]), [140, 200]);
  // Typed without the tone marks the word is a different word.
  assert.equal(findInPage(p, 'nguyen').length, 0);
});

test('composed text, case and whole words', () => {
  const p = page('Hợp đồng số 12 — HỢP ĐỒNG', 'hợp đồng mua bán');
  const all = findInPage(p, 'hợp đồng');
  assert.equal(all.length, 3);
  assert.deepEqual(xs(all[0].rects[0]), [100, 180]);
  assert.deepEqual(
    all.map((m) => m.match),
    ['Hợp đồng', 'HỢP ĐỒNG', 'hợp đồng'],
  );
  assert.equal(findInPage(p, 'hợp đồng', { matchCase: true }).length, 1);
  assert.equal(findInPage(page('số 12 và 123'), '12', { wholeWord: true }).length, 1);
  assert.equal(findInPage(page('số 12 và 123'), '12').length, 2);
});

test('a match running over two text items gets a rectangle on each', () => {
  const p = { items: [{ str: 'Nguy', transform: [10, 0, 0, 10, 100, 700], width: 40 }, { str: 'ễn Văn A', transform: [10, 0, 0, 10, 140, 700], width: 80 }], styles: {} };
  const [m] = findInPage(p, 'nguyễn');
  assert.equal(m.rects.length, 2);
  assert.deepEqual(xs(m.rects[0]), [100, 140]);
  assert.deepEqual(xs(m.rects[1]), [140, 160]);
});

const textBox = (text, extra = {}) => ({ id: 't', type: 'text', rect: [50, 300, 560, 320], rot: 0, text, size: 11, font: { family: 'Liberation Serif' }, color: [0, 0, 0], align: 'left', wrap: true, ...extra });
const build = (bytes, extra) => buildPdf({ registry: nodeFontRegistry(), assets: assetStore(), sources: { a: { bytes } }, baseId: 'a', pages: [{ uid: 'p', src: { doc: 'a', index: 0 }, rotate: 0, objects: [], removals: [], imageEdits: [], annotEdits: {}, ...extra }] });
async function onPaper(...objects) {
  const doc = await PDFDocument.create();
  doc.addPage([600, 400]);
  return (await build(await doc.save(), { objects })).bytes;
}
async function search(bytes, query) {
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const lib = await PDFDocument.load(bytes);
  const glyphs = allTextRuns(analyzePageContent(lib, lib.getPage(0))).flatMap(({ run }) => run.glyphs);
  return { matches: findInPage(await (await pdf.getPage(1)).getTextContent(), query), glyphs };
}

test('a word in a long line is marked where it stands, so that redacting it takes all of it and nothing else', { skip: !hasPoppler() && 'poppler not installed' }, async () => {
  const line = 'Kính gửi: ông Nguyễn Văn Kín, WIMMWAM lilit, trưởng phòng office affine tại Công ty Mai Linh, số 0912 345 678.';
  // Upright, turned, and with the text drawn twice to make it bold.
  for (const objects of [[textBox(line)], [textBox(line, { rect: [300, 20, 320, 390], rot: 90, size: 7 })], [textBox(line), textBox(line, { rect: [50.3, 300, 560.3, 320] })]]) {
    const bytes = await onPaper(...objects);
    const before = pdfText(bytes).normalize('NFC').split(/\s+/).filter(Boolean);
    for (const query of ['Nguyễn Văn Kín', 'lilit', 'office', 'Linh', '345', 'Kính gửi', '678']) {
      const { matches, glyphs } = await search(bytes, query);
      assert.equal(matches.length, objects.length, query);
      const rects = matches.flatMap((m) => redactionRects(m, glyphs));
      const { bytes: out } = await build(bytes, { removals: rects.map((region, i) => ({ id: `r${i}`, kind: 'redact', region })) });
      const words = query.split(' ');
      const expected = before.map((w) => (words.some((q) => w.replace(/[,.:]$/, '') === q) ? w.replace(/[^,.:]/g, '') : w)).filter(Boolean);
      assert.deepEqual(pdfText(out).normalize('NFC').split(/\s+/).filter(Boolean).sort(), expected.sort(), query);
    }
  }
});

test('where letters and glyphs do not match, more is marked rather than less', async () => {
  const { matches, glyphs } = await search(await onPaper(textBox('Kính gửi: ông Nguyễn Văn Kín, trưởng phòng')), 'Nguyễn Văn Kín');
  const [exact] = exactRects(matches[0], glyphs);
  const [wide] = redactionRects(matches[0], glyphs.slice(1));
  assert.ok(wide[0] < exact[0] && wide[2] > exact[2]);
  assert.ok(wide[2] - wide[0] < (exact[2] - exact[0]) * 1.7);
  assert.deepEqual(exactRects(matches[0], glyphs.slice(1)), matches[0].rects);
});

test('text boxes of the editor are searched too', async () => {
  const shaper = await nodeFontRegistry().getShaper('Liberation Serif', false, false, '');
  const obj = textBox('Người nhận: Nguyễn Văn Kín, địa chỉ: số 5 phố Huế', { rect: [50, 200, 200, 320] });
  const [m, ...more] = findInObject(obj, 'nguyễn văn kín, địa', {}, shaper);
  assert.equal(more.length, 0);
  assert.equal(m.match, 'Nguyễn Văn Kín, địa');
  // It is broken into lines; the name goes on in the second one.
  assert.equal(m.rects.length, 2);
  const [first, second] = m.rects;
  assert.ok(first[0] > 50 + shaper.measure('Người nhận: ') * 11 - 0.1 && first[2] <= 200.1, String(first));
  assert.ok(Math.abs(second[0] - 50) < 0.1 && second[3] < first[3], String(second));
});
