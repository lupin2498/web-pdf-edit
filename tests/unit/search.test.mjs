// Text search over pdf.js text content: what is found and where it is drawn
// (the same rectangles are used by "search and redact").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findInPage } from '../../src/renderer/js/doc/search.js';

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
