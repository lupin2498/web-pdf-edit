// The rules and the strokes of a scanned page (src/core/scan-rules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eraseRules, findRules, pageInk, strokesOf, tableCells } from '../../src/core/scan-rules.js';
import { dotRows } from '../../src/core/scan-read.js';
import { drawnPage, DPI, EM } from './drawn-page.mjs';

const near = (a, b, by = 3) => a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) <= by);

/** A table of 3 x 3 cells with words in it; "0" of the first row touches the rule below it. */
function table() {
  const page = drawnPage(700, 400);
  for (const y of [50, 130, 210, 290]) page.bar(60, y, 602, y + 2);
  for (const x of [60, 200, 460, 600]) page.bar(x, 50, x + 2, 292);
  const words = [page.word(80, 100, 'nnnnn'), page.word(220, 100, 'nnn'), page.word(500, 130, '00'), page.word(80, 180, 'nnnn'), page.word(480, 260, '0')];
  return { ...page, words };
}

test('the rules of a table are found and taken off, letters that touch them stay', () => {
  const { img, dark, words } = table();
  const ink = pageInk(img, DPI);
  const rules = findRules(ink, DPI);
  const sorted = (list) => list.sort((a, b) => a - b);
  assert.ok(near(sorted(rules.across.map((r) => r.y0)), [50.5, 130.5, 210.5, 290.5], 1), JSON.stringify(rules.across));
  assert.ok(near(sorted(rules.down.map((r) => r.x0)), [60.5, 200.5, 460.5, 600.5], 1), JSON.stringify(rules.down));
  const cells = tableCells(rules, img.width, img.height, DPI);
  assert.equal(cells.length, 9);
  assert.ok(cells.some((c) => near(c, [462, 132, 600, 210], 6)), JSON.stringify(cells));
  eraseRules(img, ink, rules);
  for (const [x, y] of [[100, 51], [300, 131], [530, 211], [61, 90], [461, 250], [601, 291], [201, 131]]) assert.ok(!dark(x, y), `${x} ${y}`);
  // (the feet of the two letters stand on the rule)
  const { x0, x1, y0, y1 } = words[2].bbox;
  for (const x of [x0, x0 + 1, x1 - 2, x1 - 1]) for (let y = y0; y < y1; y++) assert.ok(dark(x, y), `${x} ${y}`);
  // What is left are the letters.
  const strokes = strokesOf(ink).filter((s) => s.area > 20);
  assert.equal(strokes.length, words.reduce((n, w) => n + w.text.length, 0));
});

test('joined cells are one, and lines that enclose nothing are no table', () => {
  const page = drawnPage(700, 400);
  for (const y of [50, 130, 210]) page.bar(60, y, 602, y + 2);
  for (const x of [60, 600]) page.bar(x, 50, x + 2, 212);
  page.bar(300, 130, 302, 212);
  const cellsOf = ({ img }) => tableCells(findRules(pageInk(img, DPI), DPI), img.width, img.height, DPI);
  assert.equal(cellsOf(page).length, 3);
  const open = drawnPage(700, 400);
  open.bar(60, 50, 600, 52);
  open.bar(60, 130, 600, 132);
  open.bar(60, 50, 62, 132);
  assert.equal(cellsOf(open).length, 0);
  open.word(80, 300, 'nnnnnnnnnnnnnnnn');
  assert.equal(cellsOf(open).length, 0);
});

test('a rule that is not level is followed; words and dashes are no rules', () => {
  const page = drawnPage(900, 300);
  for (let x = 40; x < 860; x++) page.bar(x, 60 + Math.round((x - 40) * 0.01), x + 1, 62 + Math.round((x - 40) * 0.01));
  page.word(60, 150, 'nnnnnnnnnnnnnnnnnnnnnnn');
  page.bar(60, 200, 90, 203);
  const { across, down } = findRules(pageInk(page.img, DPI), DPI);
  assert.equal(down.length, 0);
  assert.equal(across.length, 1);
  assert.ok(near([across[0].x0, across[0].y0, across[0].x1, across[0].y1], [40, 60.5, 859, 68.5], 4), JSON.stringify(across));
});

test('ink is told from paper that is lit unevenly', () => {
  const page = drawnPage(600, 300);
  const w = page.word(60, 100, 'nnnn');
  const v = page.word(420, 250, 'nnnn');
  // A photo: the right side is in the shadow, darker than half of the light side.
  for (let y = 0; y < 300; y++) for (let x = 0; x < 600; x++) for (let c = 0; c < 3; c++) page.img.data[(y * 600 + x) * 4 + c] *= 1 - (x / 600) * 0.6;
  const { mask } = pageInk(page.img, DPI);
  const ink = strokesOf({ width: 600, height: 300, mask });
  assert.equal(ink.length, 8);
  assert.ok(near([ink[0].x0, ink[0].y1 + 1], [w.bbox.x0, w.bbox.y1], 1));
  assert.ok(near([ink[7].x1 + 1, ink[7].y1 + 1], [v.bbox.x1, v.bbox.y1], 1));
});

test('strokes are what is connected, also at the corners', () => {
  const rows = ['#..#...', '#..#.#.', '##.#..#', '...##..', '.......', '..##...'];
  const mask = Uint8Array.from(rows.join('').split('').map((c) => (c === '#' ? 1 : 0)));
  const boxes = strokesOf({ width: 7, height: 6, mask }).map((s) => [s.x0, s.y0, s.x1, s.y1, s.area]);
  assert.deepEqual(boxes.sort((a, b) => a[0] - b[0] || a[1] - b[1]), [
    [0, 0, 1, 2, 4],
    [2, 5, 3, 5, 2],
    [3, 0, 4, 3, 5],
    [5, 1, 6, 2, 2],
  ]);
});

test('dotted lines are found, with the colon in front of them left out', () => {
  const page = drawnPage(900, 300);
  page.word(40, 100, 'nnn');
  page.bar(110, 85, 113, 88); // a colon
  page.bar(110, 97, 113, 100);
  const first = page.dots(118, 100, 20);
  page.word(300, 100, 'nnn');
  const second = page.dots(370, 100, 30);
  page.dots(40, 200, 3); // "..."
  for (const [x, y, size] of [[100, 250, 3], [131, 252, 2], [139, 247, 4], [160, 250, 3], [190, 251, 5]]) page.bar(x, y, x + size, y + size); // dirt
  const rows = dotRows(strokesOf(pageInk(page.img, DPI)), EM);
  assert.deepEqual(rows.map((r) => [r.x0, r.x1 + 1, r.dots.length]), [[first.x0, first.x1, 20], [second.x0, second.x1, 30]]);
});
