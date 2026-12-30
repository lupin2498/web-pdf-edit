// What a redaction or a deletion takes off a page has to be gone from the
// file. The page is written anew without it, but the resources of the page
// (or of all pages together) went on naming the picture or the form it was
// drawn from: the whole original stayed in the file, for anyone who looks at
// its objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { buildPdf } from '../../src/core/builder.js';
import { pageContentBytes } from '../../src/core/pdf-objects.js';
import { pdfText, hasPoppler } from './helpers.mjs';
import { leftIn, nodeFontRegistry, assetStore } from './node-env.mjs';

const N = (s) => PDFName.of(s);
let uid = 0;
const entry = (index, extra = {}) => ({ uid: `p${++uid}`, src: { doc: 'a', index }, rotate: 0, objects: [], removals: [], imageEdits: [], annotEdits: {}, ...extra });
const redaction = (region) => ({ id: `r${++uid}`, kind: 'redact', region });

/** A picture of one colour whose data carries a word to look for. */
const picture = (ctx, word) => {
  const data = new Uint8Array(20 * 20);
  data.set(new TextEncoder().encode(word));
  return ctx.register(ctx.stream(data, { Type: 'XObject', Subtype: 'Image', Width: 20, Height: 20, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
};
// Stands for the code that changes pixels in the browser.
const imageReplacer = async (doc) => picture(doc.context, 'BLACKED');

const build = async (doc, pages) =>
  buildPdf({ registry: nodeFontRegistry(), assets: assetStore(), sources: { a: { bytes: await doc.save({ useObjectStreams: false }) } }, baseId: 'a', pages, imageReplacer });

function page(doc, resources, content) {
  const p = doc.addPage([400, 400]);
  p.node.set(N('Resources'), resources);
  p.node.set(N('Contents'), doc.context.register(doc.context.flateStream(content)));
  return p;
}

test('the original of a picture that was redacted in part is not in the file', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  page(doc, ctx.obj({ XObject: { Im0: picture(ctx, 'SECRETSCAN') } }), 'q 400 0 0 400 0 0 cm /Im0 Do Q');
  const { bytes } = await build(doc, [entry(0, { removals: [redaction([50, 50, 200, 100])] })]);
  assert.deepEqual(await leftIn(bytes, ['SECRETSCAN', 'BLACKED']), ['BLACKED']);
});

test('nor is one that was covered whole, deleted or replaced', async () => {
  for (const extra of [{ removals: [redaction([0, 0, 400, 400])] }, { imageEdits: [{ path: [2], action: 'delete' }] }]) {
    const doc = await PDFDocument.create();
    page(doc, doc.context.obj({ XObject: { Im0: picture(doc.context, 'SECRETSCAN') } }), 'q 400 0 0 400 0 0 cm /Im0 Do Q');
    const { bytes } = await build(doc, [entry(0, extra)]);
    assert.deepEqual(await leftIn(bytes, ['SECRETSCAN']), []);
  }
});

test('one list of resources for all pages: the pictures of the other pages stay, the redacted one goes', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const shared = ctx.register(ctx.obj({ XObject: { Im0: picture(ctx, 'SECRETSCAN'), Im1: picture(ctx, 'SECONDPAGE') } }));
  page(doc, shared, 'q 400 0 0 400 0 0 cm /Im0 Do Q');
  page(doc, shared, 'q 400 0 0 400 0 0 cm /Im1 Do Q');
  const { bytes } = await build(doc, [entry(0, { removals: [redaction([50, 50, 200, 100])] }), entry(1)]);
  assert.deepEqual(await leftIn(bytes, ['SECRETSCAN', 'SECONDPAGE', 'BLACKED']), ['BLACKED', 'SECONDPAGE']);
  // The same with the list on the node above the pages.
  const inherited = await PDFDocument.create();
  const res = inherited.context.register(inherited.context.obj({ XObject: { Im0: picture(inherited.context, 'SECRETSCAN'), Im1: picture(inherited.context, 'SECONDPAGE') } }));
  for (const k of [0, 1]) page(inherited, res, `q 400 0 0 400 0 0 cm /Im${k} Do Q`).node.delete(N('Resources'));
  inherited.catalog.Pages().set(N('Resources'), res);
  const again = await build(inherited, [entry(0, { removals: [redaction([50, 50, 200, 100])] }), entry(1)]);
  assert.deepEqual(await leftIn(again.bytes, ['SECRETSCAN', 'SECONDPAGE', 'BLACKED']), ['BLACKED', 'SECONDPAGE']);
});

test('a picture that another page still shows stays there', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const im = picture(ctx, 'LETTERHEAD');
  // On the second page it is drawn by a form inside a form.
  const inner = ctx.register(ctx.flateStream('q 400 0 0 400 0 0 cm /X Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400], Resources: { XObject: { X: im } } }));
  const outer = ctx.register(ctx.flateStream('/Fm Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400], Resources: { XObject: { Fm: inner } } }));
  page(doc, ctx.obj({ XObject: { Im0: im } }), 'q 400 0 0 400 0 0 cm /Im0 Do Q');
  page(doc, ctx.obj({ XObject: { Fm0: outer } }), '/Fm0 Do');
  const { bytes } = await build(doc, [entry(0, { removals: [redaction([0, 0, 100, 100])] }), entry(1)]);
  assert.deepEqual(await leftIn(bytes, ['LETTERHEAD', 'BLACKED']), ['BLACKED', 'LETTERHEAD']);
  // Both pages redacted: gone.
  const both = await build(doc, [entry(0, { removals: [redaction([0, 0, 100, 100])] }), entry(1, { removals: [redaction([0, 0, 100, 100])] })]);
  assert.deepEqual(await leftIn(both.bytes, ['LETTERHEAD', 'BLACKED']), ['BLACKED']);
  // The page that showed it was taken out of the document: gone as well.
  const alone = await build(doc, [entry(0, { removals: [redaction([0, 0, 100, 100])] })]);
  assert.deepEqual(await leftIn(alone.bytes, ['LETTERHEAD', 'BLACKED']), ['BLACKED']);
});

test('text inside a form is gone with the form it was in', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await font.embed();
  const form = ctx.register(
    ctx.flateStream('BT /F 20 Tf 50 300 Td (SECRETNAME) Tj ET BT /F 20 Tf 50 200 Td (PUBLICNAME) Tj ET', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 400, 400],
      Resources: { Font: { F: font.ref } },
    }),
  );
  page(doc, ctx.obj({ XObject: { Fm0: form } }), '/Fm0 Do');
  const { bytes } = await build(doc, [entry(0, { removals: [redaction([40, 290, 390, 330])] })]);
  assert.deepEqual(await leftIn(bytes, ['SECRETNAME', 'PUBLICNAME']), ['PUBLICNAME']);
  if (hasPoppler()) assert.equal(pdfText(bytes).trim(), 'PUBLICNAME');
});

test('the small picture of the page and the private data of other programs go with a redaction', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const p = page(doc, ctx.obj({ XObject: { Im0: picture(ctx, 'SECRETSCAN') } }), 'q 400 0 0 400 0 0 cm /Im0 Do Q');
  p.node.set(N('Thumb'), picture(ctx, 'SMALLPICTURE'));
  p.node.set(N('PieceInfo'), ctx.obj({ Maker: { Private: ctx.register(ctx.flateStream('PRIVATECOPY')) } }));
  const { bytes } = await build(doc, [entry(0, { removals: [redaction([50, 50, 200, 100])] })]);
  assert.deepEqual(await leftIn(bytes, ['SECRETSCAN', 'SMALLPICTURE', 'PRIVATECOPY']), []);
  // Without a redaction they are left alone.
  const plain = await build(doc, [entry(0)]);
  assert.deepEqual(await leftIn(plain.bytes, ['SECRETSCAN', 'SMALLPICTURE', 'PRIVATECOPY']), ['PRIVATECOPY', 'SECRETSCAN', 'SMALLPICTURE']);
});

test('a file is not made when what was redacted is still in it', async () => {
  const make = async () => {
    const doc = await PDFDocument.create();
    page(doc, doc.context.obj({ XObject: { Im0: picture(doc.context, 'SECRETSCAN') } }), 'q 400 0 0 400 0 0 cm /Im0 Do Q');
    return doc.save();
  };
  const options = { registry: nodeFontRegistry(), assets: assetStore(), sources: { a: { bytes: await make() } }, baseId: 'a', pages: [entry(0, { removals: [redaction([50, 50, 200, 100])] })] };
  const refuses = async () => {
    throw new Error('damaged picture');
  };
  await assert.rejects(buildPdf({ ...options, imageReplacer: refuses }), (e) => e.code === 'redactImage' && e.params.page === 1 && /damaged picture/.test(e.message));
  await assert.rejects(buildPdf(options), { code: 'redactImage' });
});

/** A page of a tagged document: content with numbered pieces (MCID) and an element of the structure for each. */
function tagged(doc, resources, content, elements) {
  const ctx = doc.context;
  const p = page(doc, resources, content);
  const root = ctx.nextRef();
  const top = ctx.nextRef();
  const kids = elements.map((e, i) => ctx.register(ctx.obj({ S: 'P', P: top, Pg: p.ref, K: i, ...e })));
  ctx.assign(top, ctx.obj({ S: 'Sect', P: root, K: kids, T: PDFString.of('SECRETTITLE') }));
  ctx.assign(root, ctx.obj({ Type: 'StructTreeRoot', K: top, ParentTree: { Kids: [{ Limits: [0, 1], Nums: [0, kids] }] } }));
  p.node.set(N('StructParents'), ctx.obj(0));
  doc.catalog.set(N('StructTreeRoot'), root);
  return { page: p, kids };
}

test('text that stands for the redacted text goes with it (tagged PDF)', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await font.embed();
  const word = (text, y) => `BT /F 20 Tf 50 ${y} Td (${text}) Tj ET`;
  tagged(
    doc,
    ctx.obj({ Font: { F: font.ref }, Properties: { MC0: ctx.register(ctx.obj({ MCID: 1, ActualText: PDFString.of('SECRETLIST') })), Layer: ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of('LAYERNAME') })) } }),
    [
      `/P <</MCID 0 /Lang (vi) /ActualText (SECRETWHOLE)>> BDC /Span <</ActualText <${Buffer.from('SECRETWORD').toString('hex').toUpperCase()}>>> BDC ${word('SECRETNAME', 300)} EMC EMC`,
      `/OC /Layer BDC /Span /MC0 BDC ${word('SECRETMAIL', 280)} EMC EMC`,
      `/P <</MCID 2 /ActualText (KEPTTEXT)>> BDC ${word('KEPTNAME', 200)} EMC`,
    ].join('\n'),
    [{ ActualText: PDFString.of('SECRETELEMENT') }, { E: PDFString.of('SECRETSHORT'), Alt: PDFString.of('SECRETALT') }, { ActualText: PDFString.of('KEPTELEMENT') }],
  );
  const words = ['SECRETNAME', 'SECRETWHOLE', 'SECRETWORD', 'SECRETLIST', 'SECRETMAIL', 'SECRETELEMENT', 'SECRETSHORT', 'SECRETALT', 'SECRETTITLE', 'LAYERNAME', 'KEPTNAME', 'KEPTTEXT', 'KEPTELEMENT'];
  assert.deepEqual(await leftIn((await build(doc, [entry(0)])).bytes, words), [...words].sort());
  // A redaction, and the same words changed in the text (their letters are taken off the page).
  for (const removal of [redaction([40, 270, 390, 330]), { id: 'e', kind: 'text', region: [40, 270, 390, 330] }]) {
    const { bytes } = await build(doc, [entry(0, { removals: [removal] })]);
    assert.deepEqual(await leftIn(bytes, words), ['KEPTELEMENT', 'KEPTNAME', 'KEPTTEXT', 'LAYERNAME']);
    const out = await PDFDocument.load(bytes);
    const content = Buffer.from(pageContentBytes(out.context, out.getPage(0).node)).toString('latin1');
    // What else is written with the pieces stays.
    assert.match(content, /\/P\s*<<\/MCID 0 \/Lang <7669> >> BDC/);
    assert.match(content, /\/OC\s*\/Layer BDC/);
    if (hasPoppler()) assert.equal(pdfText(bytes).trim(), 'KEPTNAME');
  }
});

test('what a picture is said to show goes when the picture was changed, not when it was moved', async () => {
  const make = async () => {
    const doc = await PDFDocument.create();
    const ctx = doc.context;
    // One picture inside a numbered piece, one that is a piece by itself (OBJR).
    const own = picture(ctx, 'OWNPICTURE');
    ctx.lookup(own).dict.set(N('StructParent'), ctx.obj(1));
    const { kids } = tagged(doc, ctx.obj({ XObject: { Im0: picture(ctx, 'NUMBERED'), Im1: own } }), '/Figure <</MCID 0>> BDC q 100 0 0 100 0 0 cm /Im0 Do Q EMC q 100 0 0 100 200 200 cm /Im1 Do Q', [{ S: 'Figure', Alt: PDFString.of('FIRSTALT') }, { S: 'Figure', Alt: PDFString.of('SECONDALT') }]);
    ctx.lookup(kids[1]).set(N('K'), ctx.obj({ Type: 'OBJR', Obj: own }));
    const nums = doc.catalog.lookup(N('StructTreeRoot')).lookup(N('ParentTree')).lookup(N('Kids')).lookup(0).lookup(N('Nums'));
    nums.push(ctx.obj(1));
    nums.push(kids[1]);
    return doc;
  };
  const alts = async (extra) => leftIn((await build(await make(), [entry(0, extra)])).bytes, ['FIRSTALT', 'SECONDALT']);
  assert.deepEqual(await alts({}), ['FIRSTALT', 'SECONDALT']);
  assert.deepEqual(await alts({ removals: [redaction([10, 10, 50, 50])] }), ['SECONDALT']);
  assert.deepEqual(await alts({ removals: [redaction([190, 190, 310, 310])] }), ['FIRSTALT']);
  assert.deepEqual(await alts({ imageEdits: [{ path: [3], action: 'delete' }] }), ['SECONDALT']);
  assert.deepEqual(await alts({ imageEdits: [{ path: [3], action: 'transform', matrix: [1, 0, 0, 1, 30, 0] }] }), ['FIRSTALT', 'SECONDALT']);
});

test('the structure of the document refers to the form as it is after the redaction', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await font.embed();
  const form = ctx.register(ctx.flateStream('/P <</MCID 0>> BDC BT /F 20 Tf 50 300 Td (SECRETNAME) Tj ET EMC BT /F 20 Tf 50 200 Td (KEPTNAME) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400], StructParents: 0, Resources: { Font: { F: font.ref } } }));
  const { page: p, kids } = tagged(doc, ctx.obj({ XObject: { Fm0: form } }), '/Fm0 Do', [{ ActualText: PDFString.of('SECRETELEMENT') }]);
  p.node.delete(N('StructParents'));
  ctx.lookup(kids[0]).set(N('K'), ctx.obj({ Type: 'MCR', Pg: p.ref, Stm: form, MCID: 0 }));
  const { bytes } = await build(doc, [entry(0, { removals: [redaction([40, 290, 390, 330])] })]);
  assert.deepEqual(await leftIn(bytes, ['SECRETNAME', 'SECRETELEMENT', 'KEPTNAME']), ['KEPTNAME']);
  const out = await PDFDocument.load(bytes);
  const piece = out.catalog.lookup(N('StructTreeRoot')).lookup(N('K')).lookup(N('K')).lookup(0).lookup(N('K'));
  const drawn = out.getPage(0).node.Resources().lookup(N('XObject')).values();
  assert.deepEqual([piece.get(N('Stm'))], drawn);
});
