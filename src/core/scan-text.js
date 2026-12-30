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

/** The dotted line of a form, to be written on. */
export const isDots = (t) => /^\.{4,}$/.test(t);

// Gaps between words may shrink and stretch by this much (of the usual gap)
// before other words have to move, or the line has to grow.
const TIGHT = 0.6;
const LOOSE = 1.9;

/**
 * Lays out a line after its text was edited.
 *
 * line = {
 *   words: [{ t, u0, u1 }],   recognised words with the extent of their ink
 *   em, space, slope,         size of the font, usual space between two words, rise of the line
 *   align,                    'left' | 'center' | 'right' | 'justify'
 *   limit                     the line may grow to the right up to here
 *   start                     ... and to the left up to here (undefined: not known)
 * }
 * ink(text, like) = { left, width, right, style }: how wide the ink of a
 *   text is, and the white that belongs to its first and its last letter;
 *   `like` is the index of the old word whose place it takes (or that it
 *   follows), for its style
 * whole: write the whole line anew (its style was changed)
 * shown: { index: number of dots }: as many of a dotted line were left the
 *   last time, up to its end
 *
 * Returns null when nothing changed, otherwise {
 *   erase: [index],           words whose ink goes
 *   move: [[index, du]],      words that move along the line
 *   cut: [[index, u0, u1]],   parts of dotted lines that go
 *   pieces: [{ text, u, origin, width, style }],  new text (u: start of its ink)
 *   order: [index | { piece } | { dots, n, end }],  the line from left to right: old words, pieces,
 *                             n dots of the dotted line with the index `dots` (end: up to its end)
 *   left, right,              where the line starts and ends now
 *   overflow                  how far that is beyond its limits (0 when it fits)
 * }
 */
export function layoutEdit(line, text, ink, { whole = false, shown = {} } = {}) {
  const { words, em } = line;
  if (words.some((w) => isDots(w.t))) return layoutForm(line, text, ink, { whole, shown });
  const now = splitWords(text);
  const n = words.length;
  const parts = whole
    ? [{ drop: [0, n], add: [0, now.length] }]
    : diffWords(
        words.map((w) => w.t.normalize('NFC')),
        now,
      );
  if (parts.every((p) => p.keep)) return null;
  const space = line.space || em * 0.25;
  // Words are set by the room their letters take, not by their ink: there is
  // more white in front of a 1 than in front of an N.
  const box = words.map((w, i) => {
    const side = ink(w.t, i);
    return [w.u0 - side.left, w.u1 + side.right];
  });
  const gapAfter = (i) => (i >= 0 && i + 1 < n ? Math.max(0, box[i + 1][0] - box[i][1]) : space);
  const left = box[0][0];
  const right = box[n - 1][1];

  // The words of the new line, each with the gap that belongs before it.
  const items = [];
  const erase = [];
  for (const p of parts) {
    if (p.keep) {
      for (let i = p.keep[0]; i < p.keep[1]; i++) {
        const prev = items[items.length - 1];
        const gap = !prev ? 0 : prev.word === i - 1 || (prev.word === undefined && prev.replaces) ? gapAfter(i - 1) : space;
        items.push({ word: i, u: box[i][0], width: box[i][1] - box[i][0], after: box[i][1] - words[i].u1, gap });
      }
      continue;
    }
    const [d0, d1] = p.drop;
    for (let i = d0; i < d1; i++) erase.push(i);
    for (let j = p.add[0]; j < p.add[1]; j++) {
      const k = j - p.add[0];
      const like = d1 > d0 ? Math.min(d0 + k, d1 - 1) : Math.max(0, d0 - 1);
      const gap = !items.length ? 0 : d1 > d0 && d0 + k < d1 ? gapAfter(d0 + k - 1) : space;
      const m = ink(now[j], like);
      items.push({ text: now[j], like, replaces: d1 > d0, gap, style: m.style, before: m.left, after: m.right, width: m.left + m.width + m.right });
    }
  }
  if (!items.length) return { erase, move: [], cut: [], pieces: [], order: [], left: words[0].u0, right: words[0].u0, overflow: 0 };
  const limit = line.limit + items[items.length - 1].after;

  // 1. The new words fit where the old ones were: nothing else moves.
  const inPlace = () => {
    // (words that went at an end of the line leave no hole there)
    if (items[0].word > 0 && line.align !== 'right') return false;
    if (items[items.length - 1].word < n - 1 && line.align !== 'left') return false;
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
      const from = prev ? box[prev.word][1] : left;
      const gaps = [...run.map((it) => it.gap), ...(next ? [next.gap] : [])];
      const usual = gaps.reduce((s, g) => s + g, 0);
      const count = gaps.length - (prev ? 0 : 1);
      const width = run.reduce((s, it) => s + it.width, 0);
      let scale = 1;
      if (next || line.align === 'justify') {
        const slack = (next ? box[next.word][0] : right) - from - width;
        if (slack < TIGHT * Math.min(usual, space * count) || slack > Math.max(LOOSE * space * count, usual * 1.15)) return false;
        scale = usual > 0 ? slack / usual : 1;
      } else {
        const end = from + width + usual;
        const loose = { center: 0.6, right: 0.1 }[line.align];
        if (loose ? Math.abs(end - right) > em * loose : end > limit) return false;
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
    // The room it has: a centred line may use what is free on both sides.
    const from = (line.align === 'center' || line.align === 'right') && line.start !== undefined ? line.start : left;
    const to = line.align === 'justify' || line.align === 'right' ? right : limit;
    const fit = gapSum > 0 ? (to - from - inkSum) / gapSum : 1;
    let scale = 1;
    if (line.align === 'justify') {
      if (fit <= LOOSE) scale = Math.max(TIGHT, fit);
    } else if (from + inkSum + gapSum > to) scale = Math.max(TIGHT, Math.min(1, fit));
    const long = inkSum + gapSum * scale;
    let u = left;
    if (line.align === 'right') u = right - long;
    if (line.align === 'center') u = Math.min((left + right - long) / 2, Math.max(from, to - long));
    if (from !== left) u = Math.max(u, from);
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
      const du = it.u - box[it.word][0];
      if (Math.abs(du) > em * 0.015) move.push([it.word, du]);
      continue;
    }
    const width = run ? it.u + it.width - run.u : 0;
    if (run && run.style === it.style && Math.abs(line.slope || 0) * width < em * 0.08) {
      const joined = `${run.text} ${it.text}`;
      const m = ink(joined, run.like);
      if (Math.abs(m.left + m.width + m.right - width) < em * 0.09) {
        Object.assign(run, { text: joined, width, after: it.after });
        continue;
      }
    }
    run = { text: it.text, u: it.u, width: it.width, before: it.before, after: it.after, style: it.style, like: it.like };
    order.push({ piece: pieces.length });
    pieces.push(run);
  }
  pieces.forEach((p, i) => {
    pieces[i] = { text: p.text, origin: p.u, u: p.u + p.before, width: p.width - p.before - p.after, style: p.style };
  });
  const last = items[items.length - 1];
  const end = last.u + last.width - last.after;
  const begin = items[0].u + (items[0].word === undefined ? items[0].before : words[items[0].word].u0 - box[items[0].word][0]);
  return { erase, move, cut: [], pieces, order, left: begin, right: end, overflow: Math.max(0, end - line.limit, line.start === undefined ? 0 : line.start - begin) };
}

// A line with dotted lines in it, as forms have them. The dots stay where
// they are and so does what comes after them: a text that gets longer covers
// dots, and what is typed into the dots goes where it was typed.
function layoutForm(line, text, ink, { whole, shown }) {
  const { words, em } = line;
  const space = (line.space || em * 0.25) + em * 0.06;
  const DOTS = '....';
  const same = (t) => (isDots(t) ? DOTS : t.normalize('NFC'));
  // ("....Name...." is typed without spaces)
  const now = splitWords(text).flatMap((w) => w.split(/(\.{4,})/).filter(Boolean));

  // The line is a row of fields with dots between them.
  const rows = []; // { i: index of the word, parts: [{ dots: number } | { text: [...] }] }
  const fields = [{ from: 0, to: words.length, now: [], kept: false }];
  words.forEach((w, i) => {
    if (!isDots(w.t)) return;
    rows.push({ i, parts: [] });
    fields[fields.length - 1].to = i;
    fields.push({ from: i + 1, to: words.length, now: [], kept: false });
  });
  let k = 0;
  for (const p of diffWords(words.map((w) => same(w.t)), now.map(same))) {
    if (p.keep) {
      for (let j = p.at[0]; j < p.at[1]; j++) {
        if (isDots(now[j])) rows[k++].parts.push({ dots: now[j].length });
        else {
          fields[k].now.push(now[j]);
          fields[k].kept = true;
        }
      }
      continue;
    }
    for (let j = p.add[0]; j < p.add[1]; j++) {
      if (isDots(now[j]) && k && rows[k - 1].parts.length && !fields[k].kept) {
        // More dots of the same line: what stands before them was typed into it.
        if (fields[k].now.length) rows[k - 1].parts.push({ text: fields[k].now });
        rows[k - 1].parts.push({ dots: now[j].length });
        fields[k].now = [];
      } else fields[k].now.push(now[j]);
    }
    for (let i = p.drop[0]; i < p.drop[1]; i++) if (isDots(words[i].t)) k++;
  }

  // Text behind the last dots, too, was typed into them.
  fields.forEach((field, f) => {
    if (!f || field.to > field.from || !field.now.length) return;
    rows[f - 1].parts.push({ text: field.now });
    field.now = [];
  });

  const out = { erase: [], move: [], cut: [], pieces: [], order: [], left: null, right: null, overflow: 0 };
  let changed = false;
  let end = null; // where the last text ends
  const limitOf = (f) => {
    const next = fields.slice(f + 1).find((o) => o.to > o.from);
    return next ? words[next.from].u0 - space : line.limit;
  };
  const shows = (u0, u1) => {
    if (out.left === null) out.left = u0;
    out.right = u1;
  };
  // Sets part of the line: the old words from..to (or none, at the place u).
  const set = (tokens, { from, to = from, u, limit, like = from }) => {
    const old = to > from ? words.slice(from, to) : [{ t: '', u0: u, u1: u }];
    const push = end === null ? 0 : Math.max(0, end + space - old[0].u0);
    const own = old.map((w) => ({ ...w, u0: w.u0 + push, u1: w.u1 + push }));
    const at = { ...line, words: own, align: 'left', start: undefined, limit: Math.max(limit, own[own.length - 1].u1) };
    const index = (i) => (to > from ? from + i : like);
    let plan = layoutEdit(at, tokens.join(' '), (t, i) => ink(t, index(i)), { whole });
    if (plan && to === from && plan.right > limit) {
      // Typed too far to the right: it starts earlier.
      const first = Math.max(end === null ? words[0].u0 : end + space, u - (plan.right - limit));
      plan = layoutEdit({ ...at, words: [{ t: '', u0: first, u1: first }], limit }, tokens.join(' '), (t, i) => ink(t, index(i)), { whole });
    }
    if (plan) changed = true;
    else plan = { erase: [], move: [], pieces: [], order: own.map((_, i) => i), left: own[0].u0, right: own[own.length - 1].u1, overflow: 0 };
    if (to > from) {
      out.erase.push(...plan.erase.map(index));
      const moved = new Map(plan.move);
      for (const i of plan.order) if (typeof i === 'number' && (moved.has(i) || push)) out.move.push([index(i), (moved.get(i) || 0) + push]);
    }
    for (const o of plan.order) out.order.push(typeof o === 'number' ? index(o) : { piece: o.piece + out.pieces.length });
    out.pieces.push(...plan.pieces);
    if (!plan.order.length) return;
    shows(plan.left, plan.right);
    end = plan.right;
    out.overflow = Math.max(out.overflow, plan.right - line.limit);
  };

  fields.forEach((field, f) => {
    const limit = limitOf(f);
    if (field.to > field.from) set(field.now, { ...field, limit });
    else if (field.now.length) set(field.now, { from: field.from, u: words[rows[0].i].u0, limit });
    const row = rows[f];
    if (!row) return;
    const { u0, u1, t } = words[row.i];
    const pitch = (u1 - u0) / (t.length - 0.6);
    const gap = row.i > field.from ? Math.max(em * 0.1, Math.min(em * 0.3, u0 - words[row.i - 1].u1)) : em * 0.12;
    let u = end === null || end + gap < u0 + pitch * 0.5 ? u0 : end + gap;
    // The dots that are still seen: [{ from, to, dots, n }].
    const seen = [];
    row.parts.forEach((part, n) => {
      if (part.text) {
        const first = out.pieces.length;
        set(part.text, { from: row.i, u: u + em * 0.12, limit });
        const start = out.pieces[first].u - em * 0.12;
        for (const s of seen) if (s.to > start) s.to = Math.max(s.from, start);
        u = end + em * 0.12;
        return;
      }
      const last = n === row.parts.length - 1;
      let to = u + part.dots * pitch;
      if (last && (part.dots >= (shown[row.i] || t.length) || to > u1 - pitch * 1.5)) to = u1;
      const s = { from: u, to: Math.min(to, u1), dots: row.i, n: 0 };
      if (s.to <= u) return;
      seen.push(s);
      out.order.push(s);
      shows(u, s.to);
      u = s.to;
    });
    let from = u0;
    const left = seen.filter((s) => s.to - s.from >= pitch * 0.5);
    for (const s of left) {
      const all = s.from === u0 && s.to === u1;
      s.n = all ? t.length : Math.max(4, Math.round((s.to - s.from) / pitch));
      if (s.to === u1) s.end = true;
      if (s.from - from > pitch * 0.3) out.cut.push([row.i, from, s.from]);
      from = s.to;
    }
    if (!left.length) out.erase.push(row.i);
    else if (u1 - from > pitch * 0.3) out.cut.push([row.i, from, u1]);
  });
  out.order = out.order.filter((o) => o.dots === undefined || o.n).map((o) => (o.dots === undefined ? o : { dots: o.dots, n: o.n, ...(o.end ? { end: true } : {}) }));
  if (!changed && !out.cut.length && !out.erase.length) return null;
  if (out.left === null) out.left = out.right = words[0].u0;
  out.overflow = Math.max(0, out.overflow);
  return out;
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
  const usual = gaps.length > 1 ? gaps.slice().sort((a, b) => a - b)[(gaps.length - 1) >> 1] : 0;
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
