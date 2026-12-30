// Taking words off a scanned page and moving them along their line
// (src/core/scan-ink.js), on pages drawn pixel by pixel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editLineInk, lineColors, lineInk, lineToUser, measureWords, userToLine } from '../../src/core/scan-ink.js';

const S = 3; // pixels per point (216 dpi)
const EM = 12;
const BASE = 30; // height of the baseline of the line in the middle
const PAPER = [250, 246, 236];
const INK = [30, 28, 40];
const [LONG, HIGH] = [150, 60]; // the piece of a page, in points along and across the text

/** A piece of a page whose text runs in one of the four directions; places are given along the text and upwards from its bottom. */
function sheet(rot, { paper = PAPER, ink = INK, soft = true } = {}) {
  const corners = [lineToUser(rot, 0, 0), lineToUser(rot, LONG, HIGH)];
  const x0 = Math.min(corners[0][0], corners[1][0]);
  const y1 = Math.max(corners[0][1], corners[1][1]);
  const [W, H] = (rot % 180 ? [HIGH, LONG] : [LONG, HIGH]).map((v) => v * S);
  const img = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
  const matrix = [S, 0, 0, -S, -x0 * S, y1 * S];
  const offset = (i, j) => {
    const [x, y] = lineToUser(rot, (i + 0.5) / S, (j + 0.5) / S);
    return (Math.floor(-y * S + matrix[5]) * W + Math.floor(x * S + matrix[4])) * 4;
  };
  const get = (i, j) => [...img.data.subarray(offset(i, j), offset(i, j) + 3)];
  const set = (i, j, c) => img.data.set(c, offset(i, j));
  for (let i = 0; i < LONG * S; i++) for (let j = 0; j < HIGH * S; j++) set(i, j, paper);
  const strokes = [];
  const bar = (u0, v0, u1, v1, colour = ink) => {
    for (let i = Math.round(u0 * S); i < Math.round(u1 * S); i++) for (let j = Math.round(v0 * S); j < Math.round(v1 * S); j++) strokes.push([i, j, colour]);
  };
  // Letters like "n", 5 wide, one every 6 points.
  const word = (u, n, base = BASE) => {
    for (let k = 0; k < n; k++) {
      const x = u + k * 6;
      bar(x, base, x + 1, base + 5.4);
      bar(x + 4, base, x + 5, base + 5.4);
      bar(x, base + 4.4, x + 5, base + 5.4);
    }
    return [u, u + n * 6 - 1];
  };
  // The scanner sees soft edges: a pixel with a little ink around a stroke.
  const print = () => {
    const at = new Set(strokes.map(([i, j]) => `${i},${j}`));
    if (soft) for (const [i, j, c] of strokes) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!at.has(`${i + a},${j + b}`)) set(i + a, j + b, paper.map((v, n) => Math.round(v * 0.75 + c[n] * 0.25)));
    for (const [i, j, c] of strokes) set(i, j, c);
  };
  // The state it is in now, to compare with.
  const copy = () => {
    const data = img.data.slice();
    return (i, j) => [...data.subarray(offset(i, j), offset(i, j) + 3)];
  };
  return { img, matrix, get, bar, word, print, copy };
}
const differs = (a, b, by = 0) => a.some((v, k) => Math.abs(v - b[k]) > by);
/** Where two states of a sheet differ, in points: [u0, v0, u1, v1] or null. */
function changed(a, b, by = 0) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < LONG * S; i++) {
    for (let j = 0; j < HIGH * S; j++) {
      if (!differs(a(i, j), b(i, j), by)) continue;
      box[0] = Math.min(box[0], i / S);
      box[1] = Math.min(box[1], j / S);
      box[2] = Math.max(box[2], (i + 1) / S);
      box[3] = Math.max(box[3], (j + 1) / S);
    }
  }
  return box[2] > box[0] ? box : null;
}
const isPaper = (get, [u0, v0, u1, v1], paper = PAPER) => {
  for (let i = Math.round(u0 * S); i < u1 * S; i++) for (let j = Math.round(v0 * S); j < v1 * S; j++) if (differs(get(i, j), paper, 4)) return false;
  return true;
};
const lineOf = (rot, words, more = {}) => ({ rot, base: BASE, slope: 0, em: EM, above: 14, below: 14, words, ...more });

/** Three words, with a line above and one below; the middle word has an accent and a dot below. */
function page(rot, options) {
  const s = sheet(rot, options);
  const words = [s.word(20, 3), s.word(41, 4), s.word(68, 3)];
  s.bar(43, BASE + 7, 45.5, BASE + 8.4);
  s.bar(49.5, BASE - 2.4, 50.7, BASE - 1.2);
  s.word(23, 12, BASE + 14);
  s.word(26, 11, BASE - 14);
  // (a "g" of the line above hangs down, an accent of the one below stands up)
  s.bar(46, BASE + 14 - 2.6, 47, BASE + 14);
  s.bar(56, BASE - 14 + 7, 58, BASE - 14 + 8.4);
  s.print();
  return { ...s, words };
}

for (const rot of [0, 90, 180, 270]) {
  test(`a word goes with its marks and soft edges, its neighbours do not change (text at ${rot}°)`, () => {
    const s = page(rot);
    const was = s.copy();
    assert.equal(editLineInk(s.img, s.matrix, lineOf(rot, s.words), { erase: [1] }), true);
    assert.ok(isPaper(s.get, [40.5, BASE - 3, 65, BASE + 9]));
    const [u0, v0, u1, v1] = changed(was, s.get);
    assert.ok(u0 >= 40 && u1 <= 65.7, `${u0} ${u1}`);
    assert.ok(v0 >= BASE - 3.4 && v1 <= BASE + 9.4, `${v0} ${v1}`);
  });

  test(`a word moves along its line, pixel for pixel (text at ${rot}°)`, () => {
    const s = page(rot);
    const was = s.copy();
    editLineInk(s.img, s.matrix, lineOf(rot, s.words), { move: [[1, 7], [2, 7]] });
    for (let i = 40 * S; i < 86 * S; i++) {
      for (let j = (BASE - 3) * S; j < (BASE + 9) * S; j++) assert.deepEqual(s.get(i + 7 * S, j), was(i, j), `${i / S} ${j / S}`);
    }
    assert.ok(isPaper(s.get, [40, BASE - 3, 47, BASE + 9]));
    // The first word, and the lines above and below, stay.
    const [u0, v0, , v1] = changed(was, s.get);
    assert.ok(u0 >= 40 && v0 >= BASE - 3.4 && v1 <= BASE + 9.4);
  });
}

test('a line that leans: moved words follow it', () => {
  const s = sheet(0);
  const slope = 0.03;
  const words = [[20, 0], [60, 40 * slope]].map(([u, rise]) => s.word(u, 3, BASE + Math.round(rise * S) / S));
  s.print();
  const was = s.copy();
  editLineInk(s.img, s.matrix, lineOf(0, words, { slope, base: BASE - 20 * slope }), { move: [[1, 40]] });
  // 40 points further the line is 1.2 points higher: between 3 and 4 pixels.
  const rows = (get, from, to) => {
    const out = [];
    for (let j = 0; j < HIGH * S; j++) for (let i = from * S; i < to * S; i++) if (differs(get(i, j), PAPER, 200)) out.push(j);
    return [Math.min(...out), Math.max(...out)];
  };
  const [before, after] = [rows(was, 59, 78), rows(s.get, 99, 118)];
  for (const k of [0, 1]) assert.ok(after[k] - before[k] >= 3 && after[k] - before[k] <= 4, `${before} ${after}`);
  assert.ok(isPaper(s.get, [59, BASE - 4, 78, BASE + 9]));
});

test('the rules of a table are no part of a word', () => {
  const s = sheet(0);
  // Two letters in a small cell: its borders are as close as other letters
  // and as accents, and there is not enough of them to see what they are.
  const words = [s.word(41, 2)];
  s.bar(38, 5, 38.7, 55);
  s.bar(54, 5, 54.7, 55);
  s.bar(10, 27, 140, 27.7);
  s.bar(10, 38.3, 140, 39);
  s.print();
  const was = s.copy();
  const rules = [[38.35, 5, 38.35, 55], [54.35, 5, 54.35, 55], [10, 27.35, 140, 27.35], [10, 38.65, 140, 38.65]];
  assert.equal(editLineInk(s.img, s.matrix, lineOf(0, words, { rules, above: null, below: null }), { erase: [0] }), true);
  assert.ok(isPaper(s.get, [40, 28.4, 53, 37.6]));
  for (const [u, v] of [[38.35, 32], [54.35, 32], [43, 27.35], [49, 27.35], [43, 38.65], [49, 38.65]]) assert.deepEqual(s.get(Math.floor(u * S), Math.floor(v * S)), was(Math.floor(u * S), Math.floor(v * S)));
  const [u0, , u1] = changed(was, s.get);
  assert.ok(u0 >= 40 && u1 <= 53, `${u0} ${u1}`);
});

test('an underline stays when the words on it go', () => {
  const s = sheet(0);
  const words = [s.word(20, 4), s.word(48, 4)];
  s.bar(20, BASE - 2, 71, BASE - 1.3);
  s.print();
  editLineInk(s.img, s.matrix, lineOf(0, words, { above: null, below: null }), { erase: [0, 1] });
  assert.ok(isPaper(s.get, [18, BASE + 0.4, 74, BASE + 7]));
  for (let u = 21; u < 70; u += 3) assert.deepEqual(s.get(u * S, Math.floor((BASE - 1.6) * S)), INK);
});

test('dotted lines are cut between dots', () => {
  const s = sheet(0);
  const name = s.word(10, 3);
  // (as small as dirt)
  for (let k = 0; k < 20; k++) s.bar(32 + k * 3, BASE, 32 + k * 3 + 2 / S, BASE + 2 / S);
  s.print();
  const words = [name, [32, 89.7, true]];
  editLineInk(s.img, s.matrix, lineOf(0, words, { above: null, below: null }), { cut: [[1, 32, 56.35]] });
  const dark = (k) => !differs(s.get((32 + k * 3) * S, BASE * S), INK, 4);
  const left = Array.from({ length: 20 }, (_, k) => dark(k));
  // (the ninth dot starts at 56: it was touched, so all of it goes)
  assert.deepEqual(left, Array.from({ length: 20 }, (_, k) => k > 8));
  assert.ok(isPaper(s.get, [30, BASE - 1, 58.3, BASE + 3]));
});

test('white print on a dark ground, and pages that are only black and white', () => {
  const white = page(0, { paper: [40, 60, 90], ink: [250, 250, 250] });
  editLineInk(white.img, white.matrix, lineOf(0, white.words), { erase: [1] });
  assert.ok(isPaper(white.get, [40.5, BASE - 3, 65, BASE + 9], [40, 60, 90]));
  const fax = page(0, { paper: [255, 255, 255], ink: [0, 0, 0], soft: false });
  editLineInk(fax.img, fax.matrix, lineOf(0, fax.words), { erase: [1], move: [[2, -5]], bilevel: true });
  const values = new Set(fax.img.data);
  assert.deepEqual([...values].sort((a, b) => a - b), [0, 255]);
  assert.ok(isPaper(fax.get, [40.5, BASE - 3, 62.5, BASE + 9], [255, 255, 255]));
});

test('the ink tells where a word really is, and its colour', () => {
  for (const rot of [0, 90, 180, 270]) {
    const s = page(rot, { ink: [20, 40, 150] });
    // The boxes of a recogniser are a little off.
    const line = lineOf(rot, s.words.map(([a, b], k) => [a - 0.8 + k * 0.5, b + 0.7]));
    const found = lineInk(s.img, s.matrix, line);
    measureWords(found, line).forEach((w, k) => {
      assert.ok(Math.abs(w.u0 - s.words[k][0]) < 0.5 && Math.abs(w.u1 - s.words[k][1]) < 0.5, `${rot}° word ${k}: ${w.u0} ${w.u1}`);
    });
    const { color, paper } = lineColors(s.img, found);
    assert.ok(!differs(color.map((v) => v * 255), [20, 40, 150], 8), String(color));
    assert.ok(!differs(paper.map((v) => v * 255), PAPER, 4), String(paper));
  }
});

test('nothing to change, nothing there: the picture is left alone', () => {
  const s = page(0);
  const was = s.copy();
  assert.equal(editLineInk(s.img, s.matrix, lineOf(0, s.words)), false);
  assert.equal(editLineInk(s.img, s.matrix, lineOf(0, [[100, 130]], { base: 200 }), { erase: [0] }), false);
  assert.equal(changed(was, s.get), null);
  assert.equal(lineInk(sheet(0).img, sheet(0).matrix, lineOf(0, [[20, 40]])), null);
  for (const rot of [0, 90, 180, 270, -90, 450]) assert.deepEqual(userToLine(rot, ...lineToUser(rot, 3, 4)).map((v) => v + 0), [3, 4]);
});
