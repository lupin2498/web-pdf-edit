// The straight lines of a scanned page (borders of tables, underlines) and
// the ink a text recogniser left out. Works on plain pixels of a page that
// lies the right way up ({ width, height, data }, RGBA), without a browser.

const luma = (d, o) => (d[o] * 77 + d[o + 1] * 151 + d[o + 2] * 28) >> 8;

/**
 * Splits a page into paper and ink:
 * { width, height, mask, paperAt(x, y) }, mask: 1 where a pixel is clearly
 * darker than the paper around it (photos are never lit evenly).
 */
export function pageInk(img, dpi) {
  const { width: W, height: H, data } = img;
  const gray = new Uint8Array(W * H);
  for (let k = 0, o = 0; k < gray.length; k++, o += 4) gray[k] = luma(data, o);
  // The paper of a square of a quarter of an inch: what most of its brighter
  // pixels look like.
  const cell = Math.max(16, Math.round(dpi / 4));
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  const paper = new Uint8Array(cols * rows);
  const hist = new Uint32Array(256);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      hist.fill(0);
      let n = 0;
      for (let y = cy * cell; y < Math.min(H, (cy + 1) * cell); y += 2) {
        for (let x = cx * cell; x < Math.min(W, (cx + 1) * cell); x += 2) {
          hist[gray[y * W + x]]++;
          n++;
        }
      }
      let left = Math.floor(n * 0.2);
      let v = 255;
      while (v > 0 && hist[v] <= left) left -= hist[v--];
      paper[cy * cols + cx] = v;
    }
  }
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const row = Math.floor(y / cell) * cols;
    for (let x = 0; x < W; x++) if (gray[y * W + x] < paper[row + Math.floor(x / cell)] * 0.68) mask[y * W + x] = 1;
  }
  // Colour of the paper around a pixel (worked out for the squares asked for).
  const colours = new Map();
  const colour = (k) => {
    const cy = Math.floor(k / cols);
    const cx = k - cy * cols;
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = cy * cell; y < Math.min(H, (cy + 1) * cell); y += 2) {
      for (let x = cx * cell; x < Math.min(W, (cx + 1) * cell); x += 2) {
        const q = y * W + x;
        if (Math.abs(gray[q] - paper[k]) > 8) continue;
        for (let c = 0; c < 3; c++) sum[c] += data[q * 4 + c];
        n++;
      }
    }
    return n ? sum.map((v) => Math.round(v / n)) : [paper[k], paper[k], paper[k]];
  };
  const paperAt = (x, y) => {
    const k = Math.floor(y / cell) * cols + Math.floor(x / cell);
    if (!colours.has(k)) colours.set(k, colour(k));
    return colours.get(k);
  };
  return { width: W, height: H, mask, paperAt };
}

// Rules that run along x in a mask of W x H pixels.
function rulesAlong(mask, W, H, dpi, shortest) {
  const thick = Math.max(3, Math.round(dpi * 0.032));
  const seed = Math.round(dpi * 0.2);
  const thickAt = (x, y) => {
    let n = 1;
    for (let q = (y - 1) * W + x; q >= 0 && n <= thick && mask[q]; q -= W) n++;
    for (let q = (y + 1) * W + x; q < mask.length && n <= thick && mask[q]; q += W) n++;
    return n;
  };
  // 1. Long thin runs of ink in one row (a pixel or two may be missing).
  const runs = [];
  for (let y = 0; y < H; y++) {
    const row = y * W;
    let x = 0;
    while (x < W) {
      if (!mask[row + x]) {
        x++;
        continue;
      }
      let last = x;
      for (let e = x + 1; e < W && e - last <= 3; e++) if (mask[row + e]) last = e;
      if (last - x + 1 >= seed) {
        let thin = 0;
        let seen = 0;
        for (let i = x; i <= last; i += Math.max(1, Math.floor((last - x) / 24))) {
          if (!mask[row + i]) continue;
          seen++;
          if (thickAt(i, y) <= thick) thin++;
        }
        if (thin >= seen * 0.6) runs.push({ x0: x, x1: last, y });
      }
      x = last + 1;
    }
  }
  // 2. A rule that is not quite level goes on in the next rows.
  const parent = runs.map((_, i) => i);
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const reach = Math.round(dpi * 0.06);
  let from = 0;
  for (let i = 0; i < runs.length; i++) {
    while (runs[from].y < runs[i].y - 3) from++;
    for (let j = from; j < i; j++) if (runs[j].x0 <= runs[i].x1 + reach && runs[j].x1 >= runs[i].x0 - reach) parent[root(i)] = root(j);
  }
  const chains = new Map();
  runs.forEach((r, i) => {
    const k = root(i);
    if (!chains.has(k)) chains.set(k, []);
    chains.get(k).push(r);
  });
  const out = [];
  for (const list of chains.values()) {
    const x0 = Math.min(...list.map((r) => r.x0));
    const x1 = Math.max(...list.map((r) => r.x1));
    if (x1 - x0 < dpi * shortest) continue;
    // Its place at both ends, from the runs there.
    const near = (x) => list.reduce((a, b) => (Math.abs((b.x0 + b.x1) / 2 - x) < Math.abs((a.x0 + a.x1) / 2 - x) ? b : a));
    const a = near(x0);
    const b = near(x1);
    const ax = (a.x0 + a.x1) / 2;
    const bx = (b.x0 + b.x1) / 2;
    const slope = Math.abs(bx - ax) > dpi / 4 ? (b.y - a.y) / (bx - ax) : 0;
    out.push({ x0, x1, y0: a.y + slope * (x0 - ax), y1: a.y + slope * (x1 - ax), runs: list, thick, thickAt });
  }
  return out;
}

/**
 * The rules of a page: { mask: 1 where their ink is, across, down }, with
 * across: [{ x0, x1, y0, y1 }] from left to right and down: the same from
 * top to bottom. Letters that touch or cross a rule are not part of it.
 */
export function findRules(ink, dpi) {
  const { width: W, height: H, mask } = ink;
  const out = { mask: new Uint8Array(W * H), across: [], down: [] };
  const mark = (rules, src, w, h, put) => {
    for (const r of rules) {
      for (const run of r.runs) {
        for (let x = run.x0; x <= run.x1; x++) {
          if (!src[run.y * w + x] || r.thickAt(x, run.y) > r.thick) continue;
          for (let y = run.y; y >= 0 && src[y * w + x]; y--) put(x, y);
          for (let y = run.y + 1; y < h && src[y * w + x]; y++) put(x, y);
        }
      }
    }
  };
  // (inches: the strokes of a very large letter are shorter, or thicker)
  const across = rulesAlong(mask, W, H, dpi, 0.45);
  mark(across, mask, W, H, (x, y) => (out.mask[y * W + x] = 1));
  out.across = across.map(({ x0, x1, y0, y1 }) => ({ x0, x1, y0, y1 }));
  // The same with rows and columns exchanged.
  const turned = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) turned[x * H + y] = 1;
  const down = rulesAlong(turned, H, W, dpi, 0.3);
  mark(down, turned, H, W, (y, x) => (out.mask[y * W + x] = 1));
  out.down = down.map(({ x0, x1, y0, y1 }) => ({ y0: x0, y1: x1, x0: y0, x1: y1 }));
  // Where two rules meet the ink is thick both ways.
  const half = Math.ceil(dpi * 0.016) + 1;
  for (const a of out.across) {
    for (const b of out.down) {
      const [x, y] = crossing(a, b);
      if (x < a.x0 - 2 * half || x > a.x1 + 2 * half || y < b.y0 - 2 * half || y > b.y1 + 2 * half) continue;
      for (let j = Math.max(0, Math.round(y) - half); j <= Math.min(H - 1, Math.round(y) + half); j++) {
        for (let i = Math.max(0, Math.round(x) - half); i <= Math.min(W - 1, Math.round(x) + half); i++) if (mask[j * W + i]) out.mask[j * W + i] = 1;
      }
    }
  }
  return out;
}

const heightOf = (a, x) => (a.x1 > a.x0 ? a.y0 + ((a.y1 - a.y0) * (x - a.x0)) / (a.x1 - a.x0) : a.y0);
const placeOf = (b, y) => (b.y1 > b.y0 ? b.x0 + ((b.x1 - b.x0) * (y - b.y0)) / (b.y1 - b.y0) : b.x0);

/** Where a rule from left to right meets one from top to bottom (or would). */
function crossing(a, b) {
  const y = heightOf(a, (b.x0 + b.x1) / 2);
  const x = placeOf(b, y);
  return [x, heightOf(a, x)];
}

/** Paints the rules of a page over with paper (img is changed in place). */
export function eraseRules(img, ink, rules, soft = 1) {
  const { width: W, height: H, mask } = ink;
  const d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!rules.mask[y * W + x]) continue;
      // (with its soft edges, but not the letters that touch it)
      for (let j = Math.max(0, y - soft); j <= Math.min(H - 1, y + soft); j++) {
        for (let i = Math.max(0, x - soft); i <= Math.min(W - 1, x + soft); i++) {
          const q = j * W + i;
          if (mask[q] && !rules.mask[q]) continue;
          const c = ink.paperAt(i, j);
          d[q * 4] = c[0];
          d[q * 4 + 1] = c[1];
          d[q * 4 + 2] = c[2];
        }
      }
      mask[y * W + x] = 0;
    }
  }
}

/**
 * The cells of the tables of a page: [[x0, y0, x1, y1]], each the space
 * between the rules around it. Cells that were joined are one.
 */
export function tableCells({ across, down }, width, height, dpi) {
  if (across.length < 2 || down.length < 2) return [];
  // On a coarse grid, with a border around the page: what the outside does
  // not reach is a cell.
  const s = Math.max(2, Math.round(dpi / 50));
  const W = Math.ceil(width / s) + 2;
  const H = Math.ceil(height / s) + 2;
  const seen = new Uint8Array(W * H);
  const put = (x, y) => {
    const i = Math.floor(x / s) + 1;
    const j = Math.floor(y / s) + 1;
    if (i > 0 && j > 0 && i < W - 1 && j < H - 1) seen[j * W + i] = 1;
  };
  // (a rule may end a little before the one it should meet)
  const more = 2.5 * s;
  for (const a of across) for (let x = a.x0 - more; x <= a.x1 + more; x += s / 2) put(x, heightOf(a, x));
  for (const b of down) for (let y = b.y0 - more; y <= b.y1 + more; y += s / 2) put(placeOf(b, y), y);
  const out = [];
  const stack = [];
  for (let start = 0; start < W * H; start++) {
    if (seen[start]) continue;
    let [x0, y0, x1, y1, n] = [W, H, -1, -1, 0];
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const k = stack.pop();
      const x = k % W;
      const y = (k - x) / W;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const q of [x > 0 ? k - 1 : -1, x + 1 < W ? k + 1 : -1, k - W, k + W]) {
        if (q < 0 || q >= W * H || seen[q]) continue;
        seen[q] = 1;
        stack.push(q);
      }
    }
    if (x0 === 0) continue;
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    if (w < 4 || h < 4 || n < w * h * 0.8 || h * s > height * 0.6) continue;
    out.push([(x0 - 1) * s, (y0 - 1) * s, Math.min(width, x1 * s), Math.min(height, y1 * s)]);
  }
  return out;
}

/** The connected strokes of a page: [{ x0, y0, x1, y1, area }], x1 and y1 included. */
export function strokesOf({ width: W, height: H, mask }) {
  const parent = [];
  const boxes = [];
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  let above = [];
  for (let y = 0; y < H; y++) {
    const row = [];
    let from = 0;
    for (let x = 0; x < W; ) {
      if (!mask[y * W + x]) {
        x++;
        continue;
      }
      const x0 = x;
      while (x < W && mask[y * W + x]) x++;
      const x1 = x - 1;
      let id = -1;
      while (from < above.length && above[from].x1 < x0 - 1) from++;
      for (let k = from; k < above.length && above[k].x0 <= x1 + 1; k++) {
        const r = root(above[k].id);
        if (id < 0) id = r;
        else if (r !== id) {
          const [a, b] = [boxes[id], boxes[r]];
          a.x0 = Math.min(a.x0, b.x0);
          a.y0 = Math.min(a.y0, b.y0);
          a.x1 = Math.max(a.x1, b.x1);
          a.area += b.area;
          parent[r] = id;
        }
      }
      if (id < 0) {
        id = parent.length;
        parent.push(id);
        boxes.push({ x0, y0: y, x1, y1: y, area: 0 });
      }
      const b = boxes[id];
      if (x0 < b.x0) b.x0 = x0;
      if (x1 > b.x1) b.x1 = x1;
      b.y1 = y;
      b.area += x1 - x0 + 1;
      row.push({ x0, x1, id });
    }
    above = row;
  }
  return boxes.filter((_, i) => parent[i] === i);
}
