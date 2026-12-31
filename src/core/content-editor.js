// Rewrites page content streams: removes glyphs inside regions (text editing
// and redaction), deletes/transforms/replaces images and removes vector paths.
// Shared objects are never mutated: modified streams and resource
// dictionaries are cloned (copy-on-write).
import { PDFStream, PDFDict, PDFRef } from '@cantoo/pdf-lib';
import { inlineImageStream } from './image-stream.js';
import { PdfDictValue, PdfName, PdfString, serializeValue, buildContentStream, formatNumber } from './content-stream.js';
import { interpretContent } from './interpreter.js';
import { FontInfoCache } from './font-info.js';
import { multiply, invert, rectContainsPoint, rectContainsRect, rectsIntersect, intersectionRect, normRect, transformRect } from './matrix.js';
import { lineBounds } from './scan-ink.js';
import { N, get, getDict, getNumber, resolve, pageContentBytes, shallowCloneDict } from './pdf-objects.js';
import { STAND_INS, dropStandIns } from './structure.js';

export function analyzePageContent(doc, page, { collectPaths = true } = {}) {
  const context = doc.context;
  const bytes = pageContentBytes(context, page.node);
  const resources = page.node.Resources ? page.node.Resources() : getDict(context, page.node, 'Resources');
  return interpretContent({
    context,
    bytes,
    resources,
    fontCache: new FontInfoCache(context),
    collectPaths,
  });
}

function pointInRegions(regions, x, y) {
  for (const r of regions) if (rectContainsPoint(r, x, y)) return true;
  return false;
}

// Builds the replacement TJ elements for a run with some glyphs removed.
function buildRunElements(run, removeFlags) {
  const fs = run.fontSize;
  const th = run.th;
  if (!fs || (!run.vertical && !th)) return null;
  const out = [];
  let pending = 0;
  const flushNum = () => {
    if (Math.abs(pending) > 1e-6) out.push(Math.round(pending * 1000) / 1000);
    pending = 0;
  };
  let gi = 0;
  for (let ei = 0; ei < run.elements.length; ei++) {
    const el = run.elements[ei];
    if (typeof el === 'number') {
      pending += el;
      continue;
    }
    if (!(el instanceof PdfString)) continue;
    let segStart = -1;
    let segEnd = -1;
    const flushSeg = () => {
      if (segStart >= 0) {
        flushNum();
        out.push(new PdfString(el.bytes.slice(segStart, segEnd), true));
        segStart = -1;
      }
    };
    while (gi < run.glyphs.length && run.glyphs[gi].ei === ei) {
      const g = run.glyphs[gi];
      if (removeFlags[gi]) {
        flushSeg();
        pending += run.vertical ? -(g.adv / fs) * 1000 : -(g.adv / (fs * th)) * 1000;
      } else {
        if (segStart < 0) segStart = g.pos;
        segEnd = g.pos + g.len;
      }
      gi++;
    }
    flushSeg();
  }
  flushNum();
  return out;
}

function runReplacementItems(run, op, elements) {
  const items = [];
  if (op.op === "'") items.push('T*');
  if (op.op === '"') {
    items.push(`${formatNumber(typeof op.args[0] === 'number' ? op.args[0] : 0)} Tw`);
    items.push(`${formatNumber(typeof op.args[1] === 'number' ? op.args[1] : 0)} Tc`);
    items.push('T*');
  }
  items.push(serializeValue(elements) + ' TJ');
  return items;
}

class ModTree {
  constructor() {
    this.map = new Map(); // opIndex -> {replace: items[]} | {form: ModTree} | {wrap: {before, after}}
  }
  at(path) {
    let tree = this;
    for (let i = 0; i < path.length - 1; i++) {
      let entry = tree.map.get(path[i]);
      if (!entry || !entry.form) {
        entry = { form: new ModTree() };
        tree.map.set(path[i], entry);
      }
      tree = entry.form;
    }
    return { tree, index: path[path.length - 1] };
  }
  setReplace(path, items) {
    const { tree, index } = this.at(path);
    tree.map.set(index, { replace: items });
  }
  setWrap(path, before, after, newName) {
    const { tree, index } = this.at(path);
    tree.map.set(index, { wrap: { before, after, newName } });
  }
  has(path) {
    let tree = this;
    for (let i = 0; i < path.length - 1; i++) {
      const entry = tree.map.get(path[i]);
      if (!entry || !entry.form) return false;
      tree = entry.form;
    }
    return tree.map.has(path[path.length - 1]);
  }
  /** Whether the operator at `path`, or what draws it, was taken out. */
  gone(path) {
    let tree = this;
    for (let i = 0; i < path.length; i++) {
      const entry = tree.map.get(path[i]);
      if (!entry) return false;
      if (entry.replace) return i < path.length - 1 || !entry.replace.length;
      if (!entry.form) return false;
      tree = entry.form;
    }
    return false;
  }
  get size() {
    return this.map.size;
  }
}

function uniqueKey(dict, base) {
  let i = 1;
  let name = base;
  while (dict.has(N(name))) name = `${base}${i++}`;
  return name;
}

// The parts of a resource dictionary that get new names, each part cloned
// once: names('Pattern') -> dictionary to write into.
function resourceWriter(context, resources) {
  const parts = new Map();
  let cloned = null;
  return {
    get resources() {
      return cloned || resources;
    },
    add(part, base, value) {
      if (!cloned) cloned = resources ? shallowCloneDict(context, resources) : context.obj({});
      if (!parts.has(part)) {
        const old = getDict(context, cloned, part);
        parts.set(part, old ? shallowCloneDict(context, old) : context.obj({}));
        cloned.set(N(part), parts.get(part));
      }
      const key = uniqueKey(parts.get(part), base);
      parts.get(part).set(N(key), value);
      return key;
    },
  };
}

// What other programs keep for themselves about a form, often a copy of its
// content, or files that belong to it: not true any more of a changed one.
const NOT_COPIED = new Set(['Length', 'Filter', 'DecodeParms', 'PieceInfo', 'Metadata', 'LastModified', 'AF']);

function findForm(model, opIndex) {
  return model.forms.find((f) => f.opIndex === opIndex);
}

// The form, pattern or mask an operator brings into the content, with what
// is in it: { stream, ref, model } or undefined.
function contentAt(model, opIndex) {
  const form = findForm(model, opIndex);
  if (form) return form;
  const paint = model.paints.find((p) => p.opIndex === opIndex);
  return paint && { kind: paint.kind, name: paint.name, ref: paint.ref, stream: paint.stream, model: paint.read() };
}

/**
 * Text that stands for a piece of the content (/Span <</ActualText ...>> BDC
 * ... EMC, written by Word and LibreOffice, and by Acrobat for scans it has
 * read) tells what was there after the content was changed: it is what
 * programs copy, search and read aloud. It goes with the first change within
 * the piece. changed: gets what dropStandIns() needs to do the same for the
 * structure of the document.
 */
function planStandIns(context, model, tree, owner, changed) {
  // (a picture that was only moved is the same picture)
  const ops = [...tree.map].filter(([, entry]) => !entry.wrap || entry.wrap.newName).map(([index]) => index);
  if (!ops.length) return;
  ops.sort((a, b) => a - b);
  for (const index of ops) {
    const drawn = model.images.find((x) => x.opIndex === index) || contentAt(model, index);
    if (drawn && drawn.stream) changed.push({ owner: drawn.stream.dict });
    const sub = tree.map.get(index).form;
    if (sub && drawn && drawn.model) planStandIns(context, drawn.model, sub, drawn.stream.dict, changed);
  }
  const ids = [];
  const properties = getDict(context, model.resources, 'Properties');
  for (const m of model.marked) {
    const first = ops.find((index) => index > m.startOp);
    if (first === undefined || first >= m.endOp) continue;
    const [tag, props] = model.ops[m.startOp].args;
    if (props instanceof PdfName) {
      const listed = getDict(context, properties, props.name);
      if (!listed || m.tag === 'OC') continue;
      for (const key of STAND_INS) listed.delete(key);
      ids.push(getNumber(context, listed, 'MCID'));
    } else if (props instanceof PdfDictValue) {
      ids.push(props.get('MCID'));
      const rest = new Map([...props.map].filter(([key]) => !STAND_INS.includes(N(key))));
      if (rest.size < props.map.size && !tree.map.has(m.startOp)) tree.map.set(m.startOp, { replace: [`${serializeValue(tag)} ${serializeValue(new PdfDictValue(rest))} BDC`] });
    }
  }
  changed.push({ owner, ids: ids.filter((id) => typeof id === 'number') });
}

function rewriteModel(context, model, tree, state) {
  const names = resourceWriter(context, model.resources);
  const items = [];
  for (let i = 0; i < model.ops.length; i++) {
    const entry = tree.map.get(i);
    const op = model.ops[i];
    if (!entry) {
      items.push(op);
      continue;
    }
    if (op.op === 'Do' && !(entry.wrap && !entry.wrap.newName)) {
      const drawn = [...model.images, ...model.forms].find((x) => x.opIndex === i);
      if (drawn && drawn.ref) state.replaced.push(drawn.ref);
    }
    if (entry.replace) {
      for (const it of entry.replace) items.push(it);
      continue;
    }
    if (entry.wrap) {
      if (entry.wrap.before) items.push(entry.wrap.before);
      if (entry.wrap.newName) items.push(serializeValue(new PdfName(names.add('XObject', entry.wrap.newName.base, entry.wrap.newName.ref))) + ' Do');
      else items.push(op);
      if (entry.wrap.after) items.push(entry.wrap.after);
      continue;
    }
    const inside = entry.form && contentAt(model, i);
    if (!inside || !inside.model) {
      items.push(op);
      continue;
    }
    const sub = rewriteModel(context, inside.model, entry.form, state);
    const newStream = context.flateStream(sub.bytes, {});
    for (const [k, v] of inside.stream.dict.entries()) if (!NOT_COPIED.has(k.decodeText())) newStream.dict.set(k, v);
    if (sub.resources) newStream.dict.set(N('Resources'), sub.resources);
    const newRef = context.register(newStream);
    if (inside.ref) state.renewed.set(inside.ref.tag, newRef);
    if (inside.kind && inside.ref) state.replaced.push(inside.ref);
    if (inside.kind === 'pattern') {
      const args = [...op.args.slice(0, -1), new PdfName(names.add('Pattern', `${inside.name}e`, newRef))];
      items.push(`${args.map(serializeValue).join(' ')} ${op.op}`);
    } else if (inside.kind === 'mask') {
      const gs = shallowCloneDict(context, getDict(context, getDict(context, model.resources, 'ExtGState'), inside.name));
      const mask = shallowCloneDict(context, getDict(context, gs, 'SMask'));
      mask.set(N('G'), newRef);
      gs.set(N('SMask'), mask);
      items.push(serializeValue(new PdfName(names.add('ExtGState', `${inside.name}e`, gs))) + ' gs');
    } else {
      items.push(serializeValue(new PdfName(names.add('XObject', `${inside.name}e`, newRef))) + ' Do');
    }
    state.formsRewritten++;
  }
  return { bytes: buildContentStream(items, model.bytes), resources: names.resources };
}

/**
 * Computes glyph removal for a set of regions.
 * Returns number of removed glyphs. Adds modifications into `tree`.
 */
function planTextRemoval(model, regions, tree, prefix = [], stats, filter) {
  for (const run of model.textRuns) {
    const path = [...prefix, run.opIndex];
    if (!run.glyphs.length || !run.bbox || tree.gone(path)) continue;
    let any = false;
    const flags = new Array(run.glyphs.length);
    for (let gi = 0; gi < run.glyphs.length; gi++) {
      const g = run.glyphs[gi];
      const inside = pointInRegions(regions, g.cx, g.cy) && (!filter || filter(run, g));
      flags[gi] = inside;
      if (inside) any = true;
    }
    if (!any) continue;
    // (letters of no size are all in one place, and take nothing along)
    const elements = buildRunElements(run, flags) || [];
    const op = model.ops[run.opIndex];
    tree.setReplace(path, runReplacementItems(run, op, elements));
    stats.glyphsRemoved += flags.filter(Boolean).length;
  }
  for (const f of model.forms) {
    if (f.model) planTextRemoval(f.model, regions, tree, [...prefix, f.opIndex], stats, filter);
  }
}

/**
 * Finds the images a redaction or a changed line of scanned text lies on:
 * those covered whole are removed, of the others some pixels have to change.
 * moved: path -> { matrix, stream, before, after } of images that were moved
 * or replaced, { deleted } of those that are gone (what the user sees is what
 * is redacted, not where it was).
 */
function planImagePixels(context, model, regions, scans, moved, tree, prefix, stats) {
  for (const img of model.images) {
    const path = [...prefix, img.opIndex];
    const edit = moved.get(path.join('/'));
    if ((edit && edit.deleted) || tree.gone(path)) continue;
    const matrix = edit && edit.matrix;
    const image = matrix || (edit && edit.stream) || img.inline ? { ...img } : img;
    if (matrix) {
      image.ctm = multiply(img.ctm, matrix);
      image.bbox = transformRect(matrix, img.bbox);
    }
    if (edit && edit.stream) image.stream = edit.stream;
    else if (img.inline) image.stream = inlineImageStream(context, model.ops[img.opIndex], model.resources);
    const redact = regions.filter((r) => rectsIntersect(r, image.bbox));
    if (redact.some((r) => rectContainsRect(r, image.bbox, 0.5))) {
      tree.setReplace(path, []);
      stats.imagesRemoved++;
      continue;
    }
    const scan = scans.filter((s) => rectsIntersect(lineBounds(s.line), image.bbox));
    if (redact.length || scan.length) stats.partialImages.push({ image, path, redact, scan, before: edit ? edit.before : null, after: edit ? edit.after : null });
  }
  for (const f of model.forms) {
    if (f.model) planImagePixels(context, f.model, regions, scans, moved, tree, [...prefix, f.opIndex], stats);
  }
}

// Removes marked-content sequences such as /Artifact <</Subtype /Watermark>>.
function planArtifactRemoval(model, subtypes, tree, prefix, stats) {
  const wanted = new Set(subtypes);
  const ranges = model.marked
    .filter((m) => m.tag === 'Artifact' && m.props && wanted.has(m.props.Subtype))
    .sort((a, b) => a.startOp - b.startOp);
  let lastEnd = -1;
  for (const r of ranges) {
    if (r.startOp <= lastEnd) continue;
    for (let k = r.startOp; k <= r.endOp; k++) tree.setReplace([...prefix, k], []);
    lastEnd = r.endOp;
    stats.artifactsRemoved++;
  }
  for (const f of model.forms) {
    if (f.model && !tree.has([...prefix, f.opIndex])) planArtifactRemoval(f.model, subtypes, tree, [...prefix, f.opIndex], stats);
  }
}

const PATH_OPS = new Set(['m', 'l', 'c', 'v', 'y', 're', 'h']);

// Takes shapes out of a page: text a program turned into outlines is one
// path with a piece for every letter, so the pieces that are covered go and
// the others stay.
function planPathRedaction(model, regions, tree, prefix, stats) {
  const covered = (bbox) => regions.some((r) => rectContainsRect(r, bbox, 0.5));
  const drop = (from, to) => {
    for (let k = from; k <= to; k++) if (PATH_OPS.has(model.ops[k].op) && !tree.gone([...prefix, k])) tree.setReplace([...prefix, k], []);
  };
  for (const p of [...model.paths, ...model.clips]) {
    if (p.startOp < 0 || tree.gone([...prefix, p.startOp])) continue;
    if (!covered(p.bbox)) {
      const inside = p.subpaths.filter((sub) => covered(sub.bbox));
      for (const sub of inside) drop(sub.startOp, sub.endOp);
      if (inside.length) stats.pathsRemoved++;
      continue;
    }
    drop(p.startOp, p.endOp);
    if (p.clips) {
      // Nothing shows through what was cut out by these shapes.
      tree.setReplace([...prefix, p.startOp], ['0 0 0 0 re']);
      if (p.kind !== 'clip') tree.setReplace([...prefix, p.endOp], ['n']);
    } else {
      tree.setReplace([...prefix, p.endOp], []);
    }
    stats.pathsRemoved++;
  }
  for (const f of model.forms) {
    if (f.model) planPathRedaction(f.model, regions, tree, [...prefix, f.opIndex], stats);
  }
}

const MAX_TILES = 2000;

// The parts of the cell of a tiling pattern that show nowhere but under the
// regions, as rectangles on the first cell. What also shows beside them (the
// background of a page, a logo on every line) is no secret, and stays.
function regionsOfCell(paint, regions) {
  const { matrix } = paint;
  const inv = invert(matrix);
  if (!inv || !paint.bbox) return [];
  const xstep = Math.abs(paint.xstep) || paint.bbox[2] - paint.bbox[0];
  const ystep = Math.abs(paint.ystep) || paint.bbox[3] - paint.bbox[1];
  if (!(xstep > 0) || !(ystep > 0)) return [];
  const [x0, y0, x1, y1] = normRect(paint.bbox);
  // Tiles (i, j) of which a part lies in a rectangle of the page.
  const tilesIn = (rect) => {
    const r = transformRect(inv, rect);
    const from = [Math.floor((r[0] - x1) / xstep) + 1, Math.floor((r[1] - y1) / ystep) + 1];
    const to = [Math.ceil((r[2] - x0) / xstep) - 1, Math.ceil((r[3] - y0) / ystep) - 1];
    return { from, to, count: Math.max(0, to[0] - from[0] + 1) * Math.max(0, to[1] - from[1] + 1) };
  };
  const shift = (i, j) => [matrix[0] * i * xstep + matrix[2] * j * ystep, matrix[1] * i * xstep + matrix[3] * j * ystep];
  const moved = (r, [dx, dy]) => [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
  const cell = transformRect(matrix, [x0, y0, x1, y1]);
  const showsBeside = (part) =>
    paint.areas.some((area) => {
      const { from, to } = tilesIn(area);
      let tried = 0;
      for (let j = from[1]; j <= to[1]; j++)
        for (let i = from[0]; i <= to[0]; i++) {
          if (++tried > MAX_TILES) return false;
          const there = moved(part, shift(i, j));
          if (rectContainsRect(area, there, 0.01) && !regions.some((r) => rectsIntersect(r, there))) return true;
        }
      return false;
    });
  const parts = new Map();
  for (const area of paint.areas) {
    for (const region of regions) {
      const both = intersectionRect(area, region);
      if (!both) continue;
      const { from, to, count } = tilesIn(both);
      const whole = count > MAX_TILES;
      for (let j = from[1]; j <= (whole ? from[1] : to[1]); j++)
        for (let i = from[0]; i <= (whole ? from[0] : to[0]); i++) {
          const [dx, dy] = shift(i, j);
          const part = whole ? cell : intersectionRect(cell, moved(region, [-dx, -dy]));
          if (part) parts.set(part.map((v) => v.toFixed(2)).join(' '), part);
        }
    }
  }
  return [...parts.values()].filter((part) => !showsBeside(part));
}

/**
 * Takes what lies under the regions out of everything a page draws: text,
 * shapes, pictures, and the patterns and masks these are drawn with. Throws
 * when something under them cannot be looked into.
 */
function planRedaction(context, model, regions, scans, moved, tree, prefix, stats) {
  planPathRedaction(model, regions, tree, prefix, stats);
  planImagePixels(context, model, regions, scans, moved, tree, prefix, stats);
  planInside(context, model, regions, tree, prefix, stats);
}

function planInside(context, model, regions, tree, prefix, stats) {
  for (const f of model.forms) {
    const path = [...prefix, f.opIndex];
    if (tree.gone(path)) continue;
    if (f.model) planInside(context, f.model, regions, tree, path, stats);
    else if (!f.box || regions.some((r) => rectsIntersect(r, f.box))) throw new Error(`form ${f.name} cannot be read`);
  }
  for (const paint of model.paints) {
    const path = [...prefix, paint.opIndex];
    if (tree.gone(path)) continue;
    const box = paint.bbox && transformRect(paint.matrix, paint.bbox);
    const inside = paint.kind === 'pattern' ? regionsOfCell(paint, regions) : regions.filter((r) => !box || rectsIntersect(r, box));
    if (!inside.length) continue;
    const sub = paint.read();
    if (!sub) throw new Error(`${paint.kind} ${paint.name} cannot be read`);
    planTextRemoval(sub, inside, tree, path, stats);
    planRedaction(context, sub, inside, [], new Map(), tree, path, stats);
  }
}

function getOpAtPath(model, path) {
  let m = model;
  for (let i = 0; i < path.length - 1; i++) {
    const f = findForm(m, path[i]);
    if (!f || !f.model) return null;
    m = f.model;
  }
  return { model: m, op: m.ops[path[path.length - 1]] };
}

function findImageByPath(model, path) {
  const found = getOpAtPath(model, path);
  if (!found) return null;
  return found.model.images.find((im) => im.opIndex === path[path.length - 1]) || null;
}

function matrixToCm(m) {
  return m.map((v) => formatNumber(Math.round(v * 100000) / 100000)).join(' ') + ' cm';
}

/**
 * Applies content edits to a page (PDFPage from pdf-lib).
 * edits = {
 *   removeTextRegions: [[x0,y0,x1,y1], ...],
 *   redactRegions: [[x0,y0,x1,y1], ...],   // text + images + covered paths
 *   imageEdits: [{ path, action: 'delete'|'transform'|'replace', matrix?, replacementRef? }],
 *   scanEdits: [{ line, erase, move, cut, after }],  // changed lines of scanned text (see scan-ink.js);
 *       after: the redactions that were there before the line was changed
 *   imageReplacer: async (image, { redact, scan }) => PDFRef|null, changes pixels of an image
 *                  (null: nothing in it had to change; throws when it cannot)
 * }
 * Returns stats; stats.partialImages lists the images whose pixels had to
 * change, `handled` when that was done; stats.replaced the pictures and forms
 * the page no longer draws here, stats.renewed the forms drawn in place of
 * some of them (see dropReplaced()).
 */
export async function applyContentEdits(doc, page, edits, model = null) {
  const context = doc.context;
  const stats = { glyphsRemoved: 0, imagesRemoved: 0, pathsRemoved: 0, partialImages: [], replaced: [], renewed: new Map(), formsRewritten: 0, imagesEdited: 0, artifactsRemoved: 0 };
  const removeRegions = (edits.removeTextRegions || []).filter(Boolean);
  const redactRegions = (edits.redactRegions || []).filter(Boolean);
  const scanEdits = (edits.scanEdits || []).filter((s) => s.line && (s.erase.length || s.move.length || (s.cut || []).length));
  const imageEdits = edits.imageEdits || [];
  const artifacts = edits.removeArtifacts || [];
  if (!removeRegions.length && !redactRegions.length && !scanEdits.length && !imageEdits.length && !artifacts.length) return stats;

  model = model || analyzePageContent(doc, page);
  const tree = new ModTree();

  // Image edits first (their op indices are stable within the model).
  const moved = new Map();
  for (const ie of imageEdits) {
    const img = findImageByPath(model, ie.path);
    if (!img) continue;
    if (ie.action === 'delete') {
      tree.setReplace(ie.path, []);
      moved.set(ie.path.join('/'), { deleted: true });
      stats.imagesEdited++;
    } else if (ie.action === 'transform' || ie.action === 'replace') {
      const T = ie.matrix || [1, 0, 0, 1, 0, 0];
      const inv = invert(img.ctm);
      let before = null;
      let after = null;
      if (inv) {
        // cm M with M = CTM * T * CTM^-1 applies T in the coordinate space of the parent content.
        const M = multiply(multiply(img.ctm, T), inv);
        before = 'q ' + matrixToCm(M);
        after = 'Q';
      }
      const newName = ie.action === 'replace' && ie.replacementRef && !img.inline ? { base: 'ImR', ref: ie.replacementRef } : null;
      tree.setWrap(ie.path, before, after, newName);
      const stream = newName ? resolve(context, ie.replacementRef) : null;
      moved.set(ie.path.join('/'), { matrix: inv ? T : null, stream: stream instanceof PDFStream ? stream : null, before, after });
      stats.imagesEdited++;
    }
  }

  if (artifacts.length) planArtifactRemoval(model, artifacts, tree, [], stats);
  // (all at once: what is written for a run replaces what was written before)
  planTextRemoval(model, [...removeRegions, ...redactRegions], tree, [], stats);
  if (redactRegions.length) planRedaction(context, model, redactRegions, scanEdits, moved, tree, [], stats);
  else if (scanEdits.length) planImagePixels(context, model, [], scanEdits, moved, tree, [], stats);
  if (edits.imageReplacer) {
    for (const pi of stats.partialImages) {
      try {
        const ref = await edits.imageReplacer(pi.image, { redact: pi.redact, scan: pi.scan });
        if (ref) tree.setWrap(pi.path, pi.before, pi.after, { base: 'ImR', ref });
        pi.handled = true;
      } catch (e) {
        pi.error = String(e && e.message ? e.message : e);
      }
    }
  }

  if (!tree.size) return stats;
  const changed = [];
  planStandIns(context, model, tree, page.node, changed);
  dropStandIns(doc, changed);
  const state = { formsRewritten: 0, replaced: stats.replaced, renewed: stats.renewed };
  const result = rewriteModel(context, model, tree, state);
  stats.formsRewritten = state.formsRewritten;
  const newStream = context.flateStream(result.bytes, {});
  const newRef = context.register(newStream);
  page.node.set(N('Contents'), context.obj([newRef]));
  if (result.resources && result.resources !== model.resources) {
    page.node.set(N('Resources'), result.resources);
  }
  // pdf-lib caches "normalized" state; reset so later drawing wraps the new content.
  if ('normalized' in page.node) page.node.normalized = false;
  if ('contentStream' in page) {
    page.contentStream = undefined;
    page.contentStreamRef = undefined;
  }
  return stats;
}

export { getOpAtPath, findImageByPath, intersectionRect };
