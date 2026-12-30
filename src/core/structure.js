// The structure tree of a tagged PDF (Word and LibreOffice write one into
// every file): elements that tell what each piece of the pages is, some of
// them with a text of their own - what a picture shows, how a piece of text
// is to be read. It has to follow what is taken off the pages, or the file
// goes on telling it.
import { PDFArray, PDFDict, PDFNull, PDFNumber, PDFRef } from '@cantoo/pdf-lib';
import { N, getArray, getDict, getNumber, resolve } from './pdf-objects.js';

// Texts that stand for a piece of the page when it is copied, searched or
// read aloud; an element of the structure may have a title besides.
export const STAND_INS = ['ActualText', 'Alt', 'E'].map(N);
const OWN_TEXTS = [...STAND_INS, N('T')];

// The arrays of pairs (key, value) of a number tree or a name tree.
export function treePairs(ctx, node, key, out = [], depth = 0) {
  if (!(node instanceof PDFDict) || depth > 32) return out;
  const pairs = getArray(ctx, node, key);
  if (pairs) out.push(pairs);
  const kids = getArray(ctx, node, 'Kids');
  if (kids) for (const kid of kids.asArray()) treePairs(ctx, resolve(ctx, kid), key, out, depth + 1);
  return out;
}

export function dropPairs(pairs, test) {
  for (let i = pairs.size() - (pairs.size() % 2) - 2; i >= 0; i -= 2) {
    if (!test(pairs.get(i + 1))) continue;
    pairs.remove(i + 1);
    pairs.remove(i);
  }
}

/**
 * Takes the texts of their own off the elements that changed content belongs
 * to, and off those they are in. changed: [{ owner, ids }] - the dictionary
 * of the page or the form the content is drawn in with the numbers (MCID) of
 * its pieces, or without `ids` the picture or form that is a piece by itself.
 */
export function dropStandIns(doc, changed) {
  const ctx = doc.context;
  const root = getDict(ctx, doc.catalog, 'StructTreeRoot');
  if (!root || !changed.length) return;
  const byNumber = new Map();
  for (const pairs of treePairs(ctx, getDict(ctx, root, 'ParentTree'), 'Nums')) {
    for (let i = 0; i + 1 < pairs.size(); i += 2) {
      const key = resolve(ctx, pairs.get(i));
      if (key instanceof PDFNumber) byNumber.set(key.asNumber(), pairs.get(i + 1));
    }
  }
  const clean = (ref) => {
    let element = resolve(ctx, ref);
    for (let up = 0; element instanceof PDFDict && element !== root && up < 100; up++) {
      for (const key of OWN_TEXTS) element.delete(key);
      element = resolve(ctx, element.get(N('P')));
    }
  };
  for (const { owner, ids } of changed) {
    const found = resolve(ctx, byNumber.get(getNumber(ctx, owner, ids ? 'StructParents' : 'StructParent')));
    if (!ids) clean(found);
    else if (found instanceof PDFArray) for (const id of ids) if (id >= 0 && id < found.size()) clean(found.get(id));
  }
}

const KEPT = 1;
const LOST = 2;

/**
 * Takes out of the structure what was on pages that are not in the document
 * any more. gone: the tags of these pages and of what was on them; the
 * elements that go are added.
 */
export function pruneStructure(doc, gone) {
  const ctx = doc.context;
  const root = getDict(ctx, doc.catalog, 'StructTreeRoot');
  if (!root) return;
  const isGone = (v) => v instanceof PDFRef && gone.has(v.tag);
  const kidsOf = (element) => {
    const kids = resolve(ctx, element.get(N('K')));
    return kids instanceof PDFArray ? kids.asArray() : kids ? [element.get(N('K'))] : [];
  };
  const forgotten = new Set();
  const forget = (kid) => {
    const element = resolve(ctx, kid);
    if (!(element instanceof PDFDict) || forgotten.has(element)) return;
    forgotten.add(element);
    if (kid instanceof PDFRef) gone.add(kid.tag);
    kidsOf(element).forEach(forget);
  };
  const seen = new Set();
  // What there is below an element: content that is kept, content that is lost.
  const visit = (element, page) => {
    if (seen.has(element)) return 0;
    seen.add(element);
    const on = element.get(N('Pg')) || page;
    const all = kidsOf(element);
    const kids = [];
    let found = 0;
    for (const kid of all) {
      const o = resolve(ctx, kid);
      let below;
      if (o instanceof PDFNumber) below = isGone(on) ? LOST : KEPT;
      else if (!(o instanceof PDFDict)) continue;
      else if (o.has(N('S'))) below = visit(o, on);
      else below = isGone(o.get(N('Pg')) || on) || isGone(o.get(N('Obj'))) ? LOST : KEPT;
      found |= below;
      // (an element with nothing below it, an empty cell of a table, goes
      // with its page)
      if (below === LOST || (!below && isGone(o.get(N('Pg'))))) forget(kid);
      else kids.push(kid);
    }
    if (kids.length < all.length) element.set(N('K'), ctx.obj(kids));
    if (found === (KEPT | LOST)) for (const key of OWN_TEXTS) element.delete(key);
    return found;
  };
  if (visit(root, null) === LOST) {
    kidsOf(root).forEach(forget);
    doc.catalog.delete(N('StructTreeRoot'));
    doc.catalog.delete(N('MarkInfo'));
    return;
  }
  const nothingLeft = (v) => {
    const list = resolve(ctx, v);
    return isGone(v) || (list instanceof PDFArray && list.size() > 0 && list.asArray().every((x) => x === PDFNull || isGone(x)));
  };
  for (const pairs of treePairs(ctx, getDict(ctx, root, 'ParentTree'), 'Nums')) dropPairs(pairs, nothingLeft);
  for (const pairs of treePairs(ctx, getDict(ctx, root, 'IDTree'), 'Names')) dropPairs(pairs, isGone);
}
