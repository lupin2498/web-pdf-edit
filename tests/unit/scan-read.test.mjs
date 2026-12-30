// Reading a scanned page (src/core/scan-read.js) with a recogniser that is
// pretended: it knows what is written on the page and makes the mistakes
// Tesseract makes. (The real one reads real pages in tests/e2e/32-scan-edit.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPage } from '../../src/core/scan-read.js';
import { blocksOf, drawnPage, DPI, EM } from './drawn-page.mjs';

const S = 72 / DPI;

/**
 * first: the blocks of the first look at the whole page; words: what is
 * really there, read right when a part of the page is looked at (`again`:
 * otherwise). Returns the lines and what the recogniser was asked.
 */
function read(page, first, words, { onOpen = () => {} } = {}) {
  const { img } = page;
  const asked = [];
  let open = false;
  const lines = readPage({
    img,
    dpi: DPI,
    matrix: [1 / S, 0, 0, -1 / S, 0, img.height],
    rot: 0,
    engine: {
      open(picture, dpi) {
        assert.equal(dpi, DPI);
        onOpen(picture);
        open = true;
      },
      read(rect, mode) {
        assert.ok(open);
        if (!rect) return first;
        asked.push({ rect, mode });
        const [x, y, w, h] = rect;
        const seen = words.filter(({ bbox: b }) => (b.x0 + b.x1) / 2 > x && (b.x0 + b.x1) / 2 < x + w && (b.y0 + b.y1) / 2 > y && (b.y0 + b.y1) / 2 < y + h);
        return seen.length ? blocksOf(seen.map((v) => ({ ...v, ...v.again }))) : [];
      },
      close() {
        open = false;
      },
    },
  });
  assert.equal(open, false, 'the recogniser is closed');
  return { lines, asked, texts: lines.map((l) => l.words.map((w) => w.t).join(' ')).sort() };
}
/** Where a line should be: the ink of its words in points. */
const place = (line) => [line.words[0].u0 / S, line.words[line.words.length - 1].u1 / S];
const near = (a, b, by) => assert.ok(a.every((v, k) => Math.abs(v - b[k]) <= by), `${a} is not ${b}`);

test('a page that was read well is not looked at again', () => {
  const page = drawnPage(900, 400);
  const a = [page.word(80, 100, 'nnnnn'), page.word(195, 100, 'nnnn'), page.word(290, 100, 'nnn')];
  const b = [page.word(80, 150, 'nnnn'), page.word(180, 150, 'nnnnnn')];
  const { texts, asked, lines } = read(page, blocksOf(a, b), []);
  assert.deepEqual(texts, ['nnnn nnnnnn', 'nnnnn nnnn nnn']);
  assert.deepEqual(asked, []);
  near(place(lines.find((l) => l.words.length === 3)), [a[0].bbox.x0, a[2].bbox.x1], 2);
  // Its size: letters of 12 points were drawn.
  assert.ok(lines.every((l) => Math.abs(l.em - 12) < 1.6), String(lines.map((l) => l.em)));
});

test('the recogniser gets the page without rules and dotted lines', () => {
  const page = drawnPage(900, 400);
  const name = page.word(80, 100, 'nnnnn');
  const dots = page.dots(name.bbox.x1 + 6, 100, 40);
  page.bar(60, 200, 860, 202);
  let seen = null;
  const { texts, lines } = read(page, blocksOf([name]), [], {
    onOpen: ({ data }) => (seen = [[dots.x0 + 1, 98], [300, 201], [81, 95]].map(([x, y]) => data[(y * 900 + x) * 4] < 100)),
  });
  assert.deepEqual(seen, [false, false, true]);
  // The dots are part of the line, to be written on.
  assert.deepEqual(texts, [`nnnnn ${'.'.repeat(40)}`]);
  near(place(lines[0]), [name.bbox.x0, dots.x1], 2);
});

/** Three columns and three rows. */
function table() {
  const page = drawnPage(900, 500);
  for (const y of [50, 130, 210, 290]) page.bar(60, y, 802, y + 2);
  for (const x of [60, 200, 560, 800]) page.bar(x, 50, x + 2, 292);
  return page;
}

test('a digit alone in a cell, which was left out, is read in a second look', () => {
  const page = table();
  const head = [page.word(80, 100, 'nnnnn'), page.word(220, 100, 'nnnnnnnn'), page.word(600, 100, 'nnnnnnn')];
  const row = [page.word(220, 180, 'nnnnnnnnnn')];
  const lost = page.word(120, 180, '0');
  const { texts, asked, lines } = read(page, blocksOf([head[0]], [head[1]], [head[2]], row), [lost]);
  assert.deepEqual(texts, ['0', 'nnnnn', 'nnnnnnn', 'nnnnnnnn', 'nnnnnnnnnn']);
  assert.ok(asked.length >= 1 && asked.length <= 2);
  // It is looked at with a little paper around it, never with a border.
  for (const { rect } of asked) assert.ok(rect[0] > 62 && rect[0] < lost.bbox.x0 && rect[0] + rect[2] < 200 && rect[1] > 132 && rect[1] + rect[3] < 210, String(rect));
  near(place(lines.find((l) => l.words[0].t === '0')), [lost.bbox.x0, lost.bbox.x1], 2);
});

test('text of cells next to each other is not one line', () => {
  const page = table();
  const one = [page.word(120, 180, 'nnn'), page.word(220, 180, 'nnnnnnnnnn')];
  // (that of the third cell stands lower)
  const two = page.word(600, 195, 'nnnnn');
  const { texts, asked, lines } = read(page, blocksOf([...one, two]), []);
  assert.deepEqual([texts, asked], [['nnn', 'nnnnn', 'nnnnnnnnnn'], []]);
  // Each has a baseline of its own.
  assert.deepEqual(lines.map((l) => Math.round((500 - l.base / S) / 5) * 5), [180, 180, 195]);
});

test('a word that runs over a border is read again, cell by cell', () => {
  const page = table();
  const [a, b] = [page.word(130, 180, 'nnn'), page.word(212, 180, 'nnnnn')];
  const both = { text: 'nnmnnnn', confidence: 70, bbox: { ...a.bbox, x1: b.bbox.x1 } };
  assert.deepEqual(read(page, blocksOf([both]), [a, b]).texts, ['nnn', 'nnnnn']);
});

test('what was read badly is read again, and the better reading is kept', () => {
  const page = table();
  const good = page.word(220, 100, 'nnnnnnnnnn');
  const bad = page.word(600, 180, 'nnnnnn');
  const first = () => blocksOf([good], [{ ...bad, text: 'm=ınn', confidence: 52 }]);
  assert.deepEqual(read(page, first(), [bad]).texts, ['nnnnnn', 'nnnnnnnnnn']);
  assert.deepEqual(read(table2(page), first(), [{ ...bad, again: { text: '~*', confidence: 12 } }]).texts, ['m=ınn', 'nnnnnnnnnn']);
});
// (reading takes the rules off the picture: the same page once more)
function table2() {
  const page = table();
  page.word(220, 100, 'nnnnnnnnnn');
  page.word(600, 180, 'nnnnnn');
  return page;
}

test('numbers made of upright bars are told by their shape', () => {
  const page = table();
  page.word(120, 100, 'I');
  page.word(120, 180, 'II');
  page.word(120, 260, 'III');
  const words = [page.word(220, 100, 'nnnnnnn'), page.word(220, 180, 'nnnnnnn'), page.word(220, 260, 'nnnnnnn')];
  // The recogniser sees signs, or nothing.
  const sign = { text: '|', confidence: 55, bbox: { x0: 120, y0: 78, x1: 129, y1: 100 } };
  const { texts, asked } = read(page, blocksOf([sign], ...words.map((w) => [w])), []);
  assert.deepEqual(texts, ['I', 'II', 'III', 'nnnnnnn', 'nnnnnnn', 'nnnnnnn']);
  assert.deepEqual(asked, []);
});

test('a short line standing alone is found, a stamp and dirt are not taken for text', () => {
  const page = drawnPage(900, 600);
  const text = [page.word(80, 100, 'nnnnnn'), page.word(210, 100, 'nnnnn'), page.word(320, 100, 'nnnnnnn')];
  const alone = page.word(440, 560, '00');
  // A round stamp, much larger than letters, and specks.
  for (let a = 0; a < 6.283; a += 0.01) page.bar(650 + Math.cos(a) * 90, 350 + Math.sin(a) * 90, 653 + Math.cos(a) * 90, 353 + Math.sin(a) * 90);
  for (const [x, y] of [[500, 200], [90, 400], [820, 60]]) page.bar(x, y, x + 2, y + 2);
  const { texts, asked } = read(page, blocksOf(text), [alone]);
  assert.deepEqual(texts, ['00', 'nnnnnn nnnnn nnnnnnn']);
  assert.ok(asked.every(({ rect }) => rect[0] > 400 && rect[1] > 500), JSON.stringify(asked));
});

test('the recogniser is closed when it fails', () => {
  const page = drawnPage(300, 200);
  let closed = 0;
  const engine = {
    open() {},
    read() {
      throw new Error('out of memory');
    },
    close: () => closed++,
  };
  assert.throws(() => readPage({ img: page.img, dpi: DPI, matrix: [1 / S, 0, 0, -1 / S, 0, 200], rot: 0, engine }), /out of memory/);
  assert.equal(closed, 1);
});

test('letters are never looked for where the page draws text of its own', () => {
  const page = drawnPage(900, 300);
  page.word(80, 100, 'nnnnnn');
  const other = page.word(80, 200, 'nnnn');
  let covered = null;
  readPage({
    img: page.img,
    dpi: DPI,
    matrix: [1 / S, 0, 0, -1 / S, 0, 300],
    rot: 0,
    texts: [[70 * S, 190 * S, 220 * S, 230 * S]],
    engine: { open: ({ data }) => (covered = [[81, 95], [other.bbox.x0 + 1, 195]].map(([x, y]) => data[(y * 900 + x) * 4] < 100)), read: () => [], close() {} },
  });
  assert.deepEqual(covered, [false, true]);
  assert.ok(EM > 30);
});
