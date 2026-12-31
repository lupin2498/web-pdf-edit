// A form with every kind of field, drawn here (nothing of a real document):
// drop-downs and lists whose options have a value of their own next to the
// text that is shown, long text, combs, fields without a font, two widgets of
// one field, radio buttons and check boxes of one name.
import { PDFDocument, PDFName, PDFString, PDFHexString, StandardFonts } from '@cantoo/pdf-lib';

export async function formFieldsPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 720]);
  const c = doc.context;
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const N = PDFName.of;
  const T = (s) => PDFHexString.fromText(s);
  page.drawText('Form of choices', { x: 20, y: 695, size: 12, font: helv });
  const fields = [];
  const annots = [];
  let y = 670;
  const put = (name, d, { h = 20, w = 180, top = true } = {}) => {
    page.drawText(name, { x: 20, y: y + 4, size: 9, font: helv });
    const o = c.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [150, y, 150 + w, y + h], F: 4, P: page.ref, MK: { BC: [0.4] }, ...d });
    if (top) o.set(N('T'), T(name));
    const r = c.register(o);
    annots.push(r);
    if (top) fields.push(r);
    y -= h + 10;
    return r;
  };
  const DA = PDFString.of('/Helv 11 Tf 0 g');
  const pairs = c.obj([[T('HN'), T('Hà Nội')], [T('DN'), T('Đà Nẵng')], [T('SG'), T('Sài Gòn')]]);
  put('combo', { FT: 'Ch', Ff: 1 << 17, Opt: pairs, V: T('HN'), DA });
  put('comboedit', { FT: 'Ch', Ff: (1 << 17) | (1 << 18), Opt: [T('a'), T('b')], DA });
  put('comboother', { FT: 'Ch', Ff: (1 << 17) | (1 << 18), Opt: [T('a'), T('b')], V: T('khac'), DA });
  put('list', { FT: 'Ch', Opt: pairs, V: T('DN'), DA }, { h: 45 });
  put('multi', { FT: 'Ch', Ff: 1 << 21, Opt: pairs, DA }, { h: 45 });
  put('rich', { FT: 'Tx', Ff: 1 << 25, V: T('Old rich'), RV: T('<body><p>Old rich</p></body>'), DA });
  put('comb', { FT: 'Tx', Ff: 1 << 24, MaxLen: 10, DA });
  put('noda', { FT: 'Tx' });
  put('multiline', { FT: 'Tx', Ff: 1 << 12, DA: PDFString.of('/Helv 0 Tf 0 g') }, { h: 50 });
  // (kind and flags may be written on the field above the one with the widget)
  const above = c.register(c.obj({ FT: 'Ch', Ff: 1 << 21, T: T('group') }));
  const below = put('group.many', { Parent: above, T: T('many'), Opt: pairs, DA }, { h: 45, top: false });
  c.lookup(above).set(N('Kids'), c.obj([below]));
  fields.push(above);
  // two widgets of one field
  const parent = c.register(c.obj({ FT: 'Tx', T: T('twice'), DA }));
  const k1 = put('twice1', { Parent: parent, DA }, { top: false });
  const k2 = put('twice2', { Parent: parent, DA }, { top: false });
  c.lookup(parent).set(N('Kids'), c.obj([k1, k2]));
  fields.push(parent);
  // radio
  const drawn = (ops) => c.register(c.stream(ops, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 14, 14] }));
  const on = (n) => ({ N: { [n]: drawn('0 g 3 3 8 8 re f'), Off: drawn('0 G 1 1 12 12 re S') } });
  const radio = c.register(c.obj({ FT: 'Btn', Ff: (1 << 15) | (1 << 14), T: T('radio'), V: N('r1') }));
  const rk = ['r1', 'r2', 'r3'].map((n) => put('radio ' + n, { Parent: radio, AS: n === 'r1' ? 'r1' : 'Off', AP: on(n) }, { top: false, w: 14, h: 14 }));
  c.lookup(radio).set(N('Kids'), c.obj(rk));
  fields.push(radio);
  // checkboxes of one name
  const cb = c.register(c.obj({ FT: 'Btn', T: T('checks') }));
  const ck = ['one', 'two'].map((n) => put('check ' + n, { Parent: cb, AS: 'Off', AP: on(n) }, { top: false, w: 14, h: 14 }));
  c.lookup(cb).set(N('Kids'), c.obj(ck));
  fields.push(cb);
  page.node.set(N('Annots'), c.obj(annots));
  doc.catalog.set(N('AcroForm'), c.obj({ Fields: fields, DA, DR: { Font: { Helv: helv.ref } } }));
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}
