// Editing the text of a line of a scanned page: which words changed, and
// where the words of the line go. Only the words that were changed are
// written anew; all others keep their ink, so a word the recogniser misread
// but nobody touched stays as it is on the paper.

/** The words of a text (a line break counts as a space). */
export function splitWords(text) {
  return String(text || '')
    .normalize('NFC')
    .split(/[\s\u00a0]+/)
    .filter(Boolean);
}

/**
 * Compares two lists of words. Returns the parts in order:
 *   { keep: [a0, a1], at: [b0, b1] }    equal words
 *   { drop: [a0, a1], add: [b0, b1] }   words a0..a1 replaced by b0..b1 (either may be empty)
 */
export function diffWords(a, b) {
  const n = a.length;
  const m = b.length;
  // Longest common subsequence, from the end so that equal words are
  // matched as early in the line as possible.
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const parts = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    const i0 = i;
    const j0 = j;
    if (i < n && j < m && a[i] === b[j]) {
      while (i < n && j < m && a[i] === b[j]) {
        i++;
        j++;
      }
      parts.push({ keep: [i0, i], at: [j0, j] });
      continue;
    }
    while ((i < n || j < m) && !(i < n && j < m && a[i] === b[j])) {
      if (j >= m || (i < n && table[i + 1][j] >= table[i][j + 1])) i++;
      else j++;
    }
    parts.push({ drop: [i0, i], add: [j0, j] });
  }
  return parts;
}

// Gaps between words may shrink and stretch by this much (of the usual gap)
// before other words have to move, or the line has to grow.
const TIGHT = 0.64;
const LOOSE = 1.75;

/**
 * Lays out a line after its text was edited.
 *
 * line = {
 *   words: [{ t, u0, u1 }],   recognised words with the extent of their ink
 *   em, space, slope,         size of the font, usual gap between two words, rise of the line
 *   align,                    'left' | 'center' | 'justify'
 *   limit                     the line may grow to the right up to here
 * }
 * ink(text, like) = { left, width, style }: where the ink of a new text
 *   starts after its origin and how wide it is; `like` is the index of the
 *   old word whose place it takes (or that it follows), for its style
 * whole: write the whole line anew (its style was changed)
 *
 * Returns null when nothing changed, otherwise {
 *   erase: [index],           words whose ink goes
 *   move: [[index, du]],      words that move along the line
 *   pieces: [{ text, u, origin, width, style }],  new text (u: start of its ink)
 *   order: [index | { piece }],                   the line from left to right: old words and pieces
 *   left, right,              where the line starts and ends now
 *   overflow                  how far that is beyond line.limit (0 when it fits)
 * }
 */
export function layoutEdit(line, text, ink, { whole = false } = {}) {
  const { words, em } = line;
  const now = splitWords(text);
  const n = words.length;
  const parts = whole
    ? [{ drop: [0, n], add: [0, now.length] }]
    : diffWords(
        words.map((w) => w.t.normalize('NFC')),
        now,
      );
  if (parts.every((p) => p.keep)) return null;
  const space = line.space || em * 0.3;
  const gapAfter = (i) => (i >= 0 && i + 1 < n ? Math.max(0, words[i + 1].u0 - words[i].u1) : space);
  const left = words[0].u0;
  const right = words[n - 1].u1;

  // The words of the new line, each with the gap that belongs before it.
  const items = [];
  const erase = [];
  for (const p of parts) {
    if (p.keep) {
      for (let i = p.keep[0]; i < p.keep[1]; i++) {
        const prev = items[items.length - 1];
        const gap = !prev ? 0 : prev.word === i - 1 || (prev.word === undefined && prev.replaces) ? gapAfter(i - 1) : space;
        items.push({ word: i, u: words[i].u0, width: words[i].u1 - words[i].u0, gap });
      }
      continue;
    }
    const [d0, d1] = p.drop;
    for (let i = d0; i < d1; i++) erase.push(i);
    for (let j = p.add[0]; j < p.add[1]; j++) {
      const k = j - p.add[0];
      const like = d1 > d0 ? Math.min(d0 + k, d1 - 1) : Math.max(0, d0 - 1);
      const gap = !items.length ? 0 : d1 > d0 && d0 + k < d1 ? gapAfter(d0 + k - 1) : space;
      items.push({ text: now[j], like, replaces: d1 > d0, gap, ...ink(now[j], like) });
    }
  }
  if (!items.length) return { erase, move: [], pieces: [], order: [], left, right: left, overflow: 0 };

  // 1. The new words fit where the old ones were: nothing else moves.
  const inPlace = () => {
    for (let k = 0; k < items.length; ) {
      const prev = items[k - 1];
      if (items[k].word !== undefined) {
        // Two words with nothing left between them: the gap has to close.
        if (prev && prev.word !== undefined && items[k].word !== prev.word + 1) return false;
        k++;
        continue;
      }
      let e = k;
      while (e < items.length && items[e].word === undefined) e++;
      const next = items[e];
      if (!prev && !next) return false;
      const run = items.slice(k, e);
      const from = prev ? words[prev.word].u1 : left;
      const gaps = [...run.map((it) => it.gap), ...(next ? [next.gap] : [])];
      const usual = gaps.reduce((s, g) => s + g, 0);
      const count = gaps.length - (prev ? 0 : 1);
      const width = run.reduce((s, it) => s + it.width, 0);
      let scale = 1;
      if (next || line.align === 'justify') {
        const slack = (next ? words[next.word].u0 : right) - from - width;
        if (slack < TIGHT * Math.min(usual, space * count) || slack > Math.max(LOOSE * space * count, usual * 1.15)) return false;
        scale = usual > 0 ? slack / usual : 1;
      } else {
        const end = from + width + usual;
        if (line.align === 'center' ? Math.abs(end - right) > em * 0.6 : end > line.limit) return false;
      }
      let u = from;
      for (const it of run) {
        u += it.gap * scale;
        it.u = u;
        u += it.width;
      }
      k = e;
    }
    return true;
  };

  if (!inPlace()) {
    // 2. The line is set again with its own words and gaps.
    const inkSum = items.reduce((s, it) => s + it.width, 0);
    const gapSum = items.reduce((s, it) => s + it.gap, 0);
    const room = (to) => (gapSum > 0 ? (to - left - inkSum) / gapSum : 1);
    let scale = 1;
    if (line.align === 'justify') {
      const fit = room(right);
      if (fit <= LOOSE) scale = Math.max(TIGHT, fit);
    } else if (left + inkSum + gapSum > line.limit) scale = Math.max(TIGHT, Math.min(1, room(line.limit)));
    let u = line.align === 'center' ? (left + right - inkSum - gapSum * scale) / 2 : left;
    for (const it of items) {
      u += it.gap * scale;
      it.u = u;
      u += it.width;
    }
  }

  // New words next to each other become one text where the gap between them
  // is the one a space makes. On a page that was scanned at an angle a long
  // text would leave the line: it is cut into several, each on its height.
  const move = [];
  const pieces = [];
  const order = [];
  let run = null;
  for (const it of items) {
    if (it.word !== undefined) {
      run = null;
      order.push(it.word);
      const du = it.u - words[it.word].u0;
      if (Math.abs(du) > em * 0.015) move.push([it.word, du]);
      continue;
    }
    const width = run ? it.u + it.width - run.u : 0;
    if (run && run.style === it.style && Math.abs(line.slope || 0) * width < em * 0.08) {
      const joined = `${run.text} ${it.text}`;
      if (Math.abs(ink(joined, run.like).width - width) < em * 0.09) {
        run.text = joined;
        run.width = width;
        continue;
      }
    }
    run = { text: it.text, u: it.u, origin: it.u - it.left, width: it.width, style: it.style, like: it.like };
    order.push({ piece: pieces.length });
    pieces.push(run);
  }
  for (const p of pieces) delete p.like;
  const last = items[items.length - 1];
  const end = last.u + last.width;
  return { erase, move, pieces, order, left: items[0].u, right: end, overflow: Math.max(0, end - line.limit) };
}

/**
 * Cuts a recognised line where it is really several: at wide gaps (columns
 * side by side) and at the vertical rules of a table.
 * words: [{ u0, u1, ... }] from left to right; rules: [u, ...]
 */
export function splitLine(words, { em, rules = [] }) {
  const out = [];
  let part = [];
  const gaps = words.slice(1).map((w, k) => w.u0 - words[k].u1);
  const usual = gaps.length ? gaps.slice().sort((a, b) => a - b)[gaps.length >> 1] : 0;
  words.forEach((w, k) => {
    if (k) {
      const prev = words[k - 1];
      const gap = w.u0 - prev.u1;
      const ruled = rules.some((r) => r > prev.u1 - em * 0.1 && r < w.u0 + em * 0.1);
      // (the gaps of a justified line are wide, but all of them alike)
      if (ruled || gap > Math.max(em * 1.6, usual * 2.2)) {
        out.push(part);
        part = [];
      }
    }
    part.push(w);
  });
  if (part.length) out.push(part);
  return out;
}

/**
 * How a line stands in its column: 'justify' when it fills the column and
 * the text goes on in the next line, 'center' when it is centred, otherwise
 * 'left'. others: [{ left, right }] of the lines around it (same column).
 */
export function lineAlignment({ left, right }, others, em, page) {
  const near = others.filter((o) => o.right > left && o.left < right);
  const tol = em * 0.45;
  const sameRight = near.filter((o) => Math.abs(o.right - right) < tol).length;
  const sameLeft = near.filter((o) => Math.abs(o.left - left) < tol).length;
  if (sameRight >= 1 && right - left > em * 14) return 'justify';
  const middle = (left + right) / 2;
  const centred = near.filter((o) => Math.abs((o.left + o.right) / 2 - middle) < tol && Math.abs(o.left - left) > tol).length;
  if (!sameLeft && (centred || (page && Math.abs((page.left + page.right) / 2 - middle) < em * 0.9 && left - page.left > em * 2))) return 'center';
  return 'left';
}
