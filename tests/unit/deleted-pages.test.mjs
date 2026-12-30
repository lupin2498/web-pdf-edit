// A page that was deleted, or left behind when others were taken out of a
// document, has to be gone from the file. Links, bookmarks, the structure
// Word writes into every PDF... refer to pages, and one such reference kept
// the whole page there: its text, its pictures, the values of its fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFString, PDFRawStream, PDFRef, PDFDict, StandardFonts } from '@cantoo/pdf-lib';
import { buildPdf } from '../../src/core/builder.js';
import { leftIn, nodeFontRegistry, assetStore } from './node-env.mjs';

const N = (s) => PDFName.of(s);
let uid = 0;
const entry = (index, extra = {}) => ({ uid: `p${++uid}`, src: { doc: 'a', index }, rotate: 0, objects: [], removals: [], imageEdits: [], annotEdits: {}, ...extra });

/** A document with one word on each page. */
async function make(words) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await font.embed();
  const pages = words.map((word) => {
    const page = doc.addPage([400, 400]);
    page.node.set(N('Resources'), ctx.obj({ Font: { F: font.ref } }));
    page.node.set(N('Contents'), ctx.register(ctx.flateStream(`BT /F 20 Tf 50 300 Td (${word}) Tj ET`)));
    return page;
  });
  const link = (from, entries) => {
    const ref = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [10, 10, 50, 50], ...entries }));
    from.node.addAnnot(ref);
    return ref;
  };
  return { doc, ctx, pages, link };
}

const build = async (doc, entries, { extract = false, ...more } = {}) =>
  buildPdf({ registry: nodeFontRegistry(), assets: assetStore(), sources: { a: { bytes: await doc.save({ useObjectStreams: false }) } }, baseId: extract ? null : 'a', pages: entries, ...more });

/** Every reference in the file leads to an object of it; returns the document. */
async function sound(bytes) {
  const doc = await PDFDocument.load(bytes);
  const look = (o) => {
    if (o instanceof PDFRef) assert.ok(doc.context.lookup(o), `${o.tag} is missing`);
    else if (o instanceof PDFRawStream) look(o.dict);
    else if (o instanceof PDFDict) o.values().forEach(look);
    else if (o && typeof o.asArray === 'function') o.asArray().forEach(look);
  };
  for (const [, o] of doc.context.enumerateIndirectObjects()) look(o);
  return doc;
}

// Whatever may refer to a page.
const WAYS = {
  'a link': ({ pages, link }) => link(pages[0], { Dest: [pages[1].ref, 'Fit'] }),
  'a link with an action': ({ pages, link }) => link(pages[0], { A: { S: 'GoTo', D: [pages[1].ref, 'XYZ', 0, 0, 0] } }),
  'two links with one place': ({ ctx, pages, link }) => {
    const place = ctx.register(ctx.obj([pages[1].ref, 'Fit']));
    link(pages[0], { Dest: place });
    link(pages[0], { A: ctx.register(ctx.obj({ S: 'GoTo', D: place })) });
  },
  'a named place': ({ doc, ctx, pages }) => doc.catalog.set(N('Names'), ctx.obj({ Dests: { Kids: [ctx.register(ctx.obj({ Limits: [PDFString.of('x'), PDFString.of('x')], Names: [PDFString.of('x'), { D: [pages[1].ref, 'Fit'] }] }))] } })),
  'a named place of old': ({ doc, ctx, pages }) => doc.catalog.set(N('Dests'), ctx.obj({ x: [pages[1].ref, 'Fit'] })),
  'the page to open at': ({ doc, ctx, pages }) => doc.catalog.set(N('OpenAction'), ctx.obj([pages[1].ref, 'Fit'])),
  'an article': ({ doc, ctx, pages }) => {
    const beads = [ctx.nextRef(), ctx.nextRef()];
    const thread = ctx.register(ctx.obj({ F: beads[0], I: { Title: PDFString.of('SECRETPAGE') } }));
    beads.forEach((ref, i) => {
      ctx.assign(ref, ctx.obj({ T: thread, N: beads[1 - i], V: beads[1 - i], P: pages[i].ref, R: [0, 0, 9, 9] }));
      pages[i].node.set(N('B'), ctx.obj([ref]));
    });
    doc.catalog.set(N('Threads'), ctx.obj([thread]));
  },
  'a field that is calculated': ({ doc, ctx, pages }) => {
    const field = ctx.nextRef();
    const widget = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Parent: field, Rect: [10, 10, 90, 30], P: pages[1].ref }));
    ctx.assign(field, ctx.obj({ FT: 'Tx', T: PDFString.of('luong'), V: PDFString.of('SECRETPAGE'), Kids: [widget] }));
    pages[1].node.addAnnot(widget);
    doc.catalog.set(N('AcroForm'), ctx.obj({ Fields: [field], CO: [field] }));
  },
  'a field on both pages': ({ doc, ctx, pages }) => {
    const form = ctx.nextRef();
    const fields = pages.map((page, i) => {
      const ref = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', Parent: form, T: PDFString.of(`f${i}`), V: PDFString.of(i ? 'SECRETPAGE' : 'KEPTVALUE'), Rect: [10, 10, 90, 30], P: page.ref }));
      page.node.addAnnot(ref);
      return ref;
    });
    ctx.assign(form, ctx.obj({ T: PDFString.of('form'), Kids: fields }));
    doc.catalog.set(N('AcroForm'), ctx.obj({ Fields: [form] }));
  },
  'the structure of the document': (made) => structure(made, ['KEPTTEXT', 'SECRETPAGE']),
};

/** One paragraph for every page, whose element says the same text once more. */
function structure({ doc, ctx, pages }, texts, { whole = null } = {}) {
  const root = ctx.nextRef();
  const top = ctx.nextRef();
  const elements = pages.map((page, i) => {
    page.node.set(N('StructParents'), ctx.obj(i));
    page.node.set(N('Contents'), ctx.register(ctx.flateStream(`/P <</MCID 0>> BDC BT /F 20 Tf 50 300 Td (${texts[i]}) Tj ET EMC`)));
    return ctx.register(ctx.obj({ Type: 'StructElem', S: 'P', P: top, Pg: page.ref, K: 0, ID: PDFString.of(`e${i}`), ActualText: PDFString.of(texts[i]) }));
  });
  ctx.assign(top, ctx.obj({ Type: 'StructElem', S: 'Sect', P: root, K: elements, ...(whole ? { ActualText: PDFString.of(whole) } : {}) }));
  ctx.assign(root, ctx.obj({ Type: 'StructTreeRoot', K: top, ParentTree: { Nums: elements.flatMap((e, i) => [i, [e]]) }, IDTree: { Names: elements.flatMap((e, i) => [PDFString.of(`e${i}`), e]) } }));
  doc.catalog.set(N('StructTreeRoot'), root);
  doc.catalog.set(N('MarkInfo'), ctx.obj({ Marked: true }));
}

for (const [what, refer] of Object.entries(WAYS)) {
  test(`a deleted page is gone although ${what} refers to it`, async () => {
    for (const extract of [false, true]) {
      const made = await make(['KEPTPAGE', 'SECRETPAGE']);
      refer(made);
      const { bytes, warnings } = await build(made.doc, [entry(0)], { extract });
      assert.deepEqual(await leftIn(bytes, ['SECRETPAGE']), [], extract ? 'taken out alone' : 'deleted');
      assert.deepEqual(warnings, []);
      const doc = await sound(bytes);
      const pages = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && String(o.get(N('Type'))) === '/Page');
      assert.equal(pages.length, 1);
      // With both pages in the document nothing is taken from it.
      const both = await build(made.doc, [entry(0), entry(1)], { extract });
      assert.deepEqual(await leftIn(both.bytes, ['SECRETPAGE']), ['SECRETPAGE']);
    }
  });
}

test('links between the pages that stay lead to them', async () => {
  for (const extract of [false, true]) {
    const { doc, ctx, pages, link } = await make(['ONE', 'TWO', 'THREE']);
    link(pages[0], { Dest: [pages[2].ref, 'Fit'] });
    link(pages[0], { A: { S: 'GoTo', D: [pages[1].ref, 'Fit'] } });
    link(pages[0], { A: { S: 'URI', URI: PDFString.of('https://example.com/') } });
    doc.catalog.set(N('Names'), ctx.obj({ Dests: { Names: [PDFString.of('a'), [pages[1].ref, 'Fit'], PDFString.of('b'), [pages[2].ref, 'Fit']] } }));
    const { bytes } = await build(doc, [entry(2), entry(0)], { extract });
    const out = await sound(bytes);
    const [third, first] = out.getPages();
    const links = first.node.Annots().asArray().map((ref) => out.context.lookup(ref));
    assert.equal(links.length, 3);
    assert.equal(links[0].lookup(N('Dest')).get(0), third.ref);
    assert.ok(!links[1].has(N('A')) && !links[1].has(N('Dest')));
    assert.match(String(links[2].lookup(N('A'))), /example\.com/);
    if (!extract) assert.equal(String(out.catalog.lookup(N('Names')).lookup(N('Dests')).lookup(N('Names'))), `[ (b) [ ${third.ref} /Fit ] ]`);
  }
});

test('the structure of the pages that stay stays, with what it says of them', async () => {
  const made = await make(['A', 'B', 'C']);
  structure(made, ['FIRSTTEXT', 'SECRETTEXT', 'THIRDTEXT'], { whole: 'FIRSTTEXT SECRETTEXT THIRDTEXT' });
  const { bytes } = await build(made.doc, [entry(0), entry(2)]);
  assert.deepEqual(await leftIn(bytes, ['FIRSTTEXT', 'SECRETTEXT', 'THIRDTEXT']), ['FIRSTTEXT', 'THIRDTEXT']);
  const doc = await sound(bytes);
  const root = doc.catalog.lookup(N('StructTreeRoot'));
  const top = root.lookup(N('K'));
  const kids = top.lookup(N('K')).asArray();
  assert.deepEqual(kids.map((k) => doc.context.lookup(k).get(N('Pg'))), doc.getPages().map((p) => p.ref));
  // (numbers of the pages in the structure are those they had)
  assert.equal(String(root.lookup(N('ParentTree')).lookup(N('Nums'))), `[ 0 [ ${kids[0]} ] 2 [ ${kids[1]} ] ]`);
  assert.equal(root.lookup(N('IDTree')).lookup(N('Names')).size(), 4);
  // Nothing was deleted: it is as it was.
  const same = await build(made.doc, [entry(0), entry(1), entry(2)]);
  assert.match(String((await PDFDocument.load(same.bytes)).catalog.lookup(N('StructTreeRoot')).lookup(N('K'))), /FIRSTTEXT SECRETTEXT THIRDTEXT/);
});

test('a page of another document does not take a place in the structure of this one', async () => {
  const made = await make(['A', 'B']);
  structure(made, ['X', 'Y']);
  const other = await make(['C']);
  structure(other, ['Z']);
  const { bytes } = await buildPdf({
    registry: nodeFontRegistry(),
    assets: assetStore(),
    sources: { a: { bytes: await made.doc.save() }, b: { bytes: await other.doc.save() } },
    baseId: 'a',
    pages: [entry(0), entry(1), { ...entry(0), src: { doc: 'b', index: 0 } }],
  });
  const doc = await sound(bytes);
  assert.deepEqual(doc.getPages().map((p) => String(p.node.get(N('StructParents')))), ['0', '1', 'undefined']);
});

test('pictures of a deleted page go although all pages share one list of them', async () => {
  for (const extract of [false, true]) {
    const { doc, ctx, pages } = await make(['A', 'B', 'C']);
    const picture = (word) => {
      const data = new Uint8Array(400);
      data.set(new TextEncoder().encode(word));
      return ctx.register(ctx.stream(data, { Type: 'XObject', Subtype: 'Image', Width: 20, Height: 20, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    };
    // (the stamp is drawn by a form that has no resources of its own)
    const form = ctx.register(ctx.flateStream('q 9 0 0 9 0 0 cm /Stamp Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400] }));
    const shared = ctx.register(ctx.obj({ XObject: { Scan0: picture('SCANONE'), Scan1: picture('SECRETSCAN'), Logo: picture('LETTERHEAD'), Stamp: picture('STAMPINK'), Fm: form } }));
    pages.forEach((page, i) => {
      page.node.set(N('Resources'), shared);
      page.node.set(N('Contents'), ctx.register(ctx.flateStream(`/Logo Do /Fm Do ${i < 2 ? `/Scan${i} Do` : ''}`)));
    });
    const { bytes } = await build(doc, [entry(0), entry(2)], { extract });
    assert.deepEqual(await leftIn(bytes, ['SCANONE', 'SECRETSCAN', 'LETTERHEAD', 'STAMPINK']), ['LETTERHEAD', 'SCANONE', 'STAMPINK']);
    const all = await build(doc, [entry(0), entry(1), entry(2)], { extract });
    assert.deepEqual(await leftIn(all.bytes, ['SCANONE', 'SECRETSCAN', 'LETTERHEAD', 'STAMPINK']), ['LETTERHEAD', 'SCANONE', 'SECRETSCAN', 'STAMPINK']);
  }
});

test('the second copy of a form (XFA) does not outlive a change', async () => {
  const { doc, ctx, pages } = await make(['A', 'B']);
  const widget = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('ten'), Rect: [10, 10, 90, 30] }));
  pages[0].node.addAnnot(widget);
  doc.catalog.set(N('AcroForm'), ctx.obj({ Fields: [widget], XFA: ctx.register(ctx.flateStream('<xfa>SECRETVALUE</xfa>')) }));
  const left = async (entries) => leftIn((await build(doc, entries)).bytes, ['SECRETVALUE']);
  assert.deepEqual(await left([entry(0)]), []);
  assert.deepEqual(await left([entry(0, { removals: [{ id: 'r', kind: 'redact', region: [0, 0, 5, 5] }] }), entry(1)]), []);
  assert.deepEqual(await left([entry(0), entry(1)]), ['SECRETVALUE']);
});
