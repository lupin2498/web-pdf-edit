// A PDF whose every string is an attempt to run script in the page that
// shows it: metadata, bookmarks, text, annotations, links, form fields and
// attachments. Each payload sets window.__xss to the name of its place.
import { PDFDocument, StandardFonts, PDFName, PDFString, PDFHexString, PDFNumber } from '@cantoo/pdf-lib';

export const XSS_PLACES = ['title', 'author', 'subject', 'keywords', 'bookmark', 'text', 'note', 'noteAuthor', 'freetext', 'richtext', 'field', 'fieldTip', 'fieldValue', 'option', 'attachment', 'attachmentDesc', 'label'];

/** Markup that runs script when it is put into a page as HTML. */
export const payload = (place) => `"><img src=x onerror="window.__xss='${place}'"><script>window.__xss='${place}'</script><svg onload="window.__xss='${place}'">`;

/** Addresses that must never be followed. */
export const BAD_LINKS = ["javascript:window.__xss='link'", "data:text/html,<script>parent.__xss='data'</script>", "vbscript:msgbox(1)", 'file:///etc/passwd', " javascript:window.__xss='spaced'", "JaVaScRiPt:window.__xss='case'"];
export const GOOD_LINK = 'https://example.org/safe?x=1';

export async function makeHostilePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ctx = doc.context;
  const text = (s) => PDFHexString.fromText(s);

  doc.setTitle(payload('title'));
  doc.setAuthor(payload('author'));
  doc.setSubject(payload('subject'));
  doc.setKeywords([payload('keywords')]);
  doc.setCreator(payload('title'));
  doc.setProducer(payload('title'));

  const pages = [doc.addPage([595, 842]), doc.addPage([595, 842])];
  const page = pages[0];
  page.drawText("<img src=x onerror=window.__xss='text'>", { x: 40, y: 780, size: 12, font });
  page.drawText("<script>window.__xss='text'</script> plain words to search for", { x: 40, y: 760, size: 12, font });
  pages[1].drawText('second page', { x: 40, y: 780, size: 12, font });

  const annots = [];
  // Sticky note and free text with script in every string.
  annots.push(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [40, 700, 60, 720], Contents: text(payload('note')), T: text(payload('noteAuthor')), Subj: text(payload('note')), Name: 'Comment', C: [1, 0.8, 0] })));
  annots.push(
    ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'FreeText',
        Rect: [40, 640, 300, 680],
        Contents: text(payload('freetext')),
        RC: text(`<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml"><p>${payload('richtext')}<a href="javascript:window.__xss='richtext'">x</a></p></body>`),
        DA: PDFString.of('/Helv 10 Tf 0 g'),
        T: text(payload('noteAuthor')),
      }),
    ),
  );
  // Links: script addresses and one honest one.
  const link = (uri, y) => ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, y, 240, y + 16], Border: [0, 0, 1], A: { Type: 'Action', S: 'URI', URI: PDFString.of(uri) } }));
  BAD_LINKS.forEach((uri, i) => annots.push(link(uri, 600 - i * 22)));
  annots.push(link(GOOD_LINK, 600 - BAD_LINKS.length * 22));
  // A link that asks the viewer to run JavaScript, and one that launches a file.
  annots.push(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [300, 600, 500, 616], A: { Type: 'Action', S: 'JavaScript', JS: PDFString.of("app.alert('x'); window.__xss='js-action'") } })));
  annots.push(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [300, 578, 500, 594], A: { Type: 'Action', S: 'Launch', F: PDFString.of('cmd.exe') } })));

  // Form fields: names, tooltips, values and options.
  const form = doc.getForm();
  const field = form.createTextField(payload('field'));
  field.setText(payload('fieldValue'));
  field.addToPage(page, { x: 40, y: 400, width: 300, height: 20 });
  field.acroField.dict.set(PDFName.of('TU'), text(payload('fieldTip')));
  field.acroField.dict.set(PDFName.of('AA'), ctx.obj({ K: { S: 'JavaScript', JS: PDFString.of("window.__xss='field-js'") }, F: { S: 'JavaScript', JS: PDFString.of("window.__xss='field-js'") } }));
  const choice = form.createDropdown('choice');
  choice.addOptions([payload('option'), 'plain']);
  choice.select(payload('option'));
  choice.addToPage(page, { x: 40, y: 360, width: 300, height: 20 });
  const box = form.createCheckBox('box');
  box.addToPage(page, { x: 40, y: 330, width: 14, height: 14 });

  // An attachment whose name and description are markup.
  await doc.attach(new TextEncoder().encode('attached text'), payload('attachment'), { mimeType: 'text/plain', description: payload('attachmentDesc') });

  for (const ref of annots) page.node.addAnnot(ref);

  // Bookmarks.
  const outlines = ctx.nextRef();
  const items = [payload('bookmark'), "javascript:window.__xss='bookmark'"].map(() => ctx.nextRef());
  items.forEach((ref, i) => {
    const dict = ctx.obj({ Title: text(i === 0 ? payload('bookmark') : "javascript:window.__xss='bookmark'"), Parent: outlines, Dest: [pages[i].ref, 'Fit'] });
    if (i > 0) dict.set(PDFName.of('Prev'), items[i - 1]);
    if (i < items.length - 1) dict.set(PDFName.of('Next'), items[i + 1]);
    ctx.assign(ref, dict);
  });
  ctx.assign(outlines, ctx.obj({ Type: 'Outlines', First: items[0], Last: items[items.length - 1], Count: PDFNumber.of(items.length) }));
  doc.catalog.set(PDFName.of('Outlines'), outlines);
  // Page labels and a script to run when the document opens.
  doc.catalog.set(PDFName.of('PageLabels'), ctx.obj({ Nums: [0, { P: text(payload('label')) }] }));
  doc.catalog.set(PDFName.of('OpenAction'), ctx.obj({ Type: 'Action', S: 'JavaScript', JS: PDFString.of("window.__xss='open-action'") }));
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  return doc.save({ useObjectStreams: false });
}
