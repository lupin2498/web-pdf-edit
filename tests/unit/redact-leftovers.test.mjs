// What a redaction or a deletion takes off a page has to be gone from the
// file. The page is written anew without it, but the resources of the page
// (or of all pages together) went on naming the picture or the form it was
// drawn from: the whole original stayed in the file, for anyone who looks at
// its objects.
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib';
import { buildPdf } from '../../src/core/builder.js';
import { annotationsUnder, goesWithRedaction, nameDirectAnnotations } from '../../src/core/annotations.js';
import { pageContentBytes } from '../../src/core/pdf-objects.js';
import { ROOT, pdfText, hasPoppler } from './helpers.mjs';
import { leftIn, nodeFontRegistry, assetStore } from './node-env.mjs';
import { N, build, entry, newId, page, picture, redaction } from './redact-env.mjs';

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

// The black box a redaction leaves (applyRedactions() in doc-view.js).
const blackBox = (rect) => ({ id: newId('o'), type: 'box', rect, fill: [0, 0, 0], redaction: true });
const typed = (text, rect, extra = {}) => ({ id: newId('o'), type: 'text', rect, rot: 0, text, size: 14, font: { family: 'Liberation Serif' }, color: [0, 0, 0], align: 'left', wrap: true, ...extra });

test('letters the user typed are not in the file where a redaction covers them', { skip: !hasPoppler() && 'poppler not installed' }, async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]);
  const { measure } = await nodeFontRegistry().getShaper('Liberation Serif', false, false, '');
  const at = (s) => 50 + measure(s) * 14;
  const line = 'Người nhận: Nguyễn Văn Kín, điện thoại 0912';
  // From the first letter of the name to its last.
  const name = [at('Người nhận: ') - 1, 290, at('Người nhận: Nguyễn Văn Kín') + 1, 325];
  const objects = [typed(line, [50, 300, 390, 320]), blackBox(name), typed('ĐÃ XÓA', name, { color: [1, 1, 1], size: 10 })];
  const lines = async (list) => pdfText((await build(doc, [entry(0, { objects: list })])).bytes).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).sort();
  assert.deepEqual((await lines(objects)).join(' ').split(' ').sort(), 'Người nhận: , điện thoại 0912 ĐÃ XÓA'.split(' ').sort());
  // Turned text, and a box that is just a box.
  const upright = { ...objects[0], rect: [300, 50, 320, 390], rot: 90 };
  assert.deepEqual(await lines([upright, blackBox([290, at('Người nhận: ') - 1, 330, 390])]), ['Người nhận:']);
  assert.deepEqual(await lines([objects[0], { ...objects[1], redaction: undefined }]), [line]);
});

test('nor are the parts of a picture the user put there', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]);
  const image = new Uint8Array(fs.readFileSync(path.join(ROOT, 'tests/fixtures/sample.png')));
  const objects = (rect) => [{ id: 'i', type: 'image', rect: [100, 100, 200, 200], rot: 0, asset: 'pic' }, blackBox(rect)];
  const asked = [];
  const run = (rect, replacer) =>
    doc.save().then((bytes) => buildPdf({ registry: nodeFontRegistry(), assets: assetStore({ pic: { bytes: image, mime: 'image/png' } }), sources: { a: { bytes } }, baseId: 'a', pages: [entry(0, { objects: objects(rect) })], imageReplacer: replacer }));
  const pictures = async ({ bytes }) => {
    const out = await PDFDocument.load(bytes);
    return out.context.enumerateIndirectObjects().filter(([, o]) => o.dict && String(o.dict.get(N('Subtype'))) === '/Image').length;
  };
  const replace = async (d, img, change) => {
    asked.push({ matrix: img.ctm.map((v) => v + 0), ...change });
    return picture(d.context, 'BLACKED');
  };
  const part = await run([150, 150, 250, 250], replace);
  assert.deepEqual(asked, [{ matrix: [100, 0, 0, 100, 100, 100], redact: [[150, 150, 250, 250]], scan: [] }]);
  // The picture as it was is not there, only the one made from it.
  assert.deepEqual([await leftIn(part.bytes, ['BLACKED']), await pictures(part)], [['BLACKED'], 1]);
  assert.equal(await pictures(await run([90, 90, 210, 210], replace)), 0);
  assert.ok((await pictures(await run([210, 90, 230, 210], replace))) >= 1);
  assert.equal(asked.length, 1);
  await assert.rejects(run([150, 150, 250, 250], async () => Promise.reject(new Error('damaged'))), { code: 'redactImage', params: { page: 1 } });
});

test('which annotations go with what is redacted under them', () => {
  const line = [100, 500, 300, 514];
  const goes = (subtype, parts, areas = [line], rotation = 0) => goesWithRedaction(subtype, parts, areas, rotation);
  // A link of which the last letters are covered; those of the lines above and below.
  assert.equal(goes('Link', [[290, 500, 390, 513]]), true);
  assert.equal(goes('Link', [[100, 512, 300, 526]]), false);
  assert.equal(goes('Link', [[100, 488, 300, 502]]), false);
  assert.equal(goes('Link', [[302, 500, 390, 513]]), false);
  // One that runs over two lines, the second of them covered.
  assert.equal(goes('Highlight', [[350, 520, 400, 534], [90, 500, 130, 514]]), true);
  assert.equal(goes('Text', [[200, 495, 218, 513]]), true);
  assert.equal(goes('Widget', [[90, 495, 310, 520]]), true);
  // The frame around a paragraph stays, unless it is covered itself.
  assert.equal(goes('Square', [[50, 400, 350, 600]]), false);
  assert.equal(goes('Square', [[120, 502, 180, 512]]), true);
  // On a page that is shown turned the lines run upwards.
  assert.equal(goes('Link', [[500, 290, 513, 390]], [[500, 100, 514, 300]], 90), true);
  assert.equal(goes('Link', [[512, 100, 526, 300]], [[500, 100, 514, 300]], 90), false);
});

test('a note that is deleted is not in the file, whatever refers to it; nor are the hidden ones and the answers', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const ctx = doc.context;
  const text = (s) => PDFString.of(s);
  const note = (rect, contents, more = {}) => ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: rect, Contents: text(contents), ...more }));
  const secret = note([100, 100, 118, 118], 'SECRETNOTE', { F: 4 });
  const popup = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [300, 300, 390, 390], Parent: secret, Contents: text('SECRETPOPUP') }));
  // Answers are drawn nowhere, and stand anywhere.
  const answer = note([0, 0, 0, 0], 'SECRETANSWER', { IRT: secret, F: 2 });
  const further = note([0, 0, 0, 0], 'SECRETFURTHER', { IRT: answer, F: 2 });
  const hidden = note([102, 102, 116, 116], 'SECRETHIDDEN', { F: 2 });
  const other = note([200, 200, 218, 218], 'KEPTNOTE');
  const field = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: text('name'), V: text('SECRETVALUE'), Rect: [90, 95, 190, 115] }));
  page.node.set(N('Annots'), ctx.obj([secret, popup, answer, further, hidden, other, field]));
  doc.catalog.set(N('AcroForm'), ctx.obj({ Fields: [field], CO: [field] }));
  const element = ctx.register(ctx.obj({ Type: 'StructElem', S: 'Annot', Pg: page.ref, K: { Type: 'OBJR', Obj: secret }, Alt: text('SECRETALT') }));
  doc.catalog.set(N('StructTreeRoot'), ctx.obj({ Type: 'StructTreeRoot', K: [element] }));

  const file = await doc.save();
  const seen = await (await (await pdfjs.getDocument({ data: file.slice(), verbosity: 0 }).promise).getPage(1)).getAnnotations({ intent: 'any' });
  const ids = annotationsUnder(seen, {}, [[95, 95, 125, 125]], 0);
  assert.equal(ids.length, 5);
  const annotEdits = Object.fromEntries(ids.map((id) => [id, { deleted: true }]));
  const { bytes } = await build(doc, [entry(0, { annotEdits })]);
  const words = ['SECRETNOTE', 'SECRETPOPUP', 'SECRETANSWER', 'SECRETFURTHER', 'SECRETHIDDEN', 'SECRETVALUE', 'SECRETALT', 'KEPTNOTE'];
  assert.deepEqual(await leftIn(await doc.save(), words), [...words].sort());
  assert.deepEqual(await leftIn(bytes, words), ['KEPTNOTE']);
  // A note the user moved lies where it was moved to.
  const moved = seen.find((a) => a.contentsObj.str === 'KEPTNOTE').id;
  assert.deepEqual(annotationsUnder(seen, { [moved]: { dx: 0, dy: 100 } }, [[195, 295, 225, 325]], 0), [moved]);
});

test('notes, links and fields written into the list of the page itself (jsPDF writes its links so) are found, taken off, moved and filled in like the others', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const str = (s) => PDFString.of(s);
  const own = (rect, more) => ctx.obj({ Type: 'Annot', Rect: rect, F: 4, ...more });
  const link = (rect, uri) => own(rect, { Subtype: 'Link', Border: [0, 0, 0], A: { S: 'URI', URI: str(uri) } });
  page(doc, ctx.obj({}), '');
  const p = page(doc, ctx.obj({}), '');
  p.node.set(
    N('Annots'),
    ctx.obj([
      link([20, 20, 80, 40], 'https://example.com/KEPTLINK'),
      ctx.register(link([100, 200, 120, 220], 'https://example.com/SECRETOBJECT')),
      // (drawn from its upper right corner to the lower left one)
      link([120, 120, 100, 100], 'https://example.com/SECRETLINK'),
      own([100, 100, 118, 118], { Subtype: 'Text', Contents: str('SECRETNOTE') }),
      own([300, 300, 318, 318], { Subtype: 'Text', Contents: str('MOVEDNOTE') }),
      own([200, 20, 300, 40], { Subtype: 'Widget', FT: 'Tx', T: str('who'), V: str('OLDVALUE'), DA: str('/Helv 9 Tf 0 g') }),
    ]),
  );
  const file = await doc.save();
  const listed = await (await (await pdfjs.getDocument({ data: file.slice(), verbosity: 0 }).promise).getPage(2)).getAnnotations({ intent: 'any' });
  const read = await PDFDocument.load(file);
  const seen = nameDirectAnnotations(listed, read.context, read.getPage(1), 1);
  assert.equal(new Set(seen.map((a) => a.id)).size, 6);
  const ids = annotationsUnder(seen, {}, [[95, 95, 125, 225]], 0);
  assert.equal(ids.length, 3);
  const annotEdits = Object.fromEntries(ids.map((id) => [id, { deleted: true }]));
  annotEdits[seen.find((a) => a.contentsObj?.str === 'MOVEDNOTE').id] = { dx: 10, dy: -20 };
  const field = seen.find((a) => a.fieldName === 'who').id;
  const { bytes } = await buildPdf({ registry: nodeFontRegistry(), assets: assetStore(), sources: { a: { bytes: file } }, baseId: 'a', pages: [entry(0), entry(1, { annotEdits })], formValues: { a: { [field]: { value: 'NEWVALUE' } } } });
  const words = ['SECRETLINK', 'SECRETNOTE', 'SECRETOBJECT', 'OLDVALUE', 'NEWVALUE', 'KEPTLINK', 'MOVEDNOTE'];
  assert.deepEqual(await leftIn(bytes, words), ['KEPTLINK', 'MOVEDNOTE', 'NEWVALUE']);
  const out = await (await (await pdfjs.getDocument({ data: bytes, verbosity: 0 }).promise).getPage(2)).getAnnotations({ intent: 'any' });
  // (pdf.js draws the icon of a note in a size of its own, from the upper left corner)
  const { rect } = out.find((a) => a.contentsObj?.str === 'MOVEDNOTE');
  assert.deepEqual([rect[0], rect[3]], [310, 298]);
});
