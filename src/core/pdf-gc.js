// What was taken out of a document has to be gone from the file: pages that
// were deleted, pictures and forms that were replaced, and every object that
// is no longer reachable from the trailer.
import { PDFRef, PDFDict, PDFArray, PDFName, PDFNull, PDFObjectCopier, PDFPage, PDFStream, PDFPageLeaf } from '@cantoo/pdf-lib';
import { N, getArray, getDict, nameOf, pageContentBytes, resolve, streamContents } from './pdf-objects.js';
import { parseContentStream, PdfName } from './content-stream.js';
import { dropPairs, pruneStructure, treePairs } from './structure.js';

export function collectGarbage(doc, extraRoots = []) {
  const ctx = doc.context;
  const seen = new Set();
  const stack = [];
  const t = ctx.trailerInfo;
  for (const r of [t.Root, t.Info, t.Encrypt, ...extraRoots]) if (r) stack.push(r);
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue;
      seen.add(o.tag);
      const v = ctx.lookup(o);
      if (v) stack.push(v);
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) stack.push(v);
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) stack.push(o.get(i));
    } else if (o instanceof PDFStream) {
      stack.push(o.dict);
    }
  }
  let removed = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) {
    if (!seen.has(ref.tag)) {
      ctx.delete(ref);
      removed++;
    }
  }
  return removed;
}

// The parts of a resource dictionary whose entries bring content of their own:
// pictures and forms, patterns, and the masks among the graphics states.
const DRAWN = ['XObject', 'Pattern', 'ExtGState'];

// What an entry of these parts draws with: the reference of a picture, form
// or pattern; the group of the mask of a graphics state.
function drawnRef(ctx, part, value) {
  if (part !== 'ExtGState') return value instanceof PDFRef ? value : null;
  const state = resolve(ctx, value);
  const mask = state instanceof PDFDict && getDict(ctx, state, 'SMask');
  const group = mask && mask.get(N('G'));
  return group instanceof PDFRef ? group : null;
}

// seen: dictionaries that are left out, and the ones that were gone through.
function* drawnEntries(ctx, resources, seen) {
  for (const part of DRAWN) {
    const dict = resources && getDict(ctx, resources, part);
    if (seen && seen.has(dict)) continue;
    if (seen) seen.add(dict);
    for (const [key, value] of dict ? dict.entries() : []) {
      const ref = drawnRef(ctx, part, value);
      if (ref) yield { dict, key, ref, name: `${part}/${key.decodeText()}` };
    }
  }
}

// What a content stream draws with, as "part/name".
const OPERATORS = { Do: 'XObject', gs: 'ExtGState', scn: 'Pattern', SCN: 'Pattern', sc: 'Pattern', SC: 'Pattern' };
function drawnNames(bytes) {
  const names = new Set();
  for (const op of parseContentStream(bytes)) {
    const name = OPERATORS[op.op] && op.args.at(-1);
    if (name instanceof PdfName) names.add(`${OPERATORS[op.op]}/${name.name}`);
  }
  return names;
}

/** The resources a page draws with, its own or those of a node above it. */
export function resourcesOf(ctx, node) {
  const res = resolve(ctx, node.getInheritableAttribute(N('Resources')));
  return res instanceof PDFDict ? res : undefined;
}

// Everything that draws with resources of its own, as { resources, contents() }:
// pages, forms (the appearances of annotations among them), tiling patterns
// and Type 3 fonts.
function drawer(ctx, obj) {
  if (obj instanceof PDFPageLeaf) return { resources: resourcesOf(ctx, obj), contents: () => [pageContentBytes(ctx, obj)] };
  if (obj instanceof PDFStream) return { resources: getDict(ctx, obj.dict, 'Resources'), contents: () => [streamContents(obj)] };
  if (obj instanceof PDFDict && nameOf(resolve(ctx, obj.get(N('Subtype')))) === 'Type3') {
    const procs = getDict(ctx, obj, 'CharProcs');
    const glyphs = () => (procs ? procs.values() : []).map((v) => ctx.lookup(v));
    return { resources: getDict(ctx, obj, 'Resources'), contents: () => glyphs().filter((p) => p instanceof PDFStream).map(streamContents) };
  }
  return null;
}

// Names of what a drawer draws ("part/name"); a form without resources of its
// own draws with those of whoever draws it. null: its content cannot be read.
function namesDrawnBy(ctx, { resources, contents }) {
  const entries = new Map([...drawnEntries(ctx, resources)].map((e) => [e.name, e.ref]));
  const names = new Set();
  const read = (bytes, depth) => {
    for (const name of drawnNames(bytes)) {
      if (names.has(name)) continue;
      names.add(name);
      const form = entries.has(name) && ctx.lookup(entries.get(name));
      if (depth < 12 && form instanceof PDFStream && nameOf(resolve(ctx, form.dict.get(N('Subtype')))) !== 'Image' && !getDict(ctx, form.dict, 'Resources')) read(streamContents(form), depth + 1);
    }
  };
  try {
    for (const bytes of contents()) read(bytes, 0);
    return names;
  } catch {
    return null;
  }
}

/**
 * Lets go of pictures, forms, patterns and masks a page drew before it was edited, or that
 * were on a page that is gone (`refs`), when nothing draws them any more, and
 * removes what is not needed then. The resources of a page, or of all pages
 * together, go on naming them: the whole picture would stay in the file, and
 * with it what was deleted from it or redacted. renewed: tag of a form ->
 * the form that is drawn in its place.
 */
export function dropReplaced(doc, refs, renewed = new Map()) {
  const ctx = doc.context;
  const old = new Set([...refs].map((r) => r.tag));
  if (!old.size) return;
  collectGarbage(doc);
  if (![...refs].some((r) => ctx.lookup(r))) return;
  const drawnBy = new Map();
  const namedIn = [];
  const looked = new Set();
  const collect = (dict) => {
    for (const e of drawnEntries(ctx, dict, looked)) if (old.has(e.ref.tag)) namedIn.push({ dict: e.dict, key: e.key, tag: e.ref.tag });
  };
  const objects = ctx.enumerateIndirectObjects();
  for (const [ref, obj] of objects) {
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (dict instanceof PDFDict) {
      // (a node of the page tree holds resources for the pages below it)
      collect(getDict(ctx, dict, 'Resources'));
      collect(dict);
      // The structure of a tagged document refers to pictures by themselves,
      // and to the form a piece of text is in.
      const kids = resolve(ctx, dict.get(N('K')));
      for (const piece of [dict, ...(kids instanceof PDFArray ? kids.asArray() : [kids])]) {
        const key = piece instanceof PDFDict && { OBJR: N('Obj'), MCR: N('Stm') }[nameOf(piece.get(N('Type')))];
        const target = key && piece.get(key);
        if (target instanceof PDFRef && old.has(target.tag)) namedIn.push({ dict: piece, key, tag: target.tag });
      }
    }
    const d = drawer(ctx, obj);
    const mine = d && d.resources ? [...drawnEntries(ctx, d.resources)].filter((e) => old.has(e.ref.tag)) : [];
    if (!mine.length) continue;
    const names = namesDrawnBy(ctx, d);
    drawnBy.set(ref.tag, mine.filter((e) => !names || names.has(e.name)).map((e) => e.ref.tag));
  }
  // What is drawn by something that is itself drawn, or by none of the old ones.
  const alive = new Set();
  const visit = (tags) => {
    for (const tag of tags || []) {
      if (alive.has(tag)) continue;
      alive.add(tag);
      visit(drawnBy.get(tag));
    }
  };
  for (const [by, tags] of drawnBy) if (!old.has(by)) visit(tags);
  for (const { dict, key, tag } of namedIn) {
    if (alive.has(tag)) continue;
    if (key === N('Stm') && renewed.has(tag)) dict.set(key, renewed.get(tag));
    else dict.delete(key);
  }
}

/** The pictures, forms, patterns and masks the resources of a page name, with those inside them. */
export function xobjectsOf(ctx, resources, out = new Map(), depth = 0) {
  for (const { ref } of drawnEntries(ctx, resources)) {
    if (out.has(ref.tag)) continue;
    out.set(ref.tag, ref);
    const o = ctx.lookup(ref);
    if (o instanceof PDFStream && depth < 12) xobjectsOf(ctx, getDict(ctx, o.dict, 'Resources'), out, depth + 1);
  }
  return out;
}

/**
 * Copies pages of another document. Links between them lead to the copies;
 * what refers to a page that is not copied (a link, a form with fields on
 * several pages) does not bring that page along: `gone` gets the tag of the
 * reference that stands for all of these, see dropPages().
 * Returns { pages, leftovers }: leftovers are the pictures and forms of the
 * other pages that came along with resources all pages have in common.
 */
export async function copyPages(doc, srcDoc, indices, gone) {
  await srcDoc.flush();
  const copier = PDFObjectCopier.for(srcDoc.context, doc.context);
  const known = copier.traversedObjects;
  const srcPages = srcDoc.getPages();
  const nowhere = doc.context.nextRef();
  gone.add(nowhere.tag);
  for (const p of srcPages) known.set(p.ref, nowhere);
  const refs = indices.map(() => doc.context.nextRef());
  indices.forEach((index, i) => {
    if (known.get(srcPages[index].ref) === nowhere) known.set(srcPages[index].ref, refs[i]);
  });
  const pages = indices.map((index, i) => {
    const node = copier.copy(srcPages[index].node);
    // (its part of an article: the list of articles is not copied)
    node.delete(N('B'));
    doc.context.assign(refs[i], node);
    return PDFPage.of(node, refs[i], doc);
  });
  // Numbers of places in the structure of the document they came from.
  for (const made of known.values()) {
    const dict = made instanceof PDFStream ? made.dict : made;
    if (dict instanceof PDFDict) for (const key of ['StructParent', 'StructParents']) dict.delete(N(key));
  }
  const wanted = new Set(indices);
  const others = new Map();
  srcPages.forEach((p, i) => wanted.has(i) || xobjectsOf(srcDoc.context, resourcesOf(srcDoc.context, p.node), others));
  return { pages, leftovers: [...others.values()].map((ref) => known.get(ref)).filter(Boolean) };
}

// Arrays that are lists: what is gone is taken out of them. In others the
// place counts, and an empty one is left there.
const LISTS = new Set(['Annots', 'Kids', 'Fields', 'CO', 'Threads', 'B', 'K', 'Ref'].map(N));
// Where a destination, or an action that goes to one, is written.
const WAYS = new Set(['Dest', 'D', 'A', 'OpenAction', 'Next'].map(N));

// Cuts every reference to objects that are gone, and what led to them: links,
// named places, the action at the opening of the document.
function cutReferences(doc, gone) {
  const ctx = doc.context;
  const isGone = (v) => v instanceof PDFRef && gone.has(v.tag);
  const leadsNowhere = (v) => {
    const o = resolve(ctx, v);
    // [page /Fit ...]
    if (o instanceof PDFArray) return o.size() > 1 && (isGone(o.get(0)) || o.get(0) === PDFNull) && resolve(ctx, o.get(1)) instanceof PDFName;
    if (!(o instanceof PDFDict)) return false;
    // << /S /GoTo /D ... >>, or a named place as << /D [...] >>
    const kind = nameOf(resolve(ctx, o.get(N('S'))));
    if (kind !== undefined && kind !== 'GoTo') return false;
    const to = o.get(N('D'));
    return to ? resolve(ctx, to) instanceof PDFArray && leadsNowhere(to) : kind === 'GoTo';
  };
  const places = getDict(ctx, doc.catalog, 'Dests');
  if (places) for (const [key, v] of places.entries()) if (leadsNowhere(v)) places.delete(key);
  const names = getDict(ctx, doc.catalog, 'Names');
  for (const pairs of treePairs(ctx, getDict(ctx, names, 'Dests'), 'Names')) dropPairs(pairs, leadsNowhere);

  const seen = new Set();
  const inArray = (array, key) => {
    if (seen.has(array)) return;
    seen.add(array);
    for (let i = array.size() - 1; i >= 0; i--) {
      const v = array.get(i);
      if (!isGone(v)) inside(v, key);
      else if (LISTS.has(key)) array.remove(i);
      else array.set(i, PDFNull);
    }
  };
  // What is written within an object; arrays also when they are objects of
  // their own, as only here it is known what they are.
  const inside = (v, key) => {
    const o = v instanceof PDFRef ? ctx.lookup(v) : v;
    if (o instanceof PDFArray) inArray(o, key);
    else if (o instanceof PDFDict && o === v) inDict(o);
  };
  const inDict = (dict) => {
    for (const [key, v] of dict.entries()) {
      if (isGone(v) || (WAYS.has(key) && leadsNowhere(v))) dict.delete(key);
      else inside(v, key);
    }
  };
  for (const [, o] of ctx.enumerateIndirectObjects()) {
    if (o instanceof PDFStream) inDict(o.dict);
    else if (o instanceof PDFDict) inDict(o);
  }
}

// An article (a text that runs over several pages) goes as a whole when one
// of its pages is gone.
function dropArticles(doc, gone) {
  const ctx = doc.context;
  const threads = getArray(ctx, doc.catalog, 'Threads');
  for (const thread of threads ? threads.asArray() : []) {
    const dict = resolve(ctx, thread);
    const beads = new Map();
    let ref = dict instanceof PDFDict ? dict.get(N('F')) : null;
    while (ref instanceof PDFRef && !beads.has(ref.tag)) {
      const bead = ctx.lookup(ref);
      if (!(bead instanceof PDFDict)) break;
      beads.set(ref.tag, bead);
      ref = bead.get(N('N'));
    }
    const lost = [...beads.values()].some((bead) => bead.get(N('P')) instanceof PDFRef && gone.has(bead.get(N('P')).tag));
    if (lost) for (const tag of [thread.tag, ...beads.keys()]) gone.add(tag);
  }
}

/**
 * Lets go of the pages that are not among `pages`, the pages of the document.
 * Links, bookmarks, named places, the structure of a tagged document and the
 * order in which fields are calculated go on referring to them, and with one
 * such reference the whole page stayed in the file. gone: tags of objects
 * that are known to be gone. Returns whether there was anything to let go of.
 */
export function dropPages(doc, pages, gone) {
  const ctx = doc.context;
  const annotations = (node) => (getArray(ctx, node, 'Annots')?.asArray() || []).filter((a) => a instanceof PDFRef).map((a) => a.tag);
  const kept = new Set(pages.map((p) => p.ref.tag));
  const onKept = new Set(pages.flatMap((p) => annotations(p.node)));
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (kept.has(ref.tag) || !(o instanceof PDFPageLeaf || (o instanceof PDFDict && nameOf(o.get(N('Type'))) === 'Page'))) continue;
    gone.add(ref.tag);
    for (const tag of annotations(o)) if (!onKept.has(tag)) gone.add(tag);
  }
  if (!gone.size) return false;
  dropArticles(doc, gone);
  try {
    pruneStructure(doc, gone);
  } catch {
    // (a damaged structure: better none than one that keeps the pages)
    doc.catalog.delete(N('StructTreeRoot'));
    doc.catalog.delete(N('MarkInfo'));
  }
  cutReferences(doc, gone);
  return true;
}
