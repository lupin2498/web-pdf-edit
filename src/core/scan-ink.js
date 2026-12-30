// The ink of a scanned page: finds the strokes of single words in a line of
// text, takes them off the paper and moves them along the line. Works on
// plain RGBA pixels ({ width, height, data }), without a browser.
//
// A line of text is described in its own coordinates, in PDF units: u runs
// along the text, v upwards (see lineToUser). `line` below is
//   { rot, base, slope, em, above, below, words: [[u0, u1], ...] }
// base   v of the baseline at u = 0
// slope  rise of the baseline per unit (a page is never scanned quite straight)
// em     size of the font
// above / below  distance to the baselines of the lines next to it, or null
// words  where the ink of each word starts and ends, from left to right

/** Point of a line of text (u along it, v upwards) in the user space of the page. */
export function lineToUser(rot, u, v) {
  switch (((rot % 360) + 360) % 360) {
    case 90:
      return [-v, u];
    case 180:
      return [-u, -v];
    case 270:
      return [v, -u];
    default:
      return [u, v];
  }
}

/** The opposite of lineToUser(). */
export function userToLine(rot, x, y) {
  switch (((rot % 360) + 360) % 360) {
    case 90:
      return [y, -x];
    case 180:
      return [-x, -y];
    case 270:
      return [-y, x];
    default:
      return [x, y];
  }
}

/** User-space rectangle around a rectangle given in the coordinates of a line. */
export function lineRectToUser(rot, [u0, v0, u1, v1]) {
  const a = lineToUser(rot, u0, v0);
  const b = lineToUser(rot, u1, v1);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}

const baselineAt = (line, u) => line.base + (line.slope || 0) * u;

/** User-space rectangle a line of text takes up, with some room around it. */
export function lineBounds(line) {
  const u0 = line.words[0][0] - line.em;
  const u1 = line.words[line.words.length - 1][1] + line.em;
  const v = [baselineAt(line, u0), baselineAt(line, u1)];
  return lineRectToUser(line.rot, [u0, Math.min(...v) - line.em * 0.4, u1, Math.max(...v) + line.em * 1.2]);
}

// Heights above the baseline, in ems, between which the letters without
// their marks lie: whatever has ink there is part of the line.
const BODY_LOW = 0.08;
const BODY_HIGH = 0.4;

/**
 * How far above and below its baseline (in ems) ink still belongs to a line.
 * Vietnamese capitals with two marks reach 0.95 em up, the dot below hangs
 * 0.2 em down; with single spacing the marks of neighbouring lines get as
 * close as that, so the limits give way to the line next to it.
 */
export function lineReach(line) {
  const up = line.above ? Math.min(1.12, line.above / line.em - 0.24) : 1.12;
  const down = line.below ? Math.min(0.34, line.below / line.em - 0.9) : 0.34;
  return { up: Math.max(0.72, up), down: Math.max(0.2, down) };
}

/**
 * The part of an image around a line of text, turned so that the text runs
 * to the right: column i along u, row j downwards. `matrix` maps user space
 * to the pixels of the image. No pixel is resampled: every cell of the
 * patch is one pixel of the image (`offset`: its place in img.data).
 * Returns null when the line does not touch the image.
 */
export function linePatch(img, matrix, rot, [u0, v0, u1, v1]) {
  const [a, b, c, d, e, f] = matrix;
  const toPixel = (u, v) => {
    const [x, y] = lineToUser(rot, u, v);
    return [a * x + c * y + e, b * x + d * y + f];
  };
  const o = toPixel(0, 0);
  const pu = toPixel(1, 0);
  const pv = toPixel(0, 1);
  const ux = pu[0] - o[0];
  const uy = pu[1] - o[1];
  const vx = pv[0] - o[0];
  const vy = pv[1] - o[1];
  const swap = Math.abs(uy) > Math.abs(ux);
  const corners = [toPixel(u0, v0), toPixel(u1, v0), toPixel(u1, v1), toPixel(u0, v1)];
  const X0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[0]))));
  const X1 = Math.min(img.width, Math.ceil(Math.max(...corners.map((p) => p[0]))));
  const Y0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[1]))));
  const Y1 = Math.min(img.height, Math.ceil(Math.max(...corners.map((p) => p[1]))));
  if (X1 - X0 < 2 || Y1 - Y0 < 2) return null;
  // Directions of i (+u) and j (-v) on the axes of the image.
  const iForward = swap ? uy > 0 : ux > 0;
  const jForward = swap ? vx < 0 : vy < 0;
  const W = swap ? Y1 - Y0 : X1 - X0;
  const H = swap ? X1 - X0 : Y1 - Y0;
  const offset = new Int32Array(W * H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      let x;
      let y;
      if (swap) {
        y = iForward ? Y0 + i : Y1 - 1 - i;
        x = jForward ? X0 + j : X1 - 1 - j;
      } else {
        x = iForward ? X0 + i : X1 - 1 - i;
        y = jForward ? Y0 + j : Y1 - 1 - j;
      }
      offset[j * W + i] = (y * img.width + x) * 4;
    }
  }
  const at = (u, v) => {
    const [px, py] = toPixel(u, v);
    if (swap) return [iForward ? py - Y0 : Y1 - py, jForward ? px - X0 : X1 - px];
    return [iForward ? px - X0 : X1 - px, jForward ? py - Y0 : Y1 - py];
  };
  return { width: W, height: H, offset, at, unit: swap ? Math.abs(uy) : Math.abs(ux), unitV: swap ? Math.abs(vx) : Math.abs(vy) };
}

const luma = (d, o) => (d[o] * 77 + d[o + 1] * 151 + d[o + 2] * 28) >> 8;

/**
 * Splits grey values into paper and ink (Otsu). Returns null when there are
 * no two kinds of pixels to tell apart (an empty piece of paper).
 * `dark` is false for light text on a dark ground.
 */
export function inkThreshold(gray) {
  const hist = new Uint32Array(256);
  for (let k = 0; k < gray.length; k++) hist[gray[k]]++;
  const n = gray.length;
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let w0 = 0;
  let s0 = 0;
  let best = -1;
  let t = 128;
  for (let v = 0; v < 255; v++) {
    w0 += hist[v];
    s0 += v * hist[v];
    const w1 = n - w0;
    if (!w0 || !w1) continue;
    const diff = s0 / w0 - (sum - s0) / w1;
    const between = w0 * w1 * diff * diff;
    if (between > best) {
      best = between;
      t = v;
    }
  }
  let nLow = 0;
  let sLow = 0;
  for (let v = 0; v <= t; v++) {
    nLow += hist[v];
    sLow += v * hist[v];
  }
  if (!nLow || nLow === n) return null;
  const low = sLow / nLow;
  const high = (sum - sLow) / (n - nLow);
  if (high - low < 40) return null;
  const dark = nLow <= n - nLow;
  return { t, dark, ink: dark ? low : high, paper: dark ? high : low };
}

// Long straight strokes: rules of tables, underlines, the frame of a form.
// They are no text and stay where they are. Letters that touch each other
// make runs of up to two ems along the baseline, a letter with its marks
// makes one of up to 1.2 ems upwards.
function markRules(mask, W, H, em) {
  const rule = new Uint8Array(W * H);
  const alongMin = Math.round(em * 3);
  const upMin = Math.round(em * 1.6);
  const thick = Math.max(3, Math.round(em * 0.16));
  const heightAt = (i, j) => {
    let up = 0;
    while (j - up - 1 >= 0 && mask[(j - up - 1) * W + i] && up <= thick) up++;
    let down = 0;
    while (j + down + 1 < H && mask[(j + down + 1) * W + i] && down <= thick) down++;
    return up + down + 1;
  };
  const widthAt = (i, j) => {
    let l = 0;
    while (i - l - 1 >= 0 && mask[j * W + i - l - 1] && l <= thick) l++;
    let r = 0;
    while (i + r + 1 < W && mask[j * W + i + r + 1] && r <= thick) r++;
    return l + r + 1;
  };
  for (let j = 0; j < H; j++) {
    // (two rows together: a rule that is not quite level steps from row to row)
    const next = j + 1 < H ? W : 0;
    for (let i = 0; i < W; ) {
      if (!mask[j * W + i] && !mask[j * W + next + i]) {
        i++;
        continue;
      }
      let k = i;
      while (k < W && (mask[j * W + k] || mask[j * W + next + k])) k++;
      if (k - i >= alongMin) {
        let thin = 0;
        let seen = 0;
        for (let x = i; x < k; x += Math.max(1, Math.floor((k - i) / 24))) {
          const y = mask[j * W + x] ? j : j + 1;
          if (heightAt(x, y) <= thick) thin++;
          seen++;
        }
        if (thin >= seen * 0.6) {
          for (let x = i; x < k; x++) {
            for (const y of next ? [j, j + 1] : [j]) if (mask[y * W + x] && heightAt(x, y) <= thick) rule[y * W + x] = 1;
          }
        }
      }
      i = k;
    }
  }
  for (let i = 0; i < W; i++) {
    const next = i + 1 < W ? 1 : 0;
    for (let j = 0; j < H; ) {
      if (!mask[j * W + i] && !mask[j * W + i + next]) {
        j++;
        continue;
      }
      let k = j;
      while (k < H && (mask[k * W + i] || mask[k * W + i + next])) k++;
      if (k - j >= upMin) {
        let thin = 0;
        let seen = 0;
        for (let y = j; y < k; y += Math.max(1, Math.floor((k - j) / 24))) {
          const x = mask[y * W + i] ? i : i + 1;
          if (widthAt(x, y) <= thick) thin++;
          seen++;
        }
        if (thin >= seen * 0.6) {
          for (let y = j; y < k; y++) {
            for (const x of next ? [i, i + 1] : [i]) if (mask[y * W + x] && widthAt(x, y) <= thick) rule[y * W + x] = 1;
          }
        }
      }
      j = k;
    }
  }
  return rule;
}

// The same for the straight lines that are known from the page as a whole
// ([u0, v0, u1, v1]): next to a single digit in the cell of a table there is
// too little of a border to tell it from a dash.
function markKnownRules(rule, mask, { width: W, height: H, at, unit }, segments) {
  const reach = Math.max(2, Math.round(unit * 1.1));
  const thick = Math.max(3, Math.round(unit * 2.4));
  for (const [u0, v0, u1, v1] of segments) {
    let [a0, c0] = at(u0, v0);
    let [a1, c1] = at(u1, v1);
    // a: along the rule, c: across it.
    const flat = Math.abs(a1 - a0) >= Math.abs(c1 - c0);
    if (!flat) [a0, c0, a1, c1] = [c0, a0, c1, a1];
    const size = flat ? W : H;
    const depth = flat ? H : W;
    const index = flat ? (a, c) => c * W + a : (a, c) => a * W + c;
    const dark = (a, c) => c >= 0 && c < depth && mask[index(a, c)] === 1;
    const place = (a) => c0 + ((c1 - c0) * (a + 0.5 - a0)) / (a1 - a0 || 1) - 0.5;
    const seen = [];
    const hidden = [];
    for (let a = Math.max(0, Math.floor(Math.min(a0, a1))); a <= Math.min(size - 1, Math.ceil(Math.max(a0, a1))); a++) {
      const middle = Math.round(place(a));
      let c = null;
      for (let r = 0; r <= reach && c === null; r++) c = dark(a, middle - r) ? middle - r : dark(a, middle + r) ? middle + r : null;
      if (c === null) continue;
      let [from, to] = [c, c];
      while (dark(a, from - 1)) from--;
      while (dark(a, to + 1)) to++;
      if (to - from < thick) {
        seen.push([(from + to) / 2 - place(a), to - from + 1]);
        for (let k = from; k <= to; k++) rule[index(a, k)] = 1;
      } else hidden.push(a);
    }
    if (!seen.length) continue;
    // Where a letter touches it, it is as thick as elsewhere.
    const [off, wide] = [median(seen.map((v) => v[0])), median(seen.map((v) => v[1]))];
    for (const a of hidden) {
      const from = Math.round(place(a) + off - (wide - 1) / 2);
      for (let k = from; k < from + wide; k++) if (dark(a, k)) rule[index(a, k)] = 1;
    }
  }
}

// Connected strokes (8 neighbours) of the pixels where mask is set and skip is not.
function connected(mask, skip, W, H) {
  const labels = new Int32Array(W * H).fill(-1);
  const list = [];
  const stack = [];
  for (let start = 0; start < W * H; start++) {
    if (!mask[start] || skip[start] || labels[start] >= 0) continue;
    const id = list.length;
    const s = { x0: W, y0: H, x1: -1, y1: -1, area: 0, sx: 0, sy: 0 };
    list.push(s);
    labels[start] = id;
    stack.push(start);
    while (stack.length) {
      const k = stack.pop();
      const x = k % W;
      const y = (k - x) / W;
      s.area++;
      s.sx += x;
      s.sy += y;
      if (x < s.x0) s.x0 = x;
      if (x > s.x1) s.x1 = x;
      if (y < s.y0) s.y0 = y;
      if (y > s.y1) s.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const q = yy * W + xx;
          if (mask[q] && !skip[q] && labels[q] < 0) {
            labels[q] = id;
            stack.push(q);
          }
        }
      }
    }
  }
  return { labels, list };
}

// The recogniser tells only roughly where a word ends: the borders between
// the words of a line (columns, from left to right) are moved to the white
// gaps on the picture, a gap of its own for each, as near as possible.
function wordBorders(middles, { labels, W, H, baseRow, emPx, emV }) {
  if (!middles.length) return middles;
  // White columns: between the letters as a whole, else at half their
  // height, where slanted letters do not hang over each other.
  const gaps = [];
  for (const [high, extra] of [[0.7, 0], [0.42, 0.06]]) {
    const known = gaps.length;
    let from = -1;
    for (let i = 0; i <= W; i++) {
      let white = i < W;
      if (white) {
        const row = baseRow(i);
        for (let j = Math.max(0, Math.round(row - high * emV)); white && j < Math.min(H, Math.round(row + 0.02 * emV)); j++) if (labels[j * W + i] >= 0) white = false;
      }
      if (white && from < 0) from = i;
      if (white || from < 0) continue;
      const [x0, x1] = [from, i];
      from = -1;
      if (gaps.slice(0, known).some((g) => g.x0 < x1 && g.x1 > x0)) continue;
      // (between two letters of a word there is less room than between words)
      gaps.push({ x0, x1, at: (x0 + x1) / 2, cost: extra + Math.max(0, 0.13 - (x1 - x0) / emPx) * 5 });
    }
  }
  // For words that touch: the border as it was told.
  middles.forEach((m, k) => gaps.push({ at: m, cost: 0.45, only: k }));
  gaps.sort((g, h) => g.at - h.at);
  // The cheapest choice for all borders, with each to the right of the one before.
  let best = [];
  middles.forEach((m, k) => {
    let before = k ? null : { sum: 0 };
    best = gaps.map((g, n) => {
      const last = k && n ? best[n - 1] : null;
      if (last && (!before || last.sum < before.sum)) before = last;
      return before && (g.only === undefined || g.only === k) ? { sum: before.sum + g.cost + Math.abs(g.at - m) / emPx, at: g.at, before } : null;
    });
  });
  const out = [];
  for (let c = best.filter(Boolean).reduce((x, y) => (y.sum < x.sum ? y : x)); c.before; c = c.before) out.unshift(c.at);
  return out;
}

/**
 * The strokes of one line of text on an image.
 * Returns null where the image has no ink there, otherwise
 * { patch, threshold, mask, rule, owner, words } with
 *   owner  per cell of the patch: index of the word its ink belongs to, or -1
 *   words  [{ i0, i1, top, bottom, area } | null]: the ink found of each word
 *          (columns of the patch; top and bottom in heights above the baseline)
 */
export function lineInk(img, matrix, line, { extra = 0.6 } = {}) {
  const { em, words } = line;
  if (!words.length) return null;
  const reach = lineReach(line);
  const u0 = words[0][0] - em * extra;
  const u1 = words[words.length - 1][1] + em * extra;
  // Wide enough to see a neighbouring stroke as a whole.
  const bases = [baselineAt(line, u0), baselineAt(line, u1)];
  const patch = linePatch(img, matrix, line.rot, [u0, Math.min(...bases) - em * 0.75, u1, Math.max(...bases) + em * 1.45]);
  if (!patch) return null;
  const { width: W, height: H, offset } = patch;
  const d = img.data;
  const gray = new Uint8Array(W * H);
  for (let k = 0; k < gray.length; k++) gray[k] = luma(d, offset[k]);
  const threshold = inkThreshold(gray);
  if (!threshold) return null;
  const mask = new Uint8Array(W * H);
  let count = 0;
  let coloured = 0;
  for (let k = 0; k < gray.length; k++) {
    if (threshold.dark ? gray[k] <= threshold.t : gray[k] > threshold.t) {
      mask[k] = 1;
      count++;
      if (saturation(d, offset[k]) > 70) coloured++;
    }
  }
  // Black print under a red stamp or a blue signature: the coloured strokes
  // are not part of the text.
  const plain = coloured < count * 0.4;
  if (plain && coloured) for (let k = 0; k < gray.length; k++) if (mask[k] && saturation(d, offset[k]) > 70) mask[k] = 0;

  const emPx = em * patch.unit;
  const rule = markRules(mask, W, H, emPx);
  if (line.rules) markKnownRules(rule, mask, patch, line.rules);
  const { labels, list } = connected(mask, rule, W, H);

  // Row of the baseline in each column.
  const p0 = patch.at(u0, bases[0]);
  const p1 = patch.at(u1, bases[1]);
  const k = (p1[1] - p0[1]) / Math.max(1, p1[0] - p0[0]);
  const baseRow = (i) => p0[1] + k * (i + 0.5 - p0[0]);
  const emV = em * patch.unitV;
  const upMax = reach.up * emV;
  const downMax = reach.down * emV;

  // Between two words the border runs in the middle of the gap.
  const middles = [];
  for (let w = 0; w + 1 < words.length; w++) middles.push(patch.at((words[w][1] + words[w + 1][0]) / 2, line.base)[0]);
  const edges = wordBorders(middles, { labels, W, H, baseRow, emPx, emV });
  const left = patch.at(words[0][0] - em * 0.3, line.base)[0];
  const right = patch.at(words[words.length - 1][1] + em * 0.3, line.base)[0];
  const cellOf = (x) => {
    if (x < left || x > right) return -1;
    let w = 0;
    while (w < edges.length && x >= edges[w]) w++;
    return w;
  };
  // Dirt beside a word is no part of it: smaller than a full stop, and too
  // far from the letters to be a piece of one.
  const tiny = (s) => Math.max((s.x1 - s.x0 + 1) / emPx, (s.y1 - s.y0 + 1) / emV) < 0.075;
  const letters = list.filter((s) => !tiny(s));
  const far = emPx * 0.15;
  // Owner of a whole stroke: a word, -1 (not of this line) or -2 (it runs
  // through several words or lines: decided pixel by pixel).
  const dirt = [];
  const own = list.map((s) => {
    if (tiny(s) && !letters.some((o) => o.x0 - s.x1 < far && s.x0 - o.x1 < far)) {
      // (a dotted line is made of them)
      const w = cellOf(s.x0 + 0.5);
      if (w < 0 || !words[w][2]) {
        dirt.push([w, s.x0]);
        return -1;
      }
    }
    const cx = s.sx / s.area + 0.5;
    const cy = s.sy / s.area + 0.5;
    const row = baseRow(cx);
    const top = row - s.y0;
    const bottom = row - (s.y1 + 1);
    const centre = row - cy;
    const body = top > BODY_LOW * emV && bottom < BODY_HIGH * emV;
    // A short stroke right below the letters is an underline.
    if (!body && top < 0.02 * emV && s.y1 - s.y0 + 1 <= Math.max(2, 0.14 * emV) && s.x1 - s.x0 + 1 > 0.55 * emPx) return -1;
    if (!body && (centre > upMax || centre < -downMax)) return -1;
    const wide = cellOf(s.x0 + 0.5) !== cellOf(s.x1 + 0.5) && s.x1 - s.x0 > 0.5 * emPx;
    if (body && (top > upMax + 0.12 * emV || bottom < -downMax - 0.12 * emV || wide)) return -2;
    return cellOf(cx);
  });
  const owner = new Int16Array(W * H).fill(-1);
  const found = words.map(() => null);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const q = j * W + i;
      const id = labels[q];
      if (id < 0) continue;
      let w = own[id];
      const height = baseRow(i) - (j + 0.5);
      if (w === -2) w = height > upMax || height < -downMax ? -1 : cellOf(i + 0.5);
      if (w < 0) continue;
      owner[q] = w;
      const f = found[w] || (found[w] = { i0: W, i1: -1, top: -Infinity, bottom: Infinity, area: 0 });
      if (i < f.i0) f.i0 = i;
      if (i > f.i1) f.i1 = i;
      if (height > f.top) f.top = height;
      if (height < f.bottom) f.bottom = height;
      f.area++;
    }
  }
  // (which words had some on their left, on their right: it may have been
  // read as a full stop)
  const beside = (test) => new Set(dirt.filter(([w, i]) => w >= 0 && found[w] && test(i, found[w])).map(([w]) => w));
  return { patch, threshold, mask, rule, owner, words: found, gray, baseRow, emPx, emV, plain, dirtBefore: beside((i, f) => i < f.i0), dirtAfter: beside((i, f) => i > f.i1) };
}

function saturation(d, o) {
  const r = d[o];
  const g = d[o + 1];
  const b = d[o + 2];
  return Math.max(r, g, b) - Math.min(r, g, b);
}

const median = (list) => {
  if (!list.length) return null;
  const s = list.sort((x, y) => x - y);
  return s[s.length >> 1];
};

// What the paper looks like in every cell of a patch: colours of the pixels
// without ink nearby, smoothed over squares of about half an em, plus the
// grain of the paper (taken from such pixels, so that a filled spot does not
// stand out as a flat patch).
function paperOf(img, ink, near) {
  const { patch, threshold } = ink;
  const { width: W, height: H, offset } = patch;
  const d = img.data;
  const cell = Math.max(8, Math.round(ink.emPx * 0.6));
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  const grid = new Array(cols * rows).fill(null);
  const all = [[], [], []];
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const s = [[], [], []];
      for (let j = cy * cell; j < Math.min(H, (cy + 1) * cell); j++) {
        for (let i = cx * cell; i < Math.min(W, (cx + 1) * cell); i++) {
          const q = j * W + i;
          if (near[q] || ink.mask[q]) continue;
          const o = offset[q];
          for (let c = 0; c < 3; c++) s[c].push(d[o + c]);
        }
      }
      if (s[0].length < 12) continue;
      const m = s.map(median);
      grid[cy * cols + cx] = m;
      for (let c = 0; c < 3; c++) all[c].push(m[c]);
    }
  }
  const fallback = all[0].length ? all.map(median) : [threshold.paper, threshold.paper, threshold.paper];
  // Squares full of ink take the colour of the squares around them.
  const filled = grid.map((m, k) => {
    if (m) return m;
    const x = k % cols;
    const y = (k - x) / cols;
    for (let r = 1; r < Math.max(cols, rows); r++) {
      const ring = [[], [], []];
      for (let yy = Math.max(0, y - r); yy <= Math.min(rows - 1, y + r); yy++) {
        for (let xx = Math.max(0, x - r); xx <= Math.min(cols - 1, x + r); xx++) {
          const g = grid[yy * cols + xx];
          if (g) for (let c = 0; c < 3; c++) ring[c].push(g[c]);
        }
      }
      if (ring[0].length) return ring.map(median);
    }
    return fallback;
  });
  const at = (i, j, c) => {
    const x = Math.max(0, Math.min(cols - 1, (i + 0.5) / cell - 0.5));
    const y = Math.max(0, Math.min(rows - 1, (j + 0.5) / cell - 0.5));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(cols - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    return (filled[y0 * cols + x0][c] * (1 - fx) + filled[y0 * cols + x1][c] * fx) * (1 - fy) + (filled[y1 * cols + x0][c] * (1 - fx) + filled[y1 * cols + x1][c] * fx) * fy;
  };
  const clean = [];
  for (let q = 0; q < W * H; q += 7) if (!near[q] && !ink.mask[q]) clean.push(q);
  let seed = 1;
  return (i, j) => {
    const out = [at(i, j, 0), at(i, j, 1), at(i, j, 2)];
    if (clean.length > 50) {
      // (a fixed sequence: the same edit gives the same pixels every time)
      seed = (seed * 48271) % 2147483647;
      const q = clean[seed % clean.length];
      const qi = q % W;
      const qj = (q - qi) / W;
      for (let c = 0; c < 3; c++) out[c] += d[offset[q] + c] - at(qi, qj, c);
    }
    return out;
  };
}

// Cells within `r` cells of a set cell.
function grow(mask, W, H, r) {
  if (r <= 0) return mask;
  const rows = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) {
    let last = -1e9;
    for (let i = 0; i < W; i++) {
      if (mask[j * W + i]) last = i;
      if (i - last <= r) rows[j * W + i] = 1;
    }
    last = 1e9;
    for (let i = W - 1; i >= 0; i--) {
      if (mask[j * W + i]) last = i;
      if (last - i <= r) rows[j * W + i] = 1;
    }
  }
  const out = new Uint8Array(W * H);
  for (let i = 0; i < W; i++) {
    let last = -1e9;
    for (let j = 0; j < H; j++) {
      if (rows[j * W + i]) last = j;
      if (j - last <= r) out[j * W + i] = 1;
    }
    last = 1e9;
    for (let j = H - 1; j >= 0; j--) {
      if (rows[j * W + i]) last = j;
      if (last - j <= r) out[j * W + i] = 1;
    }
  }
  return out;
}

/**
 * Changes the ink of a line: takes the words `erase` (indices) off the paper
 * and moves the words `move` ([[index, du], ...], du in PDF units along the
 * text). Works in place; returns whether anything was changed.
 * `bilevel`: the image is pure black and white (no soft edges, no grain).
 */
export function editLineInk(img, matrix, line, { erase = [], move = [], cut = [], bilevel = false } = {}) {
  if (!erase.length && !move.length && !cut.length) return false;
  const far = Math.max(0, ...move.map(([, du]) => Math.abs(du)));
  const ink = lineInk(img, matrix, line, { extra: 0.6 + far / line.em });
  if (!ink) return false;
  const { patch, owner, threshold } = ink;
  const { width: W, height: H, offset, unit } = patch;
  const d = img.data;
  const gone = new Set(erase);
  const shift = new Map();
  for (const [w, du] of move) {
    const di = Math.round(du * unit);
    if (di && !gone.has(w)) shift.set(w, di);
  }
  if (!gone.size && !shift.size && !cut.length) return false;
  // The soft edge of a stroke goes with it: about a pixel in 90 dpi (on a
  // photo, whose resolution is not known, told by the size of the letters).
  const soft = bilevel ? 0 : Math.max(1, Math.min(5, Math.round(Math.max(unit * 72, ink.emPx * 5) / 90)));
  const near = grow(ink.mask, W, H, bilevel ? 0 : soft + 1);
  const paper = bilevel ? null : paperOf(img, ink, near);

  // Owner of the soft edges: the word of the nearest stroke.
  const halo = owner.slice();
  for (let r = 0; r < soft; r++) {
    const prev = halo.slice();
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const q = j * W + i;
        if (prev[q] >= 0 || ink.mask[q]) continue;
        let w = -1;
        for (const n of [i > 0 ? q - 1 : -1, i + 1 < W ? q + 1 : -1, j > 0 ? q - W : -1, j + 1 < H ? q + W : -1]) if (n >= 0 && prev[n] >= 0) w = prev[n];
        if (w >= 0) halo[q] = w;
      }
    }
  }
  // Parts of dotted lines go by whole dots.
  const parts = cut.map(([w, a, b]) => {
    const inked = new Uint8Array(W + 2);
    for (let q = 0; q < W * H; q++) if (owner[q] === w) inked[(q % W) + 1] = 1;
    const has = (i) => inked[i + 1] === 1;
    let from = Math.max(0, Math.round(patch.at(a, line.base)[0]));
    let to = Math.min(W - 1, Math.round(patch.at(b, line.base)[0]) - 1);
    while (from > 0 && has(from) && has(from - 1)) from--;
    while (to < W - 1 && has(to) && has(to + 1)) to++;
    for (let r = 0; r < soft && from > 0 && !has(from - 1); r++) from--;
    for (let r = 0; r < soft && to < W - 1 && !has(to + 1); r++) to++;
    return [w, from, to];
  });
  const moved = [];
  const wipe = [];
  for (let q = 0; q < W * H; q++) {
    const w = halo[q];
    if (w < 0) continue;
    if (parts.some(([p, from, to]) => p === w && q % W >= from && q % W <= to)) {
      wipe.push(q);
      continue;
    }
    const di = shift.get(w);
    if (di !== undefined) {
      const o = offset[q];
      moved.push(q, di, d[o], d[o + 1], d[o + 2]);
      wipe.push(q);
    } else if (gone.has(w)) wipe.push(q);
  }
  if (!wipe.length) return false;
  const plainPaper = threshold.dark ? 255 : 0;
  for (const q of wipe) {
    const o = offset[q];
    const i = q % W;
    const c = paper ? paper(i, (q - i) / W) : [plainPaper, plainPaper, plainPaper];
    d[o] = c[0];
    d[o + 1] = c[1];
    d[o + 2] = c[2];
  }
  // Moved strokes are laid over what is there now (the darker one shows, as
  // with ink on paper), following the baseline.
  for (let m = 0; m < moved.length; m += 5) {
    const q = moved[m];
    const i = q % W;
    const j = (q - i) / W;
    const ni = i + moved[m + 1];
    const nj = j + Math.round(ink.baseRow(ni) - ink.baseRow(i));
    if (ni < 0 || ni >= W || nj < 0 || nj >= H) continue;
    const o = offset[nj * W + ni];
    const was = luma(d, o);
    const now = (moved[m + 2] * 77 + moved[m + 3] * 151 + moved[m + 4] * 28) >> 8;
    if (threshold.dark ? now < was : now > was) {
      d[o] = moved[m + 2];
      d[o + 1] = moved[m + 3];
      d[o + 2] = moved[m + 4];
    }
  }
  return true;
}

/**
 * Where the ink of each word really starts and ends (u0, u1), with its
 * heights above the baseline (top, bottom), all in PDF units; null for a
 * word without ink. For refining the boxes a recogniser gives.
 */
export function measureWords(ink, line) {
  const { patch } = ink;
  const zero = patch.at(0, line.base)[0];
  return ink.words.map((w) => w && { u0: (w.i0 - zero) / patch.unit, u1: (w.i1 + 1 - zero) / patch.unit, top: w.top / patch.unitV, bottom: w.bottom / patch.unitV, area: w.area / (patch.unit * patch.unitV) });
}

/** Colour of the text and of the paper of a line, as [r, g, b] in 0..1. */
export function lineColors(img, ink) {
  const { patch, owner, gray, threshold, mask } = ink;
  const { offset } = patch;
  const d = img.data;
  const text = [];
  const paper = [[], [], []];
  const near = grow(mask, patch.width, patch.height, 2);
  for (let q = 0; q < owner.length; q++) {
    if (owner[q] >= 0) text.push(q);
    else if (!near[q] && q % 3 === 0) for (let c = 0; c < 3; c++) paper[c].push(d[offset[q] + c]);
  }
  // The heart of the strokes: their edges are mixed with paper.
  text.sort((x, y) => (threshold.dark ? gray[x] - gray[y] : gray[y] - gray[x]));
  const core = text.slice(0, Math.max(1, Math.floor(text.length * 0.5)));
  const pick = (list, c) => median(list.map((q) => d[offset[q] + c]));
  const color = core.length && text.length ? [0, 1, 2].map((c) => pick(core, c) / 255) : [0, 0, 0];
  const ground = paper[0].length ? paper.map((l) => median(l) / 255) : [1, 1, 1];
  const round = (v) => Math.round(v * 1000) / 1000;
  return { color: color.map(round), paper: ground.map(round) };
}
