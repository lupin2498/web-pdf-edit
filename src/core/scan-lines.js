// From what a text recogniser found on a scanned page to lines that can be
// edited: where the ink of every word is, and which font, size, style and
// colour new text needs so that it does not stand out. Works on pixels and
// numbers only, without a browser.
import { CHARS, FACES, STROKES } from './scan-fonts.js';
import { lineInk, linePatch, measureWords, lineColors, userToLine } from './scan-ink.js';
import { splitLine, lineAlignment } from './scan-text.js';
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
  return hi > lo ? { left: lo, width: hi - lo, area } : null;
}

// ------------------------------------------------------------------ reading

const median = (list) => (list.length ? list.slice().sort((a, b) => a - b)[list.length >> 1] : null);
const LETTER = /[\p{L}\p{N}]/u;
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

// Vertical rules (of a table) that cross a line, as positions along it.
function verticalRules(ink, line) {
  const { patch, rule, baseRow, emV } = ink;
  const zero = patch.at(0, line.base)[0];
  const out = [];
  let from = -1;
  for (let i = 0; i <= patch.width; i++) {
    let n = 0;
    if (i < patch.width) {
      const row = baseRow(i);
      for (let j = Math.max(0, Math.floor(row - emV * 0.8)); j < Math.min(patch.height, Math.ceil(row + emV * 0.15)); j++) n += rule[j * patch.width + i];
    }
    if (n > emV * 0.7) {
      if (from < 0) from = i;
    } else if (from >= 0) {
      out.push(((from + i) / 2 - zero) / patch.unit);
      from = -1;
    }
  }
  return out;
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
 * Returns [{
 *   rot, base, slope, em, above, below       see scan-ink.js
 *   words: [{ t, u0, u1, conf, bold, italic }]
 *   space, align, limit                      see layoutEdit()
 *   left, right                              ends of the ink
 *   font: { family, bold, italic }, color, paper
 *   gain                                     how much thicker (points) the scan made the strokes
 * }]
 */
export function readScanLines({ blocks, img, matrix, rot, texts = [] }) {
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
          const t = String(w.text || '').normalize('NFC').trim();
          // (words the recogniser is not sure of stay: their ink is there and
          // must not be taken for a part of the word next to them)
          if (!t || w.bbox.x1 - w.bbox.x0 < 2) continue;
          words.push({ t, conf: w.confidence, u0: toLine(w.bbox.x0, w.bbox.y1)[0], u1: toLine(w.bbox.x1, w.bbox.y1)[0], h: toLine(w.bbox.x0, w.bbox.y0)[1] - toLine(w.bbox.x0, w.bbox.y1)[1] });
        }
        if (!words.some((w) => LETTER.test(w.t))) continue;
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
    const guess = fitWidths(l.words, 'Liberation Serif', 'regular');
    l.em = guess ? guess.em : (median(l.words.map((w) => w.h)) || 12) * 1.3;
  }
  const tilt = weightedMedian(lines.filter((l) => l.length > l.em * 4 && Math.abs(l.slope) < 0.1).map((l) => [l.slope, l.length])) || 0;
  for (const l of lines) {
    if (l.length < l.em * 11 || Math.abs(l.slope - tilt) > 0.02) l.slope = tilt;
    l.base = l.height - l.slope * l.mid;
  }
  neighbours(lines);
  const walls = texts.map(([x0, y0, x1, y1]) => {
    const a = userToLine(rot, x0, y0);
    const b = userToLine(rot, x1, y1);
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  });

  // 2. The ink of every word; what has none was a speck or a rule.
  const parts = [];
  for (const l of lines) {
    const geo = { ...l, words: l.words.map((w) => [w.u0, w.u1]) };
    const ink = lineInk(img, matrix, geo);
    if (!ink) continue;
    const measured = measureWords(ink, geo);
    const points = inkPoints(ink, l.words.length);
    const colors = lineColors(img, ink);
    const words = [];
    l.words.forEach((w, k) => {
      const m = measured[k];
      if (!m || m.area < l.em * l.em * 0.004) return;
      words.push({ t: w.t, conf: w.conf, u0: m.u0, u1: m.u1, top: m.top, bottom: m.bottom, area: m.area, points: points[k] });
    });
    if (!words.length) continue;
    const beside = walls.filter((w) => w[1] < at(l, w[0]) + l.em * 0.45 && w[3] > at(l, w[0]) + l.em * 0.1);
    const rules = verticalRules(ink, geo);
    const stops = [...rules, ...beside.map((w) => w[0])];
    for (const part of splitLine(words, { em: l.em, rules: [...rules, ...beside.map((w) => (w[0] + w[2]) / 2)] })) {
      if (!part.some((w) => LETTER.test(w.t))) continue;
      const left = part[0].u0;
      const right = part[part.length - 1].u1;
      const wall = stops.filter((r) => r > right - l.em * 0.2);
      parts.push({ rot, base: l.base, slope: l.slope, em: l.em, words: part, left, right, wall: wall.length ? Math.min(...wall) : null, ...colors });
    }
  }
  styles(parts, 1 / Math.hypot(matrix[0], matrix[1]));
  // Stamps, signatures and specks that were read as letters.
  lines = parts.filter((l) => {
    const n = l.words.reduce((s, w) => s + w.t.length, 0);
    const sure = l.words.reduce((s, w) => s + w.conf * w.t.length, 0) / n;
    return sure > (l.error > 0.12 ? 62 : 45);
  });
  neighbours(lines);
  margins(lines, page);
  for (const l of lines) for (const w of l.words) delete w.points;
  return lines;
}

const at = (l, u) => l.base + l.slope * u;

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

// Every stroke of a scan comes out thicker (or thinner) than it was printed,
// by the same `gain` (points) all over the page: that makes a lot of
// difference to the thin strokes of a small letter, little to a bold one.
const inkOf = (face, em, gain) => Math.max(0.3, 1 + gain / (face.stroke * em));
const gainOf = (face) => (face.ink - 1) * face.stroke * face.em;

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
    gain = pairs.length ? weightedMedian(pairs) : gain === null ? weightedMedian(known.map((l) => [gainOf(l.faces[0]), l.faces[0].letters])) : gain;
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
    for (const w of words) if (w.t.length > 1) w.lean = [w.points, bodyOf(w.points, l.em / pixel)].filter((p) => (slantOf(p) || 0) >= 8).length;
    const votes = words.filter((w) => w.lean !== undefined);
    l.italic = votes.reduce((s, w) => s + (w.lean - 1) * w.t.length, 0) > 0;
    l.fits = {};
    for (const family of FAMILIES) {
      const fits = [false, true].map((bold) => fitWidths(words, family, styleName(bold, l.italic))).filter(Boolean);
      if (fits.length) l.fits[family] = fits.reduce((a, b) => (b.error < a.error ? b : a));
    }
  }
  const cost = (l, family) => (l.fits[family] ? Math.log(Math.max(0.006, l.fits[family].error)) * l.fits[family].count : 0);
  const total = Object.fromEntries(FAMILIES.map((f) => [f, lines.reduce((s, l) => s + cost(l, f), 0)]));
  // (no letters to speak of: printed matter is mostly set in a serif font)
  const usualFamily = FAMILIES.reduce((a, b) => (total[b] < total[a] - 1e-6 ? b : a), 'Liberation Serif');
  for (const l of lines) {
    const own = Object.keys(l.fits).reduce((a, b) => (a === null || l.fits[b].error < l.fits[a].error ? b : a), null);
    l.family = own && own !== usualFamily && l.fits[own].count >= 5 && l.fits[own].error < l.fits[usualFamily].error * 0.7 ? own : usualFamily;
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
    if (ems.length) l.em = weightedMedian(ems);
    l.sure = ems.reduce((s, [, m]) => s + m, 0);
  }
  const long = lines.filter((l) => l.sure > 12);
  for (const l of lines) {
    if (l.sure > 12) continue;
    const near = long.filter((o) => Math.abs(o.em / l.em - 1) < 0.05);
    if (near.length) l.em = weightedMedian(near.map((o) => [o.em, o.sure]));
  }
  for (const l of lines) {
    l.em = Math.round(l.em * 100) / 100;
    for (const key of ['fits', 'faces', 'face', 'family', 'bold', 'italic', 'sure']) delete l[key];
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

// Gaps, alignment and how far a line may grow.
function margins(lines, page) {
  const wide = lines.filter((l) => l.right - l.left > (page.right - page.left) * 0.35);
  // The right edge of the text: where most of the long lines end.
  const edges = wide.map((l) => [l.right, wide.filter((o) => Math.abs(o.right - l.right) < l.em * 0.45).length]);
  const edge = edges.length ? edges.reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] > a[0]) ? b : a)) : null;
  for (const l of lines) {
    const gaps = l.words.slice(1).map((w, k) => w.u0 - l.words[k].u1);
    l.space = gaps.length ? median(gaps) : l.em * 0.27;
    const others = lines.filter((o) => o !== l && Math.abs(at(o, (l.left + l.right) / 2) - at(l, (l.left + l.right) / 2)) < l.em * 4);
    l.align = lineAlignment(l, others, l.em, page);
    // (the first line of a paragraph of two: its neighbours are short)
    if (l.align === 'left' && edge && edge[1] > 3 && Math.abs(l.right - edge[0]) < l.em * 0.45 && l.right - l.left > l.em * 14) l.align = 'justify';
    // The next thing on the same height, a rule, or the margin of the page.
    const next = lines.filter((o) => o !== l && o.left > l.right && Math.abs(at(o, o.left) - at(l, o.left)) < l.em * 0.5).map((o) => o.left - l.em * 0.8);
    if (l.wall !== null) next.push(l.wall - l.em * 0.2);
    const margin = Math.max(edge ? edge[0] : 0, page.right - Math.max(l.em * 2, l.left - page.left));
    l.limit = Math.max(l.right, Math.min(margin, ...next));
    delete l.wall;
    delete l.error;
    delete l.boldness;
  }
}
