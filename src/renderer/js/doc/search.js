// Text search over pdf.js text content and the text boxes of the editor.
import { layoutTextObject } from '../../../core/graphics.js';
import { localToUser } from '../../../core/text-layout.js';
import { rectContainsPoint } from '../../../core/matrix.js';
import { annotationsUnder } from '../../../core/annotations.js';

function itemGeometry(item, styles) {
  const [a, b, c, d, e, f] = item.transform;
  const angle = Math.atan2(b, a);
  const size = Math.hypot(c, d) || Math.hypot(a, b) || 10;
  const st = styles[item.fontName] || {};
  const asc = typeof st.ascent === 'number' && st.ascent > 0 ? st.ascent : 0.8;
  const desc = typeof st.descent === 'number' && st.descent < 0 ? st.descent : -0.2;
  return { angle, size, asc, desc, x: e, y: f, width: item.width || 0 };
}

// Width units of a piece of text: combining marks (decomposed accents) take
// no room of their own, they sit on the letter before them.
const widthUnits = (s) => s.replace(/\p{M}/gu, '').length;

export function partialRect(item, styles, from, to, whole = false) {
  const g = itemGeometry(item, styles);
  const len = Math.max(1, widthUnits(item.str));
  const at = (index, side) => {
    const n = widthUnits(item.str.slice(0, index));
    // (letters are about a third wider or narrower than the average; nothing
    // is off at the two ends of the item)
    const off = whole ? 0.7 * Math.sqrt((n * (len - n)) / len) : 0;
    return (g.width / len) * Math.min(len, Math.max(0, n + side * off));
  };
  return spanRect(g, at(from, -1), at(to, 1));
}

// The box from u0 to u1 along the line of an item.
function spanRect(g, u0, u1) {
  const cos = Math.cos(g.angle);
  const sin = Math.sin(g.angle);
  const pts = [
    [u0, g.desc * g.size],
    [u1, g.desc * g.size],
    [u1, g.asc * g.size],
    [u0, g.asc * g.size],
  ].map(([u, v]) => [g.x + u * cos - v * sin, g.y + u * sin + v * cos]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

// The letters of a string, an accent written after its letter with it;
// ligatures are one glyph for several letters.
const LETTER = /\P{M}\p{M}*|\p{M}+/gu;
const GLYPH = /ffi|ffl|f[fil]|\P{M}\p{M}*|\p{M}+/gu;

/**
 * Where the letters `from` to `to` of an item stand, from the glyphs the page
 * draws (interpreter.js). pdf.js tells where an item starts and how long it
 * is; partialRect() reckons as if its letters were all as wide as each other
 * and is two or three letters off in a long line. null: the glyphs there do
 * not match the letters one by one.
 */
export function glyphRect(item, styles, from, to, glyphs) {
  const g = itemGeometry(item, styles);
  const cos = Math.cos(g.angle);
  const sin = Math.sin(g.angle);
  const along = (x, y) => (x - g.x) * cos + (y - g.y) * sin;
  const line = [];
  for (const q of glyphs) {
    const u = along(q.cx, q.cy);
    const v = (q.cy - g.y) * cos - (q.cx - g.x) * sin;
    if (u < -0.5 || u > g.width + 0.5 || v < g.desc * g.size || v > g.asc * g.size) continue;
    const us = q.corners.map(([x, y]) => along(x, y));
    line.push({ u, u0: Math.min(...us), u1: Math.max(...us), blank: q.isSpace });
  }
  line.sort((a, b) => a.u - b.u);
  // (accents that are drawn by themselves have no width; a text drawn twice,
  // a hair apart, is a way to make it bold)
  const places = [];
  for (const q of line) {
    const last = places[places.length - 1];
    if (q.u1 - q.u0 > 0.02 * g.size && !(last && q.u - last.u < 0.25 * (q.u1 - q.u0))) places.push(q);
  }
  for (const pattern of [LETTER, GLYPH]) {
    for (const spaces of [true, false]) {
      const letters = [...item.str.matchAll(pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length, blank: !m[0].trim() })).filter((l) => spaces || !l.blank);
      const drawn = places.filter((q) => spaces || !q.blank);
      if (letters.length !== drawn.length) continue;
      const hit = drawn.filter((_, i) => letters[i].end > from && letters[i].start < to);
      return hit.length ? spanRect(g, Math.min(...hit.map((q) => q.u0)), Math.max(...hit.map((q) => q.u1))) : null;
    }
  }
  return null;
}

/** The rectangles of a match, exact where the glyphs of the page allow it. */
export function exactRects(match, glyphs) {
  if (!match.parts) return match.rects;
  return match.parts.map(({ item, styles, from, to }) => glyphRect(item, styles, from, to, glyphs) || partialRect(item, styles, from, to));
}

/** What to redact for a match: all of its letters and none of those next to it. */
export function redactionRects(match, glyphs) {
  const wider = (r, by) => [r[0] - by, r[1] - by, r[2] + by, r[3] + by];
  // (less than half a comma, which is the narrowest neighbour)
  const hair = (r) => wider(r, Math.min(1, 0.05 * Math.min(r[2] - r[0], r[3] - r[1])));
  if (!match.parts) return match.rects.map(hair);
  return match.parts.map(({ item, styles, from, to }) => {
    const exact = glyphRect(item, styles, from, to, glyphs);
    if (!exact) return wider(partialRect(item, styles, from, to, true), 1);
    // The hidden text of a scan is about where the letters of the picture are.
    const scan = glyphs.some((g) => g.hidden && rectContainsPoint(exact, g.cx, g.cy));
    return scan ? wider(exact, 1) : hair(exact);
  });
}

export function buildPageText(textContent) {
  let text = '';
  const map = []; // per item: {start, end, item}
  for (const item of textContent.items || []) {
    if (typeof item.str !== 'string') continue;
    const start = text.length;
    text += item.str;
    map.push({ start, end: text.length, item });
    if (item.hasEOL) text += ' ';
  }
  return { text, map };
}

function normalizeForSearch(s, matchCase) {
  const n = s.normalize('NFC');
  return matchCase ? n : n.toLocaleLowerCase('vi');
}

/**
 * The page text as it is compared (NFC, lower case) plus, for every unit of
 * it, the position in the original text. Text in decomposed form (an accent
 * stored after its letter, as some PDF producers do) gets shorter when
 * composed, so matches are mapped back per letter-with-accents.
 */
function searchableText(text, matchCase) {
  let hay = '';
  const pos = [];
  const cluster = /\P{M}\p{M}*|\p{M}+/gu;
  let m;
  while ((m = cluster.exec(text))) {
    const n = normalizeForSearch(m[0], matchCase);
    for (let k = 0; k < n.length; k++) pos.push(m.index);
    hay += n;
  }
  pos.push(text.length);
  return { hay, pos };
}

// Places of the query in a text: [{ start, end }].
function matchesIn(text, query, { matchCase = false, wholeWord = false } = {}) {
  if (!query) return [];
  const { hay, pos } = searchableText(text, matchCase);
  const needle = normalizeForSearch(query, matchCase);
  const results = [];
  let from = 0;
  while (from <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, from);
    if (idx < 0) break;
    const end = idx + needle.length;
    const isWordChar = (ch) => !!ch && /[\p{L}\p{N}_]/u.test(ch);
    // Positions in the text itself, not in the compared text.
    if (!wholeWord || (!isWordChar(hay[idx - 1]) && !isWordChar(hay[end]))) results.push({ start: pos[idx], end: pos[end] });
    from = idx + Math.max(1, needle.length);
  }
  return results;
}

const around = (text, start, end) => ({ before: text.slice(Math.max(0, start - 30), start), match: text.slice(start, end), after: text.slice(end, end + 30) });

export function findInPage(textContent, query, opts = {}) {
  const { text, map } = buildPageText(textContent);
  const styles = textContent.styles || {};
  return matchesIn(text, query, opts).map(({ start, end }) => {
    const parts = map
      .filter((m) => m.end > start && m.start < end)
      .map((m) => ({ item: m.item, styles, from: Math.max(start, m.start) - m.start, to: Math.min(end, m.end) - m.start }))
      .filter((p) => p.to > p.from);
    return { start, end, parts, rects: parts.map((p) => partialRect(p.item, styles, p.from, p.to)), ...around(text, start, end) };
  });
}

/** The same in a text box the user put on the page (a line that was edited is one). */
export function findInObject(obj, query, opts, shaper) {
  const { layout, frame, size } = layoutTextObject(obj, shaper, { padding: obj.type === 'freetext' ? obj.padding ?? 4 : 0 });
  let text = '';
  const lines = layout.lines.map((line) => {
    const start = text.length;
    text += `${line.text} `;
    return { ...line, start };
  });
  const { ascent, descent } = shaper.metrics;
  return matchesIn(text, query, opts).map(({ start, end }) => {
    const rects = [];
    for (const line of lines) {
      const a = Math.max(start, line.start) - line.start;
      const b = Math.min(end, line.start + line.text.length) - line.start;
      if (b <= a) continue;
      const p = localToUser(frame, line.x + shaper.measure(line.text.slice(0, a)) * size, line.baseline - ascent * size);
      const q = localToUser(frame, line.x + shaper.measure(line.text.slice(0, b)) * size, line.baseline - descent * size);
      rects.push([Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]);
    }
    return { start, end, rects, ...around(text, start, end) };
  });
}

async function findInObjects(session, entry, query, opts) {
  const out = [];
  const objects = entry.objects || [];
  for (const [i, obj] of objects.entries()) {
    if (obj.hidden || !['text', 'freetext'].includes(obj.type) || !obj.text) continue;
    const shaper = await session.shaperFor(obj).catch(() => null);
    if (!shaper) continue;
    // (letters under the black box of a redaction are not in the file)
    const over = objects.slice(i + 1).filter((o) => o.redaction).map((o) => o.rect);
    const seen = (r) => !over.some((o) => rectContainsPoint(o, (r[0] + r[2]) / 2, (r[1] + r[3]) / 2));
    out.push(...findInObject(obj, query, opts, shaper).filter((m) => m.rects.some(seen)));
  }
  return out;
}

/** unread: a list that takes the numbers (from 0) of the pages whose text could not be read. */
export async function searchDocument(session, query, opts = {}, onProgress = null, isCancelled = () => false, unread = []) {
  const out = [];
  const pages = session.state.pages;
  for (let i = 0; i < pages.length; i++) {
    if (isCancelled()) break;
    const entry = pages[i];
    let found = [];
    try {
      if (entry.src) found = findInPage(await session.getTextContent(entry), query, opts);
    } catch (e) {
      console.warn('search', e);
      unread.push(i);
    }
    for (const m of [...found, ...(await findInObjects(session, entry, query, opts))]) out.push({ pageUid: entry.uid, pageIndex: i, ...m });
    if (onProgress && i % 5 === 0) onProgress(i + 1, pages.length, out.length);
  }
  return out;
}

/**
 * Where else in the file the words stand, that is not text of a page: values
 * of form fields, notes and their authors, addresses of links, bookmarks, the
 * properties of the document, names of attached files. Whoever redacts a name
 * wherever it is found has to know. found: what was found in the pages; what
 * lies under it goes with it. Returns { fields, notes, links: numbers of
 * pages (from 1), bookmarks, properties, files: true or false }.
 */
export async function searchBeside(session, query, opts = {}, found = []) {
  const has = (...texts) => texts.flat(3).some((s) => s != null && matchesIn(String(s), query, opts).length);
  const typed = session.collectFormValues();
  const pages = { fields: new Set(), notes: new Set(), links: new Set() };
  for (const [i, entry] of session.state.pages.entries()) {
    if (entry.objects.some((o) => has(o.contents))) pages.notes.add(i + 1);
    if (entry.objects.some((o) => has(o.action?.url))) pages.links.add(i + 1);
    const annots = (await session.getAllAnnotations(entry).catch(() => [])).filter((a) => a.subtype !== 'Popup' && !entry.annotEdits?.[a.id]?.deleted);
    const areas = found.filter((r) => r.pageUid === entry.uid).flatMap((r) => r.rects);
    const gone = new Set(annotationsUnder(annots, entry.annotEdits, areas, (await session.pageGeometry(entry)).rotation));
    for (const a of annots) {
      if (gone.has(a.id)) continue;
      const value = typed[entry.src.doc]?.[a.id]?.value ?? a.fieldValue;
      // (a choice is kept as its export value, which may not be what is read)
      const shown = (a.options || []).filter((o) => [value].flat().includes(o.exportValue)).map((o) => o.displayValue);
      if (a.subtype === 'Widget' && has(value, shown)) pages.fields.add(i + 1);
      if (a.subtype === 'Link' && has(a.url, a.unsafeUrl)) pages.links.add(i + 1);
      if (a.subtype !== 'Widget' && has(entry.annotEdits?.[a.id]?.contents ?? a.contentsObj?.str, a.titleObj?.str)) pages.notes.add(i + 1);
    }
  }
  const { pdf } = session.sources.get(session.baseId) || {};
  const titles = (list) => (list || []).flatMap((it) => [it.title, ...titles(it.items || it.children)]);
  const { info = {} } = (await pdf?.getMetadata().catch(() => null)) || {};
  const meta = session.state.meta || {};
  return {
    fields: [...pages.fields],
    notes: [...pages.notes],
    links: [...pages.links],
    bookmarks: has(titles(session.state.outline !== undefined ? session.state.outline : await pdf?.getOutline().catch(() => null))),
    properties: has(['Title', 'Author', 'Subject', 'Keywords'].map((k) => meta[k.toLowerCase()] ?? info[k])),
    files: has([...((await pdf?.getAttachments().catch(() => null)) || new Map()).values()].map((f) => f.filename)),
  };
}
