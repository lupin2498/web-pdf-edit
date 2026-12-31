// Which font, size and weight new text of a scanned line gets: from what the
// words of the line measure, compared with the fonts of the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { source } from '../../scripts/make-scan-fonts.mjs';
import { readScanLines, wordInk, FAMILIES } from '../../src/core/scan-lines.js';
import { printLine, paper } from './printed-text.mjs';
import { blocksOf } from './drawn-page.mjs';

const S = 200 / 72; // pixels per point
const H = 500;
const matrix = [S, 0, 0, -S, 0, H];

/** Prints lines ({ family, style, text, size, thicker, x, y } in points from the top left) and reads them. */
function read(...lines) {
  const img = paper(1700, H);
  const blocks = lines.map(({ size = 12, x = 40, y, thicker = 0, ...l }) => {
    const base = Math.round(y * S);
    const words = printLine(img, { ...l, x: x * S, base, em: size * S, thicker });
    const [block] = blocksOf(words);
    // (marks below the letters do not move the baseline)
    const line = block.paragraphs[0].lines[0];
    line.baseline.y0 = line.baseline.y1 = base;
    return block;
  });
  // (from the top of the page down)
  return readScanLines({ blocks, img, matrix, rot: 0 }).sort((a, b) => b.base - a.base);
}
const TEXT = 'Phê duyệt dự toán kinh phí mua sắm thiết bị văn phòng';
const STYLES = ['regular', 'bold', 'italic', 'bolditalic'];

test('the committed measurements are the ones of the bundled fonts', () => {
  assert.ok(source() === fs.readFileSync(new URL('../../src/core/scan-fonts.js', import.meta.url), 'utf8'), 'run: node scripts/make-scan-fonts.mjs');
});

test('a word is as wide as its ink on paper', () => {
  for (const family of FAMILIES) {
    for (const style of STYLES) {
      const img = paper(1300, 200);
      const [w] = printLine(img, { family, style, text: 'Phương', x: 100, base: 130, em: 100 });
      const m = wordInk(family, style, 'Phương');
      assert.ok(Math.abs(w.bbox.x0 - (100 + m.left * 100)) < 2 && Math.abs(w.bbox.x1 - w.bbox.x0 - m.width * 100) < 2.5, `${family} ${style}: ${JSON.stringify([w.bbox, m])}`);
    }
  }
  assert.equal(wordInk('Liberation Serif', 'regular', '漢'), null, 'a letter the fonts do not have');
});

const is = (l) => `${l.font.family} ${l.font.bold ? (l.font.italic ? 'bolditalic' : 'bold') : l.font.italic ? 'italic' : 'regular'}`;

test('a row of narrow letters (bars, ticks, a barcode read as I and l) does not keep the page from being read', () => {
  for (const style of STYLES) {
    for (const text of ['I I I I I I', 'l l l l l l', 'i i i i i i', 'f t f t f t', '( I ) ( I ) ( I )']) {
      const [line, row] = read({ family: 'Liberation Serif', style, text: TEXT, y: 60 }, { family: 'Liberation Serif', style, text, y: 90 });
      assert.equal(line.words.length, TEXT.split(' ').length, `${style} ${text}`);
      assert.equal(row.font.family, 'Liberation Serif', `${style} ${text}: like the rest of the page`);
      assert.ok(row.em > 8 && row.em < 17, `${style} ${text}: ${row.em}`);
    }
  }
});

test('a line gets the font, the style and the size it was printed in, even alone on a page', () => {
  // (a line of a typewriter alone on a page can be taken for the other
  // weight: its bold letters are as wide as the regular ones)
  const wrong = [];
  let n = 0;
  for (const family of FAMILIES) {
    for (const style of STYLES) {
      for (const size of [9, 10.5, 12, 14]) {
        for (const text of [TEXT, 'QUYẾT ĐỊNH VỀ VIỆC PHÊ DUYỆT']) {
          const [l, ...more] = read({ family, style, size, text, y: 60 });
          assert.equal(more.length, 0);
          n++;
          if (is(l) !== `${family} ${style}`) wrong.push(`${family} ${style} ${size}: ${is(l)}`);
          else assert.ok(Math.abs(l.em - size) < size * 0.03, `${family} ${style} ${size}: ${l.em}`);
        }
      }
    }
  }
  assert.ok(wrong.length <= n * 0.03, `${wrong.length} of ${n}: ${wrong.join(', ')}`);
});

test('lines of several styles on one page are told apart', () => {
  for (const family of FAMILIES) {
    const lines = read(
      { family, style: 'bold', size: 13, text: 'QUYẾT ĐỊNH VỀ VIỆC PHÊ DUYỆT', x: 90, y: 40 },
      { family, style: 'italic', size: 12, text: 'Căn cứ Quy chế làm việc của đơn vị', y: 64 },
      ...[88, 108, 128].map((y) => ({ family, style: 'regular', size: 12, text: TEXT, y })),
      { family, style: 'bold', size: 12, text: 'Điều 2. Hiệu lực thi hành', y: 150 },
    );
    assert.deepEqual(lines.map(is), ['bold', 'italic', 'regular', 'regular', 'regular', 'bold'].map((s) => `${family} ${s}`));
    assert.deepEqual(lines.map((l) => Math.round(l.em * 2) / 2), [13, 12, 12, 12, 12, 12]);
  }
});

test('one bold word in a line is bold, the others are not', () => {
  // A form: the label is bold, what follows is not.
  const img = paper(1300, H);
  const base = Math.round(60 * S);
  const a = printLine(img, { family: 'Liberation Serif', style: 'bold', text: 'Người đề nghị:', x: 40 * S, base, em: 12 * S });
  const b = printLine(img, { family: 'Liberation Serif', style: 'regular', text: 'phòng Kế hoạch và phòng Tài chính', x: a[a.length - 1].bbox.x1 + 10, base, em: 12 * S });
  const [block] = blocksOf([...a, ...b]);
  const line = block.paragraphs[0].lines[0];
  line.baseline.y0 = line.baseline.y1 = base;
  // (a page has other lines: they tell how dark it came out)
  const more = [90, 120].map((y) => {
    const [o] = blocksOf(printLine(img, { family: 'Liberation Serif', style: 'regular', text: TEXT, x: 40 * S, base: Math.round(y * S), em: 12 * S }));
    const l = o.paragraphs[0].lines[0];
    l.baseline.y0 = l.baseline.y1 = Math.round(y * S);
    return o;
  });
  const lines = readScanLines({ blocks: [block, ...more], img, matrix, rot: 0 });
  const [l] = lines.filter((x) => x.words[0].t === 'Người');
  assert.deepEqual(l.words.map((w) => !!w.bold), [true, true, true, false, false, false, false, false, false, false]);
  assert.equal(l.font.bold, false);
});

test('a page that came out dark asks for thicker letters, but is not taken for bold', () => {
  for (const [family, size] of [['Liberation Serif', 12], ['Liberation Serif', 9], ['Liberation Sans', 10]]) {
    const lines = (thicker) => read(
      { family, style: 'bold', size, text: 'Điều 2. Hiệu lực thi hành', y: 40, thicker },
      ...[60, 80, 100, 120].map((y) => ({ family, style: 'regular', size, text: TEXT, y, thicker })),
    );
    const [clean, dark] = [lines(0), lines(1.2)];
    for (const list of [clean, dark]) {
      // (word by word: a short one says little about its weight and follows its line)
      const bold = list.map((l) => l.words.filter((w) => w.bold).length / l.words.length);
      assert.deepEqual(bold, [1, 0, 0, 0, 0], `${family} ${size}: ${bold}`);
      assert.deepEqual(list.map((l) => l.font.bold), [true, false, false, false, false]);
    }
    const gain = (list) => list.slice(1).reduce((sum, l) => sum + l.gain, 0) / 4;
    assert.ok(Math.abs(gain(clean)) < 0.06, `a clean page: ${gain(clean)}`);
    // (every stroke is 1.2 pixels wider; the ones that run along the line are not)
    const more = gain(dark) - gain(clean);
    assert.ok(more > 0.2 && more < 1.2 / S, `a dark one: ${more}`);
  }
});
