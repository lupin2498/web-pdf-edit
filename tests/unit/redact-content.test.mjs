// What a redaction finds on a page, however the page draws it: text that was
// edited before, patterns, masks, letters drawn as shapes. Each file is built
// the way the editor builds it and searched whole afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pdfText, hasPoppler } from './helpers.mjs';
import { leftIn } from './node-env.mjs';
import { N, build, entry, page, picture, redaction, textEdit, withFont } from './redact-env.mjs';

test('a redaction on a line that was edited before does not bring the old line back', async () => {
  const { doc, ctx, F } = await withFont();
  // Editing a line takes the whole line off the page and writes it anew.
  page(doc, ctx.obj({ Font: { F } }), 'BT /F 20 Tf 1 0 0 1 50 300 Tm (OLDPHONE) Tj ( ) Tj (OLDNAME AND MORE) Tj ET');
  const line = [45, 290, 390, 325];
  const word = [50, 290, 100, 325];
  for (const removals of [[textEdit(line), redaction(word)], [redaction(word), textEdit(line)]]) {
    const { bytes } = await build(doc, [entry(0, { removals })]);
    assert.deepEqual(await leftIn(bytes, ['PHONE', 'OLDNAME', 'NAME', 'MORE']), []);
    if (hasPoppler()) assert.equal(pdfText(bytes).trim(), '');
  }
});

test('a watermark that was removed stays away when something in it is redacted', async () => {
  const { doc, ctx, F } = await withFont();
  const own = ctx.register(ctx.flateStream('BT /F 20 Tf 50 100 Td (FORMMARK) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400], Resources: { Font: { F } } }));
  const resources = (XObject = {}) => ctx.obj({ Font: { F }, XObject });
  const artifact = (inside) => `/Artifact <</Subtype /Watermark /Type /Pagination>> BDC ${inside} EMC BT /F 20 Tf 50 350 Td (PUBLICTEXT) Tj ET`;
  page(doc, resources(), artifact('BT /F 20 Tf 50 100 Td (TEXTMARK) Tj ET'));
  page(doc, resources({ Fm0: own }), artifact('/Fm0 Do'));
  page(doc, resources({ Im0: picture(ctx, 'PICTUREMARK') }), artifact('q 200 0 0 200 50 50 cm /Im0 Do Q'));
  const removals = () => [{ id: 'w', kind: 'artifact', subtypes: ['Watermark'] }, redaction([45, 90, 80, 130])];
  const { bytes } = await build(doc, [0, 1, 2].map((k) => entry(k, { removals: removals() })));
  assert.deepEqual(await leftIn(bytes, ['MARK', 'BLACKED', 'PUBLICTEXT']), ['PUBLICTEXT']);
});

// A tiling pattern that draws `content`, with resources `res`.
const tiling = (ctx, content, res, more = {}) =>
  ctx.register(ctx.flateStream(content, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 400, 400], XStep: 400, YStep: 400, Resources: res, ...more }));

test('what a pattern draws is redacted as well', async () => {
  // Browsers and Cairo print a picture or a drawing as the pattern of a shape.
  const { doc, ctx, F } = await withFont();
  const words = 'BT /F 20 Tf 50 100 Td (OLDPATTERN) Tj 0 200 Td (PUBLICTEXT) Tj ET';
  const P = tiling(ctx, words, { Font: { F } });
  page(doc, ctx.obj({ Pattern: { P } }), '/Pattern cs /P scn 0 0 400 400 re f');
  // Moved by the matrix of the pattern, and drawn inside a form that is moved.
  const moved = tiling(ctx, 'BT /F 20 Tf 0 0 Td (OLDPATTERN) Tj 0 200 Td (PUBLICTEXT) Tj ET', { Font: { F } }, { BBox: [-10, -10, 390, 390], Matrix: [1, 0, 0, 1, 20, 40] });
  const form = ctx.register(ctx.flateStream('/Pattern cs /P scn 0 0 380 340 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400], Matrix: [1, 0, 0, 1, 30, 60], Resources: { Pattern: { P: moved } } }));
  page(doc, ctx.obj({ XObject: { Fm: form } }), '/Fm Do');
  // A picture in the cell.
  const pictured = tiling(ctx, 'q 100 0 0 100 40 80 cm /Im0 Do Q', { XObject: { Im0: picture(ctx, 'OLDPICTURE') } });
  page(doc, ctx.obj({ Pattern: { P: pictured } }), '/Pattern cs /P scn 30 70 200 200 re f');
  for (const [index, left] of [[0, ['PUBLICTEXT']], [1, ['PUBLICTEXT']], [2, ['BLACKED']]]) {
    const { bytes } = await build(doc, [entry(index, { removals: [redaction([45, 90, 200, 130])] })]);
    assert.deepEqual(await leftIn(bytes, ['OLDPATTERN', 'OLDPICTURE', 'PUBLICTEXT', 'BLACKED']), left, `page ${index + 1}`);
  }
});

test('a pattern that shows beside the redacted area as well is kept as it is', async () => {
  const { doc, ctx, F } = await withFont();
  const logo = tiling(ctx, 'BT /F 10 Tf 5 5 Td (LOGO) Tj ET', { Font: { F } }, { BBox: [0, 0, 50, 50], XStep: 50, YStep: 50 });
  page(doc, ctx.obj({ Pattern: { P: logo } }), '/Pattern cs /P scn 0 0 400 400 re f');
  // ... and one tile under the box, the others not drawn: no other place shows it.
  page(doc, ctx.obj({ Pattern: { P: logo } }), '/Pattern cs /P scn 50 50 50 50 re f');
  const removals = () => [redaction([40, 40, 110, 110])];
  assert.deepEqual(await leftIn((await build(doc, [entry(0, { removals: removals() })])).bytes, ['LOGO']), ['LOGO']);
  assert.deepEqual(await leftIn((await build(doc, [entry(1, { removals: removals() })])).bytes, ['LOGO']), []);
  // Another page may still draw it.
  assert.deepEqual(await leftIn((await build(doc, [entry(0), entry(1, { removals: removals() })])).bytes, ['LOGO']), ['LOGO']);
});

test('a soft mask does not keep the text that was redacted', async () => {
  const { doc, ctx, F } = await withFont();
  const G = ctx.register(ctx.flateStream('1 g BT /F 20 Tf 50 100 Td (OLDMASK) Tj 0 200 Td (PUBLICTEXT) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400], Group: { S: 'Transparency', CS: 'DeviceGray' }, Resources: { Font: { F } } }));
  page(doc, ctx.obj({ ExtGState: { M: { SMask: { S: 'Luminosity', G } } } }), 'q /M gs 1 0 0 rg 0 0 400 400 re f Q');
  const { bytes } = await build(doc, [entry(0, { removals: [redaction([45, 90, 200, 130])] })]);
  assert.deepEqual(await leftIn(bytes, ['OLDMASK', 'PUBLICTEXT']), ['PUBLICTEXT']);
});

// Two "words" as programs write them that turn text into outlines: one path
// with a closed piece for every letter. The letters of a word start at x + 0.25.
const letters = (x, y) => [0, 1, 2].map((k) => `${x + k * 12}.25 ${y} m ${x + k * 12 + 8} ${y} l ${x + k * 12 + 8} ${y + 14} l h`).join('\n');

test('letters drawn as shapes go one by one', async () => {
  const { doc, ctx } = await withFont();
  const word = [[letters(60, 100), 'f'], [letters(60, 100), 'f*'], [letters(60, 100), 'W n 0 0 400 400 re f'], [letters(60, 100), 'W* f']];
  for (const [secret, paint] of word) {
    page(doc, ctx.obj({}), `q ${secret}\n${letters(260, 100)}\n${paint} Q`);
    page(doc, ctx.obj({}), `q ${secret}\n${paint} Q 0 0 1 rg 10 10 20 20 re f`);
  }
  const removals = () => [redaction([50, 95, 110, 120])];
  for (let k = 0; k < word.length * 2; k++) {
    const { bytes } = await build(doc, [entry(k, { removals: removals() })]);
    assert.deepEqual(await leftIn(bytes, [' 60.25', '\n84.25', '\n260.25', '\n284.25', '10 10 20 20 re']), k % 2 ? ['10 10 20 20 re'] : ['\n260.25', '\n284.25'], `page ${k + 1}`);
  }
});

test('text of no width and text without a font do not stay behind', async () => {
  const { doc, ctx, F } = await withFont();
  page(doc, ctx.obj({ Font: { F } }), 'BT /F 20 Tf 0 Tz 50 100 Td (OLDFLAT) Tj ET');
  page(doc, ctx.obj({ Font: { F } }), 'BT /F 0 Tf 50 100 Td (OLDFLAT) Tj ET');
  page(doc, ctx.obj({ Font: { F } }), 'BT 50 100 Td (OLDFLAT) Tj ET');
  for (let k = 0; k < 3; k++) {
    const { bytes } = await build(doc, [entry(k, { removals: [redaction([45, 90, 200, 130])] })]);
    assert.deepEqual(await leftIn(bytes, ['OLDFLAT']), [], `page ${k + 1}`);
  }
});

test('what other programs keep about a form goes with what was redacted in it', async () => {
  const { doc, ctx, F } = await withFont();
  const own = () => ctx.register(ctx.flateStream('OLDPRIVATE', {}));
  const Fm = ctx.register(ctx.flateStream('BT /F 20 Tf 50 100 Td (OLDTEXT) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 400], Resources: { Font: { F } }, PieceInfo: { Illustrator: { Private: own() } }, Metadata: own(), AF: [own()] }));
  const p = page(doc, ctx.obj({ XObject: { Fm } }), '/Fm Do');
  p.node.set(N('AF'), ctx.obj([own()]));
  doc.catalog.set(N('PieceInfo'), ctx.obj({ Other: { Private: own() } }));
  const { bytes } = await build(doc, [entry(0, { removals: [redaction([45, 90, 200, 130])] })]);
  assert.deepEqual(await leftIn(bytes, ['OLDTEXT', 'OLDPRIVATE']), []);
});

test('a file is not handed out when something under the redaction cannot be read', async () => {
  const { doc, ctx, F } = await withFont();
  // More forms inside each other than the editor follows.
  let form = ctx.register(ctx.flateStream('BT /F 20 Tf 50 100 Td (OLDTEXT) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 200], Resources: { Font: { F } } }));
  for (let k = 0; k < 14; k++) form = ctx.register(ctx.flateStream('/Fm Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 200], Resources: { XObject: { Fm: form } } }));
  page(doc, ctx.obj({ XObject: { Fm: form } }), '/Fm Do');
  await assert.rejects(build(doc, [entry(0, { removals: [redaction([45, 90, 200, 130])] })]), { code: 'redactPage', params: { page: 1 } });
  await build(doc, [entry(0, { removals: [redaction([45, 290, 200, 330])] })]);
});
