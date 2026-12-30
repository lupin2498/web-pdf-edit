// Reads the text of a scanned page with a text recogniser, and looks again
// at what it left out or read badly: the cells of a table one by one, single
// digits, short lines standing alone. Works without a browser.
import { pageInk, findRules, eraseRules, tableCells, strokesOf } from './scan-rules.js';
import { readScanLines, blankOut, wordInk } from './scan-lines.js';

const LETTER = /[\p{L}\p{N}]/u;
const median = (list) => (list.length ? list.slice().sort((a, b) => a - b)[list.length >> 1] : null);

// Ways of the recogniser to look at a picture (page segmentation modes of
// Tesseract).
const PAGE = 3; // finds columns, blocks and lines by itself
const BLOCK = 6; // one block of lines
const LINE = 7; // one line

const linesOf = (blocks) => (blocks || []).flatMap((b) => (b.paragraphs || []).flatMap((p) => p.lines || []));
const wordsOf = (blocks) => linesOf(blocks).flatMap((l) => l.words || []);
const inside = (box, x, y, room = 0) => x >= box[0] - room && x <= box[2] + room && y >= box[1] - room && y <= box[3] + room;
const boxOf = (w) => [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1];
const around = (list) => [Math.min(...list.map((s) => s.x0)), Math.min(...list.map((s) => s.y0)), Math.max(...list.map((s) => s.x1)), Math.max(...list.map((s) => s.y1))];

// How sure the recogniser is of some words, by letters (0..100).
const sureOf = (words) => {
  const n = words.reduce((s, w) => s + w.text.length, 0);
  return n ? words.reduce((s, w) => s + w.confidence * w.text.length, 0) / n : 0;
};

/**
 * Reads a page.
 *   img      { width, height, data } (RGBA), the right way up; it is changed
 *   dpi      its resolution
 *   matrix, rot, texts   see readScanLines()
 *   engine   { open(img, dpi), read(rect | null, mode), close() }: the
 *            recogniser; read() returns the blocks of Tesseract for the
 *            whole page or for [x, y, width, height] of it
 * Returns the lines, see readScanLines().
 */
export function readPage({ img, dpi, matrix, rot, texts = [], engine }) {
  for (const rect of texts) blankOut(img, matrix, rect);
  const ink = pageInk(img, dpi);
  const rules = findRules(ink, dpi);
  rules.cells = tableCells(rules, img.width, img.height, dpi);
  eraseRules(img, ink, rules);
  const strokes = strokesOf(ink);
  // The dotted lines of a form make the recogniser see letters that are not
  // there: it gets the page without them.
  const rows = dotRows(strokes, (dpi / 72) * 12);
  const back = coverDots(img, ink, rows);
  let blocks;
  try {
    engine.open(img, dpi);
    for (const [o, r, g, b] of back) img.data.set([r, g, b], o);
    blocks = lookAgain(engine.read(null, PAGE), { ink, strokes, rows, cells: rules.cells, dpi, read: engine.read });
  } finally {
    engine.close();
  }
  return readScanLines({ blocks, img, matrix, rot, texts, rules });
}

// Size of the letters in pixels, as the words that were read well tell it.
function usualSize(words, dpi) {
  const ems = [];
  for (const w of words) {
    if (w.confidence < 85 || w.text.length < 3) continue;
    const m = wordInk('Liberation Serif', 'regular', w.text.normalize('NFC'));
    if (m) ems.push((w.bbox.x1 - w.bbox.x0) / m.width);
  }
  return ems.length > 2 ? median(ems) : (dpi / 72) * 12;
}

/**
 * Takes the blocks of the first reading and returns them with the badly read
 * parts read again.
 *   strokes, rows   of the page, see strokesOf() and dotRows()
 *   cells           of its tables, see tableCells()
 *   limit           how many places are looked at at most
 */
export function lookAgain(blocks, { ink, strokes: all, rows, cells, dpi, read, limit = 160 }) {
  const { width: W, height: H } = ink;
  const words = wordsOf(blocks);
  const em = usualSize(words, dpi);
  // Strokes the size of letters and their marks; bigger ones are stamps,
  // signatures and pictures, smaller ones dirt.
  const dots = new Set(rows.flatMap((r) => r.dots));
  const side = (s) => Math.max(s.x1 - s.x0, s.y1 - s.y0) + 1;
  const strokes = all
    .filter((s) => !dots.has(s) && side(s) >= em * 0.07 && s.y1 - s.y0 < em * 1.6 && s.x1 - s.x0 < em * 8)
    .map((s) => ({ ...s, cx: (s.x0 + s.x1) / 2, cy: (s.y0 + s.y1) / 2, letter: side(s) > em * 0.22 }));
  const pictures = all.filter((s) => s.y1 - s.y0 > em * 2.4 && s.x1 - s.x0 > em * 2.4).map((s) => [s.x0, s.y0, s.x1, s.y1]);
  const dropped = new Set();
  const added = [];
  let looks = 0;

  // One place once more. A number standing alone is easily misread: with
  // more paper around it the recogniser sees it in another size.
  const again = (list) => {
    looks++;
    const [x0, y0, x1, y1] = around(list);
    const short = x1 - x0 < em * 2.4 && y1 - y0 < em * 1.3;
    let best = [];
    let sure = -1;
    for (const room of short ? [0.3, 0.55] : [0.3]) {
      const r = Math.round(em * room);
      const rect = [Math.max(0, x0 - r), Math.max(0, y0 - r), Math.min(W, x1 + 1 + r), Math.min(H, y1 + 1 + r)];
      const found = read([rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]], y1 - y0 < em * 1.5 ? LINE : BLOCK);
      if (short) for (const w of wordsOf(found)) w.text = lone(w.text, y1 - y0 + 1, em);
      const value = wordsOf(found).some((w) => LETTER.test(w.text)) ? sureOf(wordsOf(found)) : 0;
      if (value > sure) [best, sure] = [found, value];
      if (sure >= 90) break;
    }
    if (!short) return best;
    // (of one word the strokes tell better where it is than the recogniser)
    const named = wordsOf(best).filter((w) => LETTER.test(w.text));
    if (named.length !== 1) return best;
    const others = wordsOf(best).filter((w) => w !== named[0]).map(boxOf);
    const own = list.filter((s) => !others.some((b) => inside(b, s.cx, s.cy, 1)));
    return blockOf(named[0].text, sureOf(named), own.some((s) => s.letter) ? own : list, em);
  };
  const share = (list, by) => {
    let is = 0;
    let of = 0;
    for (const s of list) {
      of += s.area;
      if (by.some((w) => inside(boxOf(w), s.cx, s.cy, 1))) is += s.area;
    }
    return of ? is / of : 1;
  };

  // 1. The recogniser joins the text of cells next to each other to one line,
  // with one baseline, though it is not on one height.
  const cellAt = (w) => cells.findIndex((c) => inside(c, (w.bbox.x0 + w.bbox.x1) / 2, (w.bbox.y0 + w.bbox.y1) / 2));
  for (const b of cells.length ? blocks : []) {
    for (const p of b.paragraphs || []) {
      p.lines = (p.lines || []).flatMap((l) => {
        const parts = new Map();
        for (const w of l.words || []) {
          const k = cellAt(w);
          if (!parts.has(k)) parts.set(k, []);
          parts.get(k).push(w);
        }
        return parts.size < 2 ? [l] : [...parts.values()].map((list) => ({ ...l, words: list }));
      });
    }
  }
  for (const l of linesOf(blocks)) {
    // (the letters do not end where it says)
    const own = strokes.filter((s) => s.y1 - s.y0 > em * 0.35 && l.words.some((w) => inside(boxOf(w), s.cx, s.cy)));
    if (!own.length) continue;
    const { x0, y0, x1, y1 } = l.baseline;
    const off = own.map((s) => s.y1 + 1 - y0 - (x1 > x0 ? ((y1 - y0) * (s.cx - x0)) / (x1 - x0) : 0));
    const by = median(off);
    if (off.filter((d) => Math.abs(d) < em * 0.08).length < off.length / 4 && (by > em * 0.3 || by < -em * 0.15)) l.baseline = { x0, y0: y0 + by, x1, y1: y1 + by };
  }

  // 2. The cells of tables. The recogniser does not see the borders and
  // joins the text of cells next to each other.
  const done = new Set();
  for (const cell of cells) {
    const ours = strokes.filter((s) => inside(cell, s.cx, s.cy));
    if (!ours.some((s) => s.letter)) continue;
    const old = words.filter((w) => inside(cell, (w.bbox.x0 + w.bbox.x1) / 2, (w.bbox.y0 + w.bbox.y1) / 2));
    const number = barsOf(ink, ours, em);
    if (number) {
      for (const w of old) dropped.add(w);
      for (const s of ours) done.add(s);
      added.push(...blockOf(number.text, 96, number.strokes, em));
      continue;
    }
    for (const w of old) if (w.bbox.x0 < cell[0] - em * 0.4 || w.bbox.x1 > cell[2] + em * 0.4 || w.bbox.y1 - w.bbox.y0 > em * 1.7) dropped.add(w);
    const good = old.filter((w) => !dropped.has(w) && w.confidence >= (w.text.length < 3 ? 90 : 60));
    const before = share(ours, good);
    // (of a long text single words may be left as they are)
    if (before > (old.length > 12 ? 0.9 : 0.96)) {
      for (const s of ours) done.add(s);
      continue;
    }
    if (looks >= limit) break;
    const result = again(ours);
    const now = wordsOf(result);
    const after = share(ours, now.filter((w) => w.confidence >= 60));
    if (now.some((w) => LETTER.test(w.text)) && (after > before || (after === before && sureOf(now) > sureOf(old)))) {
      for (const w of old) dropped.add(w);
      added.push(...result);
      for (const s of ours) done.add(s);
    }
  }

  // 3. Ink outside of them that was not read at all.
  const kept = words.filter((w) => !dropped.has(w)).map(boxOf);
  const left = strokes.filter((s) => !done.has(s) && !kept.some((b) => inside(b, s.cx, s.cy, 1)) && !pictures.some((p) => inside(p, s.cx, s.cy, em * 0.3)));
  for (const list of clusters(left, em)) {
    if (looks >= limit) break;
    if (!list.some((s) => s.y1 - s.y0 > em * 0.35)) continue;
    // (a stroke next to a word that was read is a part of that word)
    const [x0, y0, x1, y1] = around(list);
    if (x1 - x0 < em * 1.5 && kept.some((b) => b[0] < x1 + em * 0.3 && b[2] > x0 - em * 0.3 && Math.min(b[3], y1) - Math.max(b[1], y0) > (y1 - y0) * 0.5)) continue;
    const result = again(list);
    if (wordsOf(result).some((w) => LETTER.test(w.text)) && sureOf(wordsOf(result)) >= 60) added.push(...result);
  }
  const rest = blocks.map((b) => ({ ...b, paragraphs: (b.paragraphs || []).map((p) => ({ ...p, lines: (p.lines || []).map((l) => ({ ...l, words: (l.words || []).filter((w) => !dropped.has(w)) })).filter((l) => l.words.length) })) }));
  return attach([...rest, ...added], rows, em);
}

// Digits that are taken for a sign when they stand alone.
function lone(text, height, em) {
  if (text === '$' || (text === 's' && height > em * 0.56)) return '5';
  return text === '§' ? '8' : text;
}

// Numbers made of upright bars alone in a cell (1, I, II, III, with a full
// stop or without): the recogniser takes them for all kinds of signs, their
// shape is plain. Returns { text, strokes }, null: something else.
function barsOf({ width: W, mask }, list, em) {
  const strokes = list.filter((s) => s.letter);
  const [x0, y0, x1, y1] = around(strokes);
  const h = y1 - y0 + 1;
  if (h < em * 0.5 || h > em * 0.85 || x1 - x0 > em * 1.3) return null;
  if (strokes.some((s) => s.y0 - y0 > em * 0.08 || y1 - s.y1 > em * 0.08)) return null;
  // (dirt elsewhere in the cell does not matter)
  const rest = list.filter((s) => !s.letter && s.x1 > x0 - em * 0.3 && s.x0 < x1 + em * 0.35 && s.y1 > y0 - em * 0.2 && s.y0 < y1 + em * 0.2);
  if (rest.length > 1 || rest.some((s) => s.x0 < x1 || Math.abs(s.y1 - y1) > em * 0.07)) return null;
  const runs = (y) => {
    const out = [];
    for (let x = x0, from = -1; x <= x1 + 1; x++) {
      const dark = x <= x1 && mask[y * W + x];
      if (dark && from < 0) from = x;
      if (!dark && from >= 0) {
        out.push([from, x - 1]);
        from = -1;
      }
    }
    return out;
  };
  // Between head and foot there are one to three straight stems and nothing else.
  const rows = [];
  for (let y = Math.round(y0 + h * 0.28); y <= y0 + h * 0.75; y++) rows.push(runs(y));
  const n = rows[0].length;
  if (!n || n > 3 || rows.some((r) => r.length !== n)) return null;
  const stems = rows[0].map((_, k) => [median(rows.map((r) => r[k][0])), median(rows.map((r) => r[k][1]))]);
  const loose = em * 0.045 + 1;
  if (rows.some((r) => r.some(([a, b], k) => Math.abs(a - stems[k][0]) > loose || Math.abs(b - stems[k][1]) > loose))) return null;
  const wide = stems.map(([a, b]) => b - a + 1);
  if (Math.max(...wide) > em * 0.24 || Math.min(...wide) < Math.max(...wide) * 0.6 - 1) return null;
  if (stems.some((v, k) => k && (v[0] - stems[k - 1][0] < em * 0.25 || v[0] - stems[k - 1][0] > em * 0.5))) return null;
  // How far head and foot reach out to the left and to the right of them.
  const reach = (from, to) => {
    let [a, b] = [Infinity, -1];
    for (let y = Math.round(from); y <= to; y++) {
      for (const r of runs(y)) {
        a = Math.min(a, r[0]);
        b = Math.max(b, r[1]);
      }
    }
    return [stems[0][0] - a, b - stems[n - 1][1]];
  };
  const head = reach(y0, y0 + h * 0.2);
  const foot = reach(y1 - h * 0.12, y1);
  const serif = (v) => v >= em * 0.04 && v <= em * 0.17;
  if (!serif(foot[0]) || !serif(foot[1])) return null;
  const one = n === 1 && head[0] >= em * 0.06 && head[0] < em * 0.25 && head[1] < em * 0.04;
  if (!one && !(serif(head[0]) && serif(head[1]))) return null;
  return { text: (one ? '1' : 'I'.repeat(n)) + (rest.length ? '.' : ''), strokes: [...strokes, ...rest] };
}

// A line of one word made of these strokes: its baseline is where most of
// them end.
function blockOf(text, confidence, strokes, em) {
  const [x0, y0, x1, y1] = around(strokes).map((v, k) => (k > 1 ? v + 1 : v));
  const base = median(strokes.filter((s) => s.y1 - s.y0 > em * 0.35).map((s) => s.y1 + 1)) || y1;
  const bbox = { x0, y0, x1, y1 };
  return [{ blocktype: 1, paragraphs: [{ lines: [{ baseline: { x0, y0: base, x1, y1: base }, words: [{ text, confidence, bbox }] }] }] }];
}

/** Rows of small dots, the lines to write on in a form: [{ x0, y0, x1, y1, dots }]. em: size of the letters. */
export function dotRows(strokes, em) {
  const dots = strokes.filter((s) => s.x1 - s.x0 < em * 0.2 && s.y1 - s.y0 < em * 0.2).sort((a, b) => a.x0 - b.x0);
  // (the two dots of a colon stand one above the other)
  const colon = (s, k) => {
    const pair = (o) => Math.abs(o.x0 + o.x1 - s.x0 - s.x1) < em * 0.12 && Math.abs(o.y0 - s.y0) > em * 0.2 && Math.abs(o.y0 - s.y0) < em * 0.6 && o.area < s.area * 2 && s.area < o.area * 2;
    for (let i = k - 1; i >= 0 && s.x0 - dots[i].x0 < em * 0.2; i--) if (pair(dots[i])) return true;
    for (let i = k + 1; i < dots.length && dots[i].x0 - s.x0 < em * 0.2; i++) if (pair(dots[i])) return true;
    return false;
  };
  const small = dots.filter((s, k) => !colon(s, k));
  const rows = [];
  let open = [];
  for (const s of small) {
    const y = (s.y0 + s.y1) / 2;
    open = open.filter((r) => s.x0 - r.x1 < em * 0.6);
    let row = null;
    for (const r of open) if (Math.abs(r.y - y) < em * 0.09 && s.x0 > r.x1 && (!row || r.x1 > row.x1)) row = r;
    if (!row) {
      row = { x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1, dots: [] };
      rows.push(row);
      open.push(row);
    }
    row.dots.push(s);
    row.y = y;
    row.x1 = s.x1;
    row.y0 = Math.min(row.y0, s.y0);
    row.y1 = Math.max(row.y1, s.y1);
  }
  return rows.filter((r) => r.dots.length >= 4 && even(r.dots));
}

// Whether dots were printed as a row: as far apart as each other and of one
// size, which dirt and pieces of a stamp are not.
function even(dots) {
  const gaps = dots.slice(1).map((s, k) => (s.x0 + s.x1 - dots[k].x0 - dots[k].x1) / 2);
  const [gap, area] = [median(gaps), median(dots.map((s) => s.area))];
  return gaps.filter((g) => Math.abs(g - gap) <= gap * 0.25).length >= gaps.length * 0.75 && dots.filter((s) => s.area <= area * 1.9 && s.area >= area * 0.5).length >= dots.length * 0.75;
}

// Paints the dots over; returns what was there: [[offset, r, g, b]].
function coverDots(img, ink, rows) {
  const back = [];
  for (const r of rows) {
    for (const s of r.dots) {
      for (let y = Math.max(0, s.y0 - 1); y <= Math.min(img.height - 1, s.y1 + 1); y++) {
        for (let x = Math.max(0, s.x0 - 1); x <= Math.min(img.width - 1, s.x1 + 1); x++) {
          const o = (y * img.width + x) * 4;
          back.push([o, img.data[o], img.data[o + 1], img.data[o + 2]]);
          img.data.set(ink.paperAt(x, y), o);
        }
      }
    }
  }
  return back.reverse();
}

// Puts the dotted lines into the lines of text they belong to; long ones
// that stand alone are lines of their own.
function attach(blocks, rows, em) {
  const lines = linesOf(blocks);
  const alone = [];
  for (const r of rows) {
    const text = '.'.repeat(r.dots.length);
    const middle = (r.x0 + r.x1) / 2;
    let best = null;
    for (const l of lines) {
      const { x0, y0, x1, y1 } = l.baseline;
      const base = y0 + (x1 > x0 ? ((y1 - y0) * (middle - x0)) / (x1 - x0) : 0);
      const gap = Math.min(...l.words.map((w) => Math.max(w.bbox.x0 - r.x1, r.x0 - w.bbox.x1)));
      if (Math.abs(base - r.y1) < em * 0.35 && gap < em * 2 && (!best || gap < best.gap)) best = { l, gap };
    }
    if (best) best.l.words.push({ text, confidence: 96, bbox: { x0: r.x0, y0: r.y0, x1: r.x1 + 1, y1: r.y1 + 1 } });
    else if (r.dots.length > 11) alone.push(...blockOf(text, 96, r.dots, em));
  }
  return [...blocks, ...alone];
}

// Strokes that are close enough to be one line.
function clusters(strokes, em) {
  const list = strokes.slice().sort((a, b) => a.x0 - b.x0);
  const parent = list.map((_, i) => i);
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length && list[j].x0 <= list[i].x1 + em * 0.9; j++) {
      if (list[j].y0 <= list[i].y1 + em * 0.12 && list[j].y1 >= list[i].y0 - em * 0.12) parent[root(j)] = root(i);
    }
  }
  const out = new Map();
  list.forEach((s, i) => {
    const k = root(i);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(s);
  });
  return [...out.values()];
}
