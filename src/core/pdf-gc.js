// Removes objects that are no longer reachable from the trailer (e.g. pages
// that were deleted) so saved files do not keep dead data.
import { PDFRef, PDFDict, PDFArray, PDFStream, PDFPageLeaf } from '@cantoo/pdf-lib';
import { N, getDict, nameOf, pageContentBytes, streamContents, get } from './pdf-objects.js';
import { parseContentStream, PdfName } from './content-stream.js';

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

// Names of the XObjects a content stream draws.
function drawnNames(bytes) {
  const names = new Set();
  for (const op of parseContentStream(bytes)) if (op.op === 'Do' && op.args[0] instanceof PdfName) names.add(op.args[0].name);
  return names;
}

// Everything that draws with resources of its own, as { resources, contents() }:
// pages, forms (the appearances of annotations among them), tiling patterns
// and Type 3 fonts.
function drawer(ctx, obj) {
  if (obj instanceof PDFPageLeaf) return { resources: obj.Resources(), contents: () => [pageContentBytes(ctx, obj)] };
  if (obj instanceof PDFStream) {
    if (nameOf(get(ctx, obj.dict, 'Subtype')) !== 'Form' && !get(ctx, obj.dict, 'PatternType')) return null;
    return { resources: getDict(ctx, obj.dict, 'Resources'), contents: () => [streamContents(obj)] };
  }
  if (obj instanceof PDFDict && nameOf(get(ctx, obj, 'Subtype')) === 'Type3') {
    const procs = getDict(ctx, obj, 'CharProcs');
    const glyphs = () => (procs ? procs.values() : []).map((v) => ctx.lookup(v));
    return { resources: getDict(ctx, obj, 'Resources'), contents: () => glyphs().filter((p) => p instanceof PDFStream).map(streamContents) };
  }
  return null;
}

/**
 * Lets go of pictures and forms a page drew before it was edited (`refs`)
 * when nothing draws them any more, and removes what is not needed then.
 * The resources of a page, or of all pages together, go on naming them:
 * the whole picture would stay in the file, and with it what was deleted
 * from it or redacted.
 */
export function dropReplaced(doc, refs) {
  const ctx = doc.context;
  const old = new Set([...refs].map((r) => r.tag));
  if (!old.size) return;
  collectGarbage(doc);
  const drawnBy = new Map();
  const namedIn = [];
  const xobjects = new Set();
  const collect = (dict) => {
    const xobj = dict && getDict(ctx, dict, 'XObject');
    if (!xobj || xobjects.has(xobj)) return;
    xobjects.add(xobj);
    for (const [key, v] of xobj.entries()) if (v instanceof PDFRef && old.has(v.tag)) namedIn.push({ dict: xobj, key, tag: v.tag });
  };
  const objects = ctx.enumerateIndirectObjects();
  for (const [ref, obj] of objects) {
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (dict instanceof PDFDict) {
      // (a node of the page tree holds resources for the pages below it)
      collect(getDict(ctx, dict, 'Resources'));
      collect(dict);
      // The structure of a tagged document refers to pictures by themselves.
      const target = nameOf(dict.get(N('Type'))) === 'OBJR' ? dict.get(N('Obj')) : null;
      if (target instanceof PDFRef && old.has(target.tag)) namedIn.push({ dict, key: N('Obj'), tag: target.tag });
    }
    const d = drawer(ctx, obj);
    const xobj = d && d.resources ? getDict(ctx, d.resources, 'XObject') : null;
    const mine = [];
    if (xobj) for (const [key, v] of xobj.entries()) if (v instanceof PDFRef && old.has(v.tag)) mine.push([key, v]);
    if (!mine.length) continue;
    const names = d.contents().map(drawnNames);
    drawnBy.set(ref.tag, mine.filter(([key]) => names.some((set) => set.has(key.decodeText()))).map(([, v]) => v.tag));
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
  for (const { dict, key, tag } of namedIn) if (!alive.has(tag)) dict.delete(key);
}
