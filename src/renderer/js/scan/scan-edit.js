// Changing the text of a line of a scanned page. The words that were changed
// are taken off the picture and written anew as real text in the font, size
// and colour of the line; every other word keeps its ink. The page entry
// remembers a changed line as a record among its removals:
//   { id, kind: 'scan',
//     line, erase, move, cut, regions,   for the picture, see editLineInk() and builder.js
//     source,                       the line as it was recognised
//     order, whole, extent }        old words and new pieces from left to right, see
//                                   layoutEdit(); whether it was written anew as a
//                                   whole; where it starts and ends now
// and the new words as text objects that name the record and their place in
// it (`fromScan`, `piece`): they can be changed like any other text.
// The order of the removals is the order in which things happened to the
// picture. A line a redaction fell on is closed (redactLines()): its record
// stays in front of the redaction and is a part of the picture from then on,
// as it is after a download, and what is left of the line is read again.
import { uid } from '../ui/dom.js';
import { getShaper } from '../pdf/fonts.js';
import { isDots, layoutEdit, splitWords } from '../../../core/scan-text.js';
import { lineReach, lineRectToUser } from '../../../core/scan-ink.js';
import { rectsIntersect } from '../../../core/matrix.js';
import { STROKES } from '../../../core/scan-fonts.js';

const baselineAt = (line, u) => line.base + line.slope * u;
const middleOf = (line) => (line.left + line.right) / 2;

/** Where a line is on the page (user space), as tall as its letters. */
export function lineRect(line) {
  const v = baselineAt(line, middleOf(line));
  return lineRectToUser(line.rot, [line.left - line.em * 0.12, v - line.em * 0.28, line.right + line.em * 0.12, v + line.em * 0.94]);
}

/** Two descriptions of one line of a page: read twice, or changed since. */
export function sameLine(a, b) {
  if (a.rot !== b.rot) return false;
  const u0 = Math.max(a.left, b.left);
  const u1 = Math.min(a.right, b.right);
  if (u1 - u0 < Math.min(a.right - a.left, b.right - b.left) * 0.4) return false;
  return Math.abs(baselineAt(a, (u0 + u1) / 2) - baselineAt(b, (u0 + u1) / 2)) < Math.min(a.em, b.em) * 0.35;
}

const lastRedaction = (removals) => removals.map((r) => r.kind).lastIndexOf('redact');

/** The records of the lines that can still be changed: those no redaction was made after. */
export const scanRecords = ({ removals = [] }) => removals.slice(lastRedaction(removals) + 1).filter((r) => r.kind === 'scan');

/** The removals a page is read with: all but the lines that can still be changed. */
export function removalsBelow(entry) {
  const open = new Set(scanRecords(entry));
  return (entry.removals || []).filter((r) => !open.has(r));
}

// All a changed line reaches: from its first word to where it may grow.
function reachOf({ source, extent }) {
  const { up, down } = lineReach(source);
  const v = [source.left, source.right].map((u) => baselineAt(source, u));
  return lineRectToUser(source.rot, [Math.min(source.left, extent[0]), Math.min(...v) - source.em * down, Math.max(source.right, source.limit || 0, extent[1]), Math.max(...v) + source.em * up]);
}

/**
 * Puts redactions ([{ kind: 'redact', region }]) into a page entry and closes
 * the changed lines they fall on. The words that were typed in such a line are
 * text of their own from now on (what lies under the redaction goes when the
 * file is built), and the page is read again around them (`typed`).
 */
export function redactLines(entry, redactions) {
  const records = scanRecords(entry);
  const open = new Set(records.filter((r) => !redactions.some((a) => rectsIntersect(a.region, reachOf(r)))));
  const closed = new Set(records.filter((r) => !open.has(r)).map((r) => r.id));
  const typed = new Map([...closed].map((id) => [id, []]));
  entry.objects = (entry.objects || []).map((o) => {
    if (!closed.has(o.fromScan)) return o;
    const { fromScan, piece, ...text } = o;
    typed.get(fromScan).push(o.rect);
    return text;
  });
  entry.removals = [...(entry.removals || []).filter((r) => !open.has(r)).map((r) => (closed.has(r.id) ? { ...r, typed: typed.get(r.id) } : r)), ...redactions, ...open];
}

/** Where a page must not be read: under its redactions and where the words of closed lines stand. */
export const coveredRects = (entry) => removalsBelow(entry).flatMap((r) => (r.kind === 'redact' ? [r.region] : r.typed || []));

/**
 * The lines of a page as they can be edited: [{ line, record, text }].
 * A line that was changed is described by its record.
 */
export function linesOf(entry, recognised) {
  const records = scanRecords(entry);
  const free = recognised.filter((l) => !records.some((r) => sameLine(r.source, l)));
  return [...records.map((record) => ({ line: record.source, record, text: textOf(entry, record) })), ...free.map((line) => ({ line, record: null, text: lineText(line) }))];
}

/** What a changed line says now. */
function textOf(entry, record) {
  const pieces = new Map((entry.objects || []).filter((o) => o.fromScan === record.id).map((o) => [o.piece, o.text]));
  const parts = record.order.map((p) => (typeof p === 'number' ? record.source.words[p].t : p.n ? '.'.repeat(p.n) : pieces.get(p.piece) || ''));
  return splitWords(parts.join(' ')).join(' ');
}

export const lineText = (line) => line.words.map((w) => w.t).join(' ');

/** Where the ink of a text starts and how wide it is, in ems. */
function inkOf(shaper, text) {
  let x = 0;
  let from = Infinity;
  let to = -Infinity;
  for (const { text: part, face } of shaper.runs(text)) {
    const { font, upm } = face.metrics;
    for (const g of font.layout(part).glyphs) {
      const box = g.bbox;
      if (box && box.maxX > box.minX) {
        from = Math.min(from, x + box.minX / upm);
        to = Math.max(to, x + box.maxX / upm);
      }
      x += g.advanceWidth / upm;
    }
  }
  return to > from ? { left: from, width: to - from, advance: x } : { left: 0, width: x, advance: x };
}

// Height of a text box: as much as the lines above and below leave.
const lineHeightOf = (line) => Math.round(Math.max(1.12, Math.min(1.3, (line.above || 99) / line.em, (line.below || 99) / line.em)) * 100) / 100;

/** Rectangle (user space) of a one-line text box whose baseline is at v and whose text starts at u. */
function textRect(line, { u, v, width, size, lineHeight, metrics }) {
  const top = v + (lineHeight * size - (metrics.ascent - metrics.descent) * size) / 2 + metrics.ascent * size;
  return lineRectToUser(line.rot, [u, top - lineHeight * size, u + width, top]);
}

/**
 * How much thicker than in the font strokes of a size have to be to look
 * like the ones the scan has next to them (in ems).
 */
function weightOf(line, font, size) {
  const strokes = STROKES[font.family];
  const stroke = strokes ? strokes[(font.bold ? 'bold' : '') + (font.italic ? 'italic' : '') || 'regular'] : 0.07;
  const weight = Math.min(stroke * 0.6, (line.gain || 0) / size);
  return weight > 0.002 ? { weight: Math.round(weight * 10000) / 10000 } : {};
}

const styleKey = (o) => JSON.stringify([o.font.family, !!o.font.bold, !!o.font.italic, o.size, o.color, !!o.underline, !!o.strike]);

/**
 * The text object a line is typed in: it lies over the line on a ground of
 * the colour of the paper. Nothing of the document is changed by it.
 */
export async function draftOf({ line, record, text }, entry) {
  const own = record && record.whole ? (entry.objects || []).find((o) => o.fromScan === record.id) : null;
  const style = own ? { font: own.font, size: own.size, color: own.color, underline: own.underline, strike: own.strike } : { font: line.font, size: Math.round(line.em * 10) / 10, color: line.color };
  const lineHeight = lineHeightOf(line);
  const draft = { id: uid('o'), type: 'text', rot: line.rot, text, align: 'left', lineHeight, wrap: false, paper: line.paper, ...style, ...weightOf(line, style.font, style.size) };
  let ink = null;
  let metrics = { ascent: 0.891, descent: -0.216 };
  try {
    const shaper = await getShaper(style.font, text);
    ink = inkOf(shaper, text || ' ');
    metrics = shaper.metrics;
  } catch {
    // (no font without a connection: the box opens in a font of the browser)
  }
  const [left, right] = record && text ? record.extent : [line.left, line.right];
  const width = right - left;
  draft.rect = textRect(line, { u: left - (ink ? ink.left * style.size : 0), v: baselineAt(line, middleOf(line)), width, size: style.size, lineHeight, metrics });
  // The words stand where they are on the paper: the gaps of a justified
  // line are wider than a space.
  const gaps = splitWords(text).length - 1;
  if (ink && gaps > 0) draft.wordSpacing = Math.max(-0.12, Math.min(0.8, (width / style.size - ink.width) / gaps));
  return draft;
}

/**
 * What comes of a line after it was typed over. Returns null when nothing
 * was changed, otherwise { record, objects, overflow, uncovered }; record is
 * null when the line says again what the paper says.
 * before / after: the text object at the start and at the end of typing.
 */
export async function changedLine({ line, record }, before, after, text) {
  const said = splitWords(before.text).join(' ');
  const says = splitWords(text).join(' ');
  const restyled = styleKey(before) !== styleKey(after);
  if (says === said && !restyled) return null;
  const whole = restyled || !!(record && record.whole);
  if (!whole && says === lineText(line)) return { record: null, objects: [], overflow: 0, uncovered: [] };

  // New words look like the ones they replace, unless the user chose a style.
  const styleOf = (like) => {
    if (whole) return { font: after.font, size: after.size, color: after.color, ...(after.underline ? { underline: true } : {}), ...(after.strike ? { strike: true } : {}) };
    const w = line.words[like] || line.words[0];
    return { font: { family: line.font.family, bold: !!w.bold, italic: !!w.italic }, size: after.size, color: line.color };
  };
  const fonts = new Map();
  for (const like of whole ? [0] : line.words.keys()) {
    const { font } = styleOf(like);
    const key = JSON.stringify(font);
    if (!fonts.has(key)) fonts.set(key, null);
  }
  await Promise.all([...fonts.keys()].map(async (key) => fonts.set(key, await getShaper(JSON.parse(key), says))));
  const styles = new Map();
  const ink = (str, like) => {
    const style = styleOf(like);
    const key = JSON.stringify(style);
    styles.set(key, style);
    const i = inkOf(fonts.get(JSON.stringify(style.font)), str);
    return { left: i.left * style.size, width: i.width * style.size, right: (i.advance - i.left - i.width) * style.size, style: key };
  };
  const shown = Object.fromEntries((record ? record.order : []).filter((p) => p.end).map((p) => [p.dots, p.n]));
  const plan = layoutEdit(line, says, ink, { whole, shown });
  if (!plan) return { record: null, objects: [], overflow: 0, uncovered: [] };

  const id = record ? record.id : uid('r');
  const now = new Date().toISOString();
  const lineHeight = lineHeightOf(line);
  const objects = plan.pieces.map((p, i) => {
    const style = styles.get(p.style);
    const shaper = fonts.get(JSON.stringify(style.font));
    const width = shaper.measure(p.text) * style.size + 1;
    return {
      id: uid('o'),
      type: 'text',
      rect: textRect(line, { u: p.origin, v: baselineAt(line, p.u + p.width / 2), width, size: style.size, lineHeight, metrics: shaper.metrics }),
      rot: line.rot,
      text: p.text,
      ...style,
      ...weightOf(line, style.font, style.size),
      align: 'left',
      lineHeight,
      wrap: false,
      fromScan: id,
      piece: i,
      created: now,
      modified: now,
    };
  });
  const { rot, base, slope, em, above, below, words, rules } = line;
  const region = (u0, u1) => {
    const v = baselineAt(line, (u0 + u1) / 2);
    return lineRectToUser(rot, [u0, v - em * 0.25, u1, v + em * 0.8]);
  };
  return {
    record: {
      id,
      kind: 'scan',
      line: { rot, base, slope, em, above, below, rules, words: words.map((w) => (isDots(w.t) ? [w.u0, w.u1, true] : [w.u0, w.u1])) },
      erase: plan.erase,
      move: plan.move,
      cut: plan.cut,
      // Hidden text a scanner put behind the picture goes with its words.
      regions: [...plan.erase.map((i) => region(words[i].u0, words[i].u1)), ...plan.cut.map(([, u0, u1]) => region(u0, u1))],
      source: line,
      order: plan.order,
      whole,
      extent: [plan.left, plan.right],
    },
    objects,
    overflow: plan.overflow,
    uncovered: [...new Set([...fonts.values()].flatMap((s) => s.uncovered || []))],
  };
}

/** Puts what changedLine() returned into a page entry (the previous state of the line goes). */
export function storeLine(entry, previous, { record, objects }) {
  const at = previous ? entry.removals.findIndex((r) => r.id === previous.id) : -1;
  entry.removals = (entry.removals || []).filter((r) => !previous || r.id !== previous.id);
  if (record) entry.removals.splice(at < 0 ? entry.removals.length : at, 0, record);
  entry.objects = [...(entry.objects || []).filter((o) => !previous || o.fromScan !== previous.id), ...objects];
}
