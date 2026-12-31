// From what a text recogniser found on a scanned page to lines that can be
// edited: where the ink of every word is, and which font, size, style and
// colour new text needs so that it does not stand out. Works on pixels and
// numbers only, without a browser.
import { CHARS, FACES, STROKES } from './scan-fonts.js';
import { lineInk, linePatch, measureWords, lineColors, userToLine } from './scan-ink.js';
import { isDots, splitLine, lineAlignment } from './scan-text.js';
import { applyPoint, invert } from './matrix.js';

// ------------------------------------------------------------------ fonts

const position = new Map([...CHARS].map((c, i) => [c, i]));
const tables = new Map();

function faceTable(family, style) {
  const key = `${family}/${style}`;
  if (!tables.has(key)) {
    const text = FACES[family][style];
    const n = CHARS.length;
    const at = (i, k) => parseInt(text.slice((i * 4 + k) * 3, (i * 4 + k) * 3 + 3), 36);
    const table = { advance: new Float32Array(n), left: new Float32Array(n), right: new Float32Array(n), ink: new Float32Array(n) };
    for (let i = 0; i < n; i++) {
      table.advance[i] = at(i, 0) / 1000;
      table.left[i] = at(i, 1) / 1000 - 1;
      table.right[i] = at(i, 2) / 1000 - 1;
      table.ink[i] = at(i, 3) / 10000;
    }
    tables.set(key, table);
  }
  return tables.get(key);
}

export const FAMILIES = Object.keys(FACES);
const styleName = (bold, italic) => (bold ? (italic ? 'bolditalic' : 'bold') : italic ? 'italic' : 'regular');

/**
 * Ink of a word in a font of 1 em: { left, width, area }. null for a word
 * with a letter the tables do not have.
 */
export function wordInk(family, style, text) {
  const t = faceTable(family, style);
  let x = 0;
  let lo = Infinity;
  let hi = -Infinity;
  let area = 0;
  for (const c of text) {
    const i = position.get(c);
    if (i === undefined) return null;
    if (t.right[i] > t.left[i]) {
      lo = Math.min(lo, x + t.left[i]);
      hi = Math.max(hi, x + t.right[i]);
    }
    area += t.ink[i];
    x += t.advance[i];
  }
  return hi > lo ? { left: lo, width: hi - lo, right: x - hi, area } : null;
}

// White between two letters of one word, in ems.
function letterGap(a, b) {
  const t = faceTable('Liberation Serif', 'regular');
  const [i, j] = [position.get(a), position.get(b)];
  return i === undefined || j === undefined ? 0.05 : t.advance[i] - t.right[i] + t.left[j];
}

// ------------------------------------------------------------------ reading

const median = (list) => (list.length ? list.slice().sort((a, b) => a - b)[list.length >> 1] : null);
const LETTER = /[\p{L}\p{N}]/u;
const dotted = (w) => isDots(w.t);
const weightedMedian = (pairs) => {
  if (!pairs.length) return null;
  const sorted = pairs.slice().sort((a, b) => a[0] - b[0]);
  let half = sorted.reduce((s, p) => s + p[1], 0) / 2;
  for (const [v, w] of sorted) {
    half -= w;
    if (half <= 0) return v;
  }
  return sorted[sorted.length - 1][0];
};

// Size of the font as the widths of the words tell it, with how badly they
// agree (in ems): the widths of a line fit one font, not the others.
function fitWidths(words, family, style) {
  let sum = 0;
  let sumInk = 0;
  const list = [];
  for (const w of words) {
    const m = wordInk(family, style, w.t);
    if (!m || m.width < 0.35) continue;
    list.push([w.u1 - w.u0, m.width]);
  }
  if (!list.length) return null;
  const em = weightedMedian(list.map(([w, m]) => [w / m, m]));
  for (const [w, m] of list) {
    // (one word that was misread must not decide)
    const e = Math.min(0.25, Math.abs(w / em - m));
    sum += e * e;
    sumInk += 1;
  }
  return { em, error: Math.sqrt(sum / sumInk), count: list.length };
}

/**
 * Angle of the upright strokes in degrees, positive to the right (italic:
 * 10 to 18). points: [column, height, column, height, ...]
 */
function slantOf(all) {
  if (all.length < 80) return null;
  // (a few thousand points of the ink tell it as well as all of them)
  const step = Math.max(1, Math.floor(all.length / 2 / 2500));
  const points = [];
  for (let p = 0; p + 1 < all.length; p += 2 * step) points.push(all[p], all[p + 1]);
  let best = null;
  for (let deg = -6; deg <= 24; deg += 2) {
    const k = Math.tan((deg * Math.PI) / 180);
    let lo = Infinity;
    let hi = -Infinity;
    for (let p = 0; p < points.length; p += 2) {
      const x = points[p] - points[p + 1] * k;
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    }
    const hist = new Int32Array(Math.ceil(hi - lo) + 2);
    for (let p = 0; p < points.length; p += 2) hist[Math.floor(points[p] - points[p + 1] * k - lo)]++;
    let v = 0;
    for (let i = 1; i < hist.length; i++) v += (hist[i] - hist[i - 1]) ** 2;
    if (!best || v > best[0]) best = [v, deg];
  }
  return best[1];
}

// Points (column, height above the baseline) of the ink of each word, thinned out.
function inkPoints(ink, count) {
  const { patch, owner, baseRow } = ink;
  const lists = Array.from({ length: count }, () => []);
  for (let i = 0; i < patch.width; i++) {
    const row = baseRow(i);
    for (let j = 0; j < patch.height; j++) {
      const w = owner[j * patch.width + i];
      if (w >= 0) lists[w].push(i, row - j);
    }
  }
  return lists;
}

// The part of such points that belongs to the letters without their marks.
function bodyOf(points, em) {
  const out = [];
  for (let p = 0; p < points.length; p += 2) if (points[p + 1] > -0.02 * em && points[p + 1] < 0.48 * em) out.push(points[p], points[p + 1]);
  return out;
}

const TEXT_BLOCKS = new Set([1, 2, 3, 4, 5, 6, 8]);

/**
 * Paints over an area of a page picture ([x0, y0, x1, y1] in user space)
 * with the colour around it: real text of the page, which is edited in
 * another way and must not be recognised once more.
 */
export function blankOut(img, matrix, rect) {
  const p = linePatch(img, matrix, 0, rect);
  if (!p) return;
  const { width: W, height: H, offset } = p;
  const d = img.data;
  const ring = [[], [], []];
  for (let i = 0; i < W; i++) for (const j of [0, H - 1]) for (let c = 0; c < 3; c++) ring[c].push(d[offset[j * W + i] + c]);
  for (let j = 0; j < H; j++) for (const i of [0, W - 1]) for (let c = 0; c < 3; c++) ring[c].push(d[offset[j * W + i] + c]);
  const fill = ring.map(median);
  for (let k = 0; k < offset.length; k++) for (let c = 0; c < 3; c++) d[offset[k] + c] = fill[c];
}

/**
 * Turns the result of the recogniser into lines.
 *   blocks   as Tesseract returns them (positions in pixels of img)
 *   img      the page: { width, height, data } (RGBA)
 *   matrix   user space of the page -> pixels of img
 *   rot      direction of the text (the rotation the page is shown with)
 *   texts    where the page has real text ([x0, y0, x1, y1] in user space):
 *            a line ends there, and another one starts after it
 *   rules    the straight lines of the page (findRules() in scan-rules.js)
 *            and the cells they make; they are not on the picture any more
 * Returns [{
 *   rot, base, slope, em, above, below       see scan-ink.js
 *   words: [{ t, u0, u1, conf, bold, italic }]
 *   space, align, limit, start               see layoutEdit()
 *   left, right                              ends of the ink
 *   rules                                    straight lines next to it: [[u0, v0, u1, v1]]
 *   font: { family, bold, italic }, color, paper
 *   gain                                     how much thicker (points) the scan made the strokes
 * }]
 */
export function readScanLines({ blocks, img, matrix, rot, texts = [], rules = null }) {
  const back = invert(matrix);
  const toLine = (px, py) => userToLine(rot, ...applyPoint(back, px, py));
  const corner = [toLine(0, 0), toLine(img.width, img.height)];
  const page = { left: Math.min(corner[0][0], corner[1][0]), right: Math.max(corner[0][0], corner[1][0]) };

  // 1. What was recognised, in the coordinates of the lines.
  let lines = [];
  for (const b of blocks || []) {
    if (b.blocktype !== undefined && !TEXT_BLOCKS.has(b.blocktype)) continue;
    for (const p of b.paragraphs || []) {
      for (const l of p.lines || []) {
        const words = [];
        for (const w of l.words || []) {
          // (the i of a typewriter-like print is often read as its mirror)
          const t = String(w.text || '').normalize('NFC').trim().replace(/¡(?=\p{L})/gu, 'i');
          // (words the recogniser is not sure of stay: their ink is there and
          // must not be taken for a part of the word next to them)
          if (!t || w.bbox.x1 - w.bbox.x0 < 2) continue;
          words.push({ t, conf: w.confidence, u0: toLine(w.bbox.x0, w.bbox.y1)[0], u1: toLine(w.bbox.x1, w.bbox.y1)[0], h: toLine(w.bbox.x0, w.bbox.y0)[1] - toLine(w.bbox.x0, w.bbox.y1)[1] });
        }
        if (!words.some((w) => LETTER.test(w.t) || dotted(w))) continue;
        const a = toLine(l.baseline.x0, l.baseline.y0);
        const z = toLine(l.baseline.x1, l.baseline.y1);
        const slope = z[0] - a[0] > 1 ? (z[1] - a[1]) / (z[0] - a[0]) : 0;
        lines.push({ rot, mid: (a[0] + z[0]) / 2, height: (a[1] + z[1]) / 2, slope, length: z[0] - a[0], words: words.sort((x, y) => x.u0 - y.u0) });
      }
    }
  }
  if (!lines.length) return [];
  // The baseline comes in whole pixels: over a short line its slope means
  // nothing, and the page was turned as a whole.
  for (const l of lines) {
    const read = l.words.filter((w) => LETTER.test(w.t));
    if (!read.length) continue;
    const guess = fitWidths(read, 'Liberation Serif', 'regular');
    // (a word is between half an em and an em and a quarter high; a short
    // one that was misread would ask for any size)
    const h = median(read.map((w) => w.h));
    l.em = guess && guess.em > h * 0.8 && guess.em < h * 2.4 ? guess.em : h * 1.45;
  }
  const usual = weightedMedian(lines.filter((l) => l.em).map((l) => [l.em, l.length])) || 12;
  for (const l of lines) if (!l.em) l.em = usual;
  const tilt = weightedMedian(lines.filter((l) => l.length > l.em * 4 && Math.abs(l.slope) < 0.1).map((l) => [l.slope, l.length])) || 0;
  for (const l of lines) {
    if (l.length < l.em * 11 || Math.abs(l.slope - tilt) > 0.02) l.slope = tilt;
    l.base = l.height - l.slope * l.mid;
  }
  const straight = (list) => list.map((r) => [toLine(r.x0, r.y0), toLine(r.x1, r.y1)]);
  const borders = straight(rules ? rules.down : []);
  const segments = [...borders, ...straight(rules ? rules.across : [])].map(([a, b]) => [...a, ...b]);
  const walls = texts.map(([x0, y0, x1, y1]) => {
    const a = userToLine(rot, x0, y0);
    const b = userToLine(rot, x1, y1);
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  });

  // The borders of tables that cross a line, as positions along it.
  const crossed = (l) => borders.filter(([a, b]) => Math.min(a[1], b[1]) < at(l, a[0]) + l.em * 0.15 && Math.max(a[1], b[1]) > at(l, a[0]) + l.em * 0.4).map(([a, b]) => (a[1] === b[1] ? a[0] : a[0] + ((b[0] - a[0]) * (at(l, a[0]) - a[1])) / (b[1] - a[1])));
  lines = join(lines, crossed);
  neighbours(lines);

  // 2. The ink of every word; what has none was a speck or a rule.
  const parts = [];
  for (const l of lines) {
    l.rules = segments.filter(([u0, v0, u1, v1]) => Math.max(u0, u1) > l.words[0].u0 - l.em && Math.min(u0, u1) < l.words[l.words.length - 1].u1 + l.em && Math.max(v0, v1) > at(l, (u0 + u1) / 2) - l.em && Math.min(v0, v1) < at(l, (u0 + u1) / 2) + l.em * 1.6);
    const geo = { ...l, words: l.words.map((w) => [w.u0, w.u1, dotted(w)]) };
    const ink = lineInk(img, matrix, geo);
    if (!ink) continue;
    const measured = measureWords(ink, geo);
    const points = inkPoints(ink, l.words.length);
    const colors = lineColors(img, ink);
    const words = [];
    l.words.forEach((w, k) => {
      const m = measured[k];
      if (!m || m.area < l.em * l.em * 0.004) return;
      let t = w.t;
      // (nobody begins a line with a full stop)
      if (k === 0) t = t.replace(/^[.,:;'`´·](?=\p{L}{2})/u, '');
      if (ink.dirtBefore.has(k)) t = t.replace(/^[.,:;'"`´·-]+(?=[\p{L}\p{N}(])/u, '');
      if (ink.dirtAfter.has(k)) t = t.replace(/([\p{L}\p{N})])[.,:;'"`´·-]+$/u, '$1');
      const word = { t, conf: w.conf, u0: m.u0, u1: m.u1, top: m.top, bottom: m.bottom, area: m.area, points: points[k] };
      if (dotted(w)) words.push(word);
      else words.push(...apart(withoutSpecks(word, ink, geo), ink, geo));
    });
    if (!words.length) continue;
    const beside = walls.filter((w) => w[1] < at(l, w[0]) + l.em * 0.45 && w[3] > at(l, w[0]) + l.em * 0.1);
    const cut = crossed(l);
    const stops = [...cut, ...beside.map((w) => w[0])];
    // Specks and pieces of a border at the ends of a line are no part of it.
    const junk = (w, gap) => !LETTER.test(w.t) && !dotted(w) && (w.conf < 40 || w.area < l.em * l.em * 0.006 || (gap > l.em * 0.6 && !/^[-–—+•*]$/.test(w.t)));
    for (const part of splitLine(words, { em: l.em, rules: [...cut, ...beside.map((w) => (w[0] + w[2]) / 2)] })) {
      if (!part.some((w) => LETTER.test(w.t) || dotted(w))) continue;
      while (part.length > 1 && junk(part[0], part[1].u0 - part[0].u1)) part.shift();
      while (part.length > 1 && junk(part[part.length - 1], part[part.length - 1].u0 - part[part.length - 2].u1)) part.pop();
      const left = part[0].u0;
      const right = part[part.length - 1].u1;
      const wall = stops.filter((r) => r > right - l.em * 0.2);
      parts.push({ rot, base: l.base, slope: l.slope, em: l.em, words: part, left, right, rules: l.rules, wall: wall.length ? Math.min(...wall) : null, ...colors });
    }
  }
  styles(parts, 1 / Math.hypot(matrix[0], matrix[1]));
  // Stamps, signatures and specks that were read as letters. (A few letters
  // have to be read well, unless they are where one expects them.)
  const cells = ((rules && rules.cells) || []).map(([x0, y0, x1, y1]) => [...toLine(x0, y1), ...toLine(x1, y0)]);
  for (const l of parts) {
    const u = (l.left + l.right) / 2;
    l.cell = cells.find((c) => u > c[0] && u < c[2] && at(l, u) > c[1] && at(l, u) < c[3]) || null;
  }
  lines = parts.filter((l) => {
    const read = l.words.filter((w) => !dotted(w));
    const n = read.reduce((s, w) => s + w.t.length, 0);
    if (!n) return true;
    if (n < 4 && l.em < usual * 0.55) return false;
    return read.reduce((s, w) => s + w.conf * w.t.length, 0) / n > (n < 4 && !l.cell ? 75 : l.error > 0.12 ? 62 : 45);
  });
  neighbours(lines);
  margins(lines, page);
  for (const l of lines) for (const w of l.words) delete w.points;
  return lines;
}

const at = (l, u) => l.base + l.slope * u;

// Pieces of one line that the recogniser took for lines of their own (it
// did so where the columns of a table below them begin). crossed(l): the
// borders between which a line has to stay.
function join(lines, crossed) {
  const list = lines.slice().sort((a, b) => a.words[0].u0 - b.words[0].u0);
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; ) {
      const b = list[j];
      const end = a.words[a.words.length - 1].u1;
      const start = b.words[0].u0;
      const gap = start - end;
      const near = gap < a.em * 1.1 && gap > -a.em * 0.3 && Math.abs(at(a, start) - at(b, start)) < a.em * 0.18 && a.em / b.em < 1.25 && b.em / a.em < 1.25;
      if (!near || crossed(a).some((u) => u > end - a.em * 0.1 && u < start + a.em * 0.1)) {
        j++;
        continue;
      }
      const n = a.length + b.length || 1;
      a.base = (a.base * a.length + b.base * b.length) / n;
      a.em = (a.em * a.length + b.em * b.length) / n;
      a.length = n;
      a.words.push(...b.words);
      list.splice(j, 1);
      j = i + 1;
    }
  }
  return list;
}

// The part of a word whose ink is points[from..to], with the text t.
function partOf(word, t, [from, to], ink, line) {
  const zero = ink.patch.at(0, line.base)[0];
  const own = word.points.slice(from, to);
  const heights = own.filter((_, k) => k % 2);
  return { ...word, t, points: own, u0: (own[0] - zero) / ink.patch.unit, u1: (own[own.length - 2] + 1 - zero) / ink.patch.unit, top: heights.reduce((a, b) => Math.max(a, b)) / ink.patch.unitV, bottom: (heights.reduce((a, b) => Math.min(a, b)) - 1) / ink.patch.unitV, area: (word.area * own.length) / word.points.length };
}

// Words the recogniser ran together ("cánhân"): where the ink leaves the
// room of a space the text is cut, so that the parts are as wide as their ink.
function apart(word, ink, line) {
  const { points, t } = word;
  if (t.length < 4 || word.conf < 40) return [word];
  const cuts = [0];
  for (let p = 2; p < points.length; p += 2) if (points[p] - points[p - 2] - 1 >= ink.emPx * 0.17) cuts.push(p);
  cuts.push(points.length);
  const n = cuts.length - 1;
  if (n < 2 || n > 6 || n * 2 > t.length + 1) return [word];
  const wide = cuts.slice(1).map((c, k) => points[c - 2] + 1 - points[cuts[k]]);
  const gaps = cuts.slice(1, -1).map((c) => points[c] - points[c - 2] - 1);
  const width = (a, b) => {
    const m = wordInk('Liberation Serif', 'regular', t.slice(a, b));
    return m ? m.width : 0.5 * (b - a);
  };
  const em = wide.reduce((a, b) => a + b, 0) / (width(0, t.length) - 0.06 * (n - 1));
  // best[e]: the cheapest way to share out the first e letters.
  let best = [{ sum: 0, from: [0] }];
  for (let k = 0; k < n; k++) {
    const next = [];
    for (let e = k + 1; e <= t.length - (n - 1 - k); e++) {
      for (let b = k; b < e; b++) {
        // (there is more room beside a 1 than beside other letters)
        if (!best[b] || (k && gaps[k - 1] / em < letterGap(t[b - 1], t[b]) + 0.13)) continue;
        // (a syllable has a vowel, a number or a short form in capitals has none)
        const odd = /^[^aeiouyAEIOUY\d]*$/.test(t.slice(b, e).normalize('NFD')) && /\p{Ll}/u.test(t.slice(b, e)) ? 0.05 : 0;
        const sum = best[b].sum + (wide[k] / em - width(b, e)) ** 2 + odd;
        if (!next[e] || sum < next[e].sum) next[e] = { sum, from: [...best[b].from, e] };
      }
    }
    best = next;
  }
  const end = best[t.length];
  if (!end || Math.sqrt(end.sum / n) > 0.16) return [word];
  return wide.map((_, k) => partOf(word, t.slice(end.from[k], end.from[k + 1]), [cuts[k], cuts[k + 1]], ink, line));
}

// A word whose ink falls apart into two pieces is a word and a speck (or a
// bit of a border) beside it.
function withoutSpecks(word, ink, line) {
  const { points } = word;
  const wide = ink.emPx * 0.6;
  let best = null;
  for (let from = 0, p = 2; p <= points.length; p += 2) {
    if (p < points.length && points[p] - points[p - 2] <= wide) continue;
    if (!best || p - from > best[1] - best[0]) best = [from, p];
    from = p;
  }
  if (best[1] - best[0] === points.length) return word;
  const t = word.t.replace(best[0] ? /^[^\p{L}\p{N}(]+/u : /^/, '').replace(best[1] < points.length ? /[^\p{L}\p{N}).,;:%]+$/u : /$/, '') || word.t;
  return partOf(word, t, best, ink, line);
}

// Distance of each line to the lines next to it (null: none).
function neighbours(lines) {
  for (const l of lines) {
    const left = l.words[0].u0;
    const right = l.words[l.words.length - 1].u1;
    l.above = null;
    l.below = null;
    for (const o of lines) {
      if (o === l) continue;
      const a = Math.max(left, o.words[0].u0);
      const b = Math.min(right, o.words[o.words.length - 1].u1);
      if (b <= a) continue;
      const d = at(o, (a + b) / 2) - at(l, (a + b) / 2);
      if (d > l.em * 0.4 && (l.above === null || d < l.above)) l.above = d;
      if (d < -l.em * 0.4 && (l.below === null || -d < l.below)) l.below = -d;
    }
  }
}

// How well a line (or a part of it) agrees with one face: the size its
// widths ask for, how far they are off, and how much ink there is compared
// with what the letters of that face have.
function tryFace(words, family, style) {
  const fit = fitWidths(words, family, style);
  if (!fit) return null;
  let is = 0;
  let should = 0;
  for (const w of words) {
    const m = wordInk(family, style, w.t);
    if (!m) continue;
    is += w.area;
    should += m.area;
  }
  return should > 0 ? { ...fit, ink: is / (should * fit.em * fit.em), letters: should, stroke: STROKES[family][style] } : null;
}

// Whether a word is as high as a capital letter: no mark goes beyond that,
// nothing hangs below the baseline.
const tall = (t) => /[0-9A-ZĐbdfhkl]/.test(t) && !/[\u0300-\u0323gjpqyQ,;()[\]{}|/_]/.test(t.normalize('NFD'));

// Every stroke of a scan comes out thicker (or thinner) than it was printed,
// by the same `gain` (points) all over the page: that makes a lot of
// difference to the thin strokes of a small letter, little to a bold one.
const inkOf = (face, em, gain) => Math.max(0.3, 1 + gain / (face.stroke * em));
const gainOf = (face) => (face.ink - 1) * face.stroke * face.em;

// Most scans come out a little darker than the paper was printed (points).
const USUAL_GAIN = 0.08;

// Bold or not, for all lines of a page together: the widths of the words
// speak for one of the two faces, and so does the amount of ink once it is
// known how dark the page came out. Returns that gain.
function boldLines(lines) {
  const known = lines.filter((l) => l.faces[0] && l.faces[1]);
  const byWidth = (l) => l.faces[0].count * Math.log(Math.max(0.012, l.faces[0].error) / Math.max(0.012, l.faces[1].error));
  // Darkness of the page, first from the lines whose widths are clear.
  let gain = null;
  for (let round = 0; round < 4; round++) {
    const pairs = [];
    for (const l of known) {
      const e = gain === null ? byWidth(l) : l.boldness;
      const weight = Math.min(8, Math.abs(e)) * Math.min(30, l.faces[0].letters * 10);
      if (Math.abs(e) > (round ? 1.5 : 3)) pairs.push([gainOf(l.faces[e > 0 ? 1 : 0]), weight]);
    }
    if (pairs.length) gain = weightedMedian(pairs);
    else if (gain === null) {
      // No line tells by its widths (one line on a page, a typewriter): the
      // letters are of the face for which the page came out as pages do.
      const [regular, bold] = [0, 1].map((k) => weightedMedian(known.map((l) => [gainOf(l.faces[k]), l.faces[k].letters])));
      gain = regular !== null && Math.abs(bold - USUAL_GAIN) < Math.abs(regular - USUAL_GAIN) ? bold : regular;
    }
    if (gain === null) break;
    for (const l of known) {
      const off = (face) => Math.min(3, Math.abs(Math.log(face.ink / inkOf(face, face.em, gain))) / 0.08) ** 2 / 2;
      l.boldness = byWidth(l) * 0.6 + (off(l.faces[0]) - off(l.faces[1])) * Math.min(1, l.faces[0].count / 3);
    }
  }
  for (const l of lines) l.bold = (l.boldness || 0) > 0;
  return gain === null ? 0 : gain;
}

// Font of every line. Long lines tell it by themselves, short ones follow
// the page. `pixel`: size of a pixel in the units of the lines.
function styles(lines, pixel) {
  const lettered = (l) => l.words.filter((w) => LETTER.test(w.t) && w.conf > 40);
  for (const l of lines) {
    const words = lettered(l);
    // Italic: the strokes lean. Upright words measure up to 6 degrees, italic
    // ones 8 and more, but a mark or a speck can spoil it: the word is asked
    // twice, with its marks and without them, and the line decides what one
    // of two votes is worth.
    // (Numbers do not tell: a 7 leans as it is.)
    for (const w of words) if (/\p{L}.*\p{L}/u.test(w.t)) w.lean = [w.points, bodyOf(w.points, l.em / pixel)].filter((p) => (slantOf(p) || 0) >= 8).length;
    const votes = words.filter((w) => w.lean !== undefined);
    l.italic = votes.reduce((s, w) => s + (w.lean - 1) * w.t.length, 0) > 0;
    l.fits = {};
    for (const family of FAMILIES) {
      const fits = [false, true].map((bold) => fitWidths(words, family, styleName(bold, l.italic))).filter(Boolean);
      if (fits.length) l.fits[family] = fits.reduce((a, b) => (b.error < a.error ? b : a));
    }
  }
  // (a row of I or l can be measured in one font only: it speaks for none)
  const count = (l) => Math.min(...FAMILIES.map((f) => (l.fits[f] ? l.fits[f].count : 0)));
  const cost = (l, family) => (count(l) ? Math.log(Math.max(0.006, l.fits[family].error)) * count(l) : 0);
  const total = Object.fromEntries(FAMILIES.map((f) => [f, lines.reduce((s, l) => s + cost(l, f), 0)]));
  // (no letters to speak of: printed matter is mostly set in a serif font)
  const usualFamily = FAMILIES.reduce((a, b) => (total[b] < total[a] - 1e-6 ? b : a), 'Liberation Serif');
  for (const l of lines) {
    const own = Object.keys(l.fits).reduce((a, b) => (a === null || l.fits[b].error < l.fits[a].error ? b : a), null);
    const usual = l.fits[usualFamily];
    l.family = own && usual && l.fits[own].count >= 5 && l.fits[own].error < usual.error * 0.7 ? own : usualFamily;
    l.faces = [false, true].map((bold) => tryFace(lettered(l), l.family, styleName(bold, l.italic)));
  }
  const gain = boldLines(lines);

  // How dark new text of a line has to be: like the words of the line, a
  // short one like the lines of its style. (The printed font is never quite
  // the one its letters are compared with, so every style has its own gain.)
  const look = (l) => `${l.bold} ${l.italic}`;
  const looks = new Map();
  for (const l of lines) {
    const face = l.faces[l.bold ? 1 : 0] || l.faces[0] || l.faces[1];
    if (face) {
      l.em = face.em;
      l.error = face.error;
      looks.set(look(l), [...(looks.get(look(l)) || []), [gainOf(face), face.letters]]);
    }
    l.face = face;
  }
  for (const l of lines) {
    const usual = looks.has(look(l)) ? weightedMedian(looks.get(look(l))) : gain;
    const n = l.face ? l.face.letters : 0;
    l.gain = Math.round(((n ? gainOf(l.face) * n : 0) + usual) / (n + 1) * 1000) / 1000;
    // Single words may differ from the line they are in.
    for (const w of l.words) {
      w.bold = null;
      w.italic = w.lean === undefined || w.t.length < 3 ? null : w.lean >= (l.italic ? 1 : 2);
      if (!LETTER.test(w.t) || w.conf <= 40) continue;
      const off = [false, true].map((bold) => {
        const style = styleName(bold, l.italic);
        const m = wordInk(l.family, style, w.t);
        if (!m) return null;
        const wide = Math.min(3, Math.abs((w.u1 - w.u0) / l.em - m.width) / 0.05) ** 2;
        const ink = Math.min(3, Math.abs(Math.log(w.area / (m.area * l.em * l.em) / inkOf({ stroke: STROKES[l.family][style] }, l.em, gain))) / 0.09) ** 2;
        return wide + ink;
      });
      if (off[0] === null || off[1] === null) continue;
      if (w.t.length < 3) w.heavy = off[1] < off[0];
      else w.bold = l.bold ? off[1] < off[0] + 3 : off[1] < off[0] - 3;
    }
    settle(l.words, 'bold', l.bold, (w) => w.heavy);
    settle(l.words, 'italic', l.italic, (w) => w.lean > 0);
    const share = (key) => l.words.reduce((s, w) => s + (w[key] ? w.u1 - w.u0 : 0), 0) / l.words.reduce((s, w) => s + w.u1 - w.u0, 0);
    l.font = { family: l.family, bold: share('bold') > 0.5, italic: share('italic') > 0.5 };
  }
  // Sizes: a line of several words is measured well enough, a short one
  // takes the size other lines have when it is about the same.
  for (const l of lines) {
    const ems = [];
    for (const w of lettered(l)) {
      const m = wordInk(l.family, styleName(w.bold, w.italic), w.t);
      if (m && m.width > 0.35) ems.push([(w.u1 - w.u0) / m.width, m.width]);
    }
    l.sure = ems.reduce((s, [, m]) => s + m, 0);
    if (ems.length) l.em = weightedMedian(ems);
    // (one or two digits are too narrow to tell; their height does, and it
    // shows when a short word was misread)
    const heights = l.sure < 6 ? lettered(l).filter((w) => tall(w.t)).map((w) => (w.top - w.bottom) / 0.676) : [];
    const high = median(heights);
    l.rough = l.sure < 2 || (high !== null && Math.abs(l.em / high - 1) > 0.1);
    if (l.rough && high !== null) l.em = high;
  }
  const long = lines.filter((l) => l.sure > 12);
  // The last words of a paragraph have the size of the line above them.
  for (const l of lines) {
    if (l.sure > 6) continue;
    const near = lines.filter((o) => o.words.length > 1 && o.sure > Math.max(4, l.sure) && o.left < l.right && o.right > l.left && Math.abs(o.em / l.em - 1.02) < 0.26).map((o) => [at(o, l.left) - at(l, l.left), o]).filter(([d, o]) => d > o.em * 0.9 && d < o.em * 1.7);
    if (near.length) l.em = near.reduce((a, b) => (b[0] < a[0] ? b : a))[1].em;
  }
  for (const l of lines) {
    if (l.sure > 12) continue;
    const near = long.filter((o) => Math.abs(o.em / l.em - 1) < (l.rough ? 0.12 : 0.05));
    if (near.length) l.em = weightedMedian(near.map((o) => [o.em, o.sure]));
  }
  for (const l of lines) {
    l.em = Math.round(l.em * 100) / 100;
    for (const key of ['fits', 'faces', 'face', 'family', 'bold', 'italic', 'sure', 'rough']) delete l[key];
    for (const w of l.words) {
      delete w.lean;
      delete w.heavy;
    }
  }
}

// Words that could not be told (short ones) take the style of the words on
// both sides; where these differ, or at the end of a line, what little can
// be measured decides (`hint`). A single short word that differs from both
// neighbours is a mistake more often than not.
function settle(words, key, usual, hint) {
  const known = words.map((w) => w[key]);
  const next = (i, step) => {
    for (let k = i + step; k >= 0 && k < words.length; k += step) if (known[k] !== null) return known[k];
    return null;
  };
  for (let i = 0; i < words.length; i++) {
    if (known[i] !== null) continue;
    const a = next(i, -1);
    const b = next(i, 1);
    const side = a === null ? b : b === null ? a : a === b ? a : null;
    if (side === usual || (side !== null && a !== null && b !== null)) words[i][key] = side;
    else words[i][key] = hint(words[i]) === !usual ? !usual : usual;
  }
  for (let i = 0; i < words.length; i++) {
    if (words[i][key] === usual || words[i].t.length > 4) continue;
    const a = i > 0 ? words[i - 1][key] : usual;
    const b = i + 1 < words.length ? words[i + 1][key] : usual;
    if (a === usual && b === usual) words[i][key] = usual;
  }
}

// How a line stands in the cell of a table: as the other lines of its column
// do, else as the room on both sides of it says.
function cellAlignment(l, column) {
  // (measured from the borders: a page is never quite straight)
  const ends = (o) => [o.left - o.cell[0], o.cell[2] - o.right];
  const [before, after] = ends(l);
  const same = (x, y, times = 1) => Math.abs(x - y) < l.em * 0.3 * times;
  const mates = column.map(ends).filter(([a, b]) => !(same(a, before) && same(b, after)));
  if (column.some((o) => o.cell === l.cell && same(ends(o)[1], after)) && Math.max(before, after) < l.em * 1.2 && l.right - l.left > l.em * 6) return 'justify';
  const left = mates.filter(([a]) => same(a, before)).length;
  const right = mates.filter(([, b]) => same(b, after)).length;
  const middle = mates.filter(([a, b]) => same(a - b, before - after, 2)).length;
  const even = Math.abs(before - after) < l.em;
  if (even && middle >= Math.max(1, left, right)) return 'center';
  if (left || right) return right > left && after < before ? 'right' : 'left';
  if (even && before > l.em * 0.5) return 'center';
  return after < l.em && before > l.em * 2 ? 'right' : 'left';
}

// Gaps, alignment and how far a line may grow.
function margins(lines, page) {
  const wide = lines.filter((l) => l.right - l.left > (page.right - page.left) * 0.35);
  // The right edge of the text: where most of the long lines end.
  const edges = wide.map((l) => [l.right, wide.filter((o) => Math.abs(o.right - l.right) < l.em * 0.45).length]);
  const edge = edges.length ? edges.reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] > a[0]) ? b : a)) : null;
  for (const l of lines) {
    // (without the white that belongs to the letters on both sides)
    const sides = l.words.map((w) => (dotted(w) ? null : wordInk(l.font.family, styleName(w.bold, w.italic), w.t) || { left: 0.03, right: 0.03 }));
    const gaps = l.words.slice(1).map((w, k) => (sides[k] && sides[k + 1] ? w.u0 - l.words[k].u1 - (sides[k].right + sides[k + 1].left) * l.em : null)).filter((g) => g !== null);
    l.space = gaps.length ? Math.max(median(gaps), l.em * 0.15) : l.em * 0.25;
    // The next thing on the same height, a rule, or the margin of the page.
    const next = lines.filter((o) => o !== l && o.left > l.right && Math.abs(at(o, o.left) - at(l, o.left)) < l.em * 0.5).map((o) => o.left - l.em * 0.8);
    if (l.wall !== null) next.push(l.wall - l.em * 0.2);
    if (l.cell) {
      l.align = cellAlignment(l, lines.filter((o) => o !== l && o.cell && Math.abs(o.cell[0] - l.cell[0]) < l.em * 0.5 && Math.abs(o.cell[2] - l.cell[2]) < l.em * 0.5));
      const before = lines.filter((o) => o !== l && o.cell === l.cell && o.right < l.left && Math.abs(at(o, o.right) - at(l, o.right)) < l.em * 0.5).map((o) => o.right + l.em * 0.8);
      l.start = Math.min(l.left, Math.max(l.cell[0] + l.em * 0.2, ...before));
      l.limit = Math.max(l.right, Math.min(l.cell[2] - l.em * 0.2, ...next));
    } else {
      const others = lines.filter((o) => o !== l && Math.abs(at(o, (l.left + l.right) / 2) - at(l, (l.left + l.right) / 2)) < l.em * 4);
      l.align = lineAlignment(l, others, l.em, page);
      // (the first line of a paragraph of two: its neighbours are short)
      if (l.align === 'left' && edge && edge[1] > 3 && Math.abs(l.right - edge[0]) < l.em * 0.45 && l.right - l.left > l.em * 14) l.align = 'justify';
      const margin = Math.max(edge ? edge[0] : 0, page.right - Math.max(l.em * 2, l.left - page.left));
      l.limit = Math.max(l.right, Math.min(margin, ...next));
    }
  }
  for (const l of lines) {
    delete l.wall;
    delete l.cell;
    delete l.error;
    delete l.boldness;
  }
}
