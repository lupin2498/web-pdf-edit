// Pages written operator by operator, for the tests of what leaves the file.
import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import { buildPdf } from '../../src/core/builder.js';
import { nodeFontRegistry, assetStore } from './node-env.mjs';

export const N = (s) => PDFName.of(s);
let uid = 0;
export const newId = (prefix) => `${prefix}${++uid}`;
export const entry = (index, extra = {}) => ({ uid: newId('p'), src: { doc: 'a', index }, rotate: 0, objects: [], removals: [], imageEdits: [], annotEdits: {}, ...extra });
export const redaction = (region) => ({ id: newId('r'), kind: 'redact', region });
/** What editing a line of text leaves behind: the old line is taken off the page. */
export const textEdit = (region) => ({ id: newId('t'), kind: 'text', region });

/** A picture of one colour whose data carries a word to look for. */
export const picture = (ctx, word) => {
  const data = new Uint8Array(20 * 20);
  data.set(new TextEncoder().encode(word));
  return ctx.register(ctx.stream(data, { Type: 'XObject', Subtype: 'Image', Width: 20, Height: 20, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
};
// Stands for the code that changes pixels in the browser.
const imageReplacer = async (doc) => picture(doc.context, 'BLACKED');

export const build = async (doc, pages) =>
  buildPdf({ registry: nodeFontRegistry(), assets: assetStore(), sources: { a: { bytes: await doc.save({ useObjectStreams: false }) } }, baseId: 'a', pages, imageReplacer });

export function page(doc, resources, content) {
  const p = doc.addPage([400, 400]);
  p.node.set(N('Resources'), resources);
  p.node.set(N('Contents'), doc.context.register(doc.context.flateStream(content)));
  return p;
}

/** A new document and the reference of Helvetica in it. */
export async function withFont() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await font.embed();
  return { doc, ctx: doc.context, F: font.ref };
}
