// Pixels of the pictures inside a PDF: read whatever way they are compressed
// (scanners use CCITT, JBIG2, JPEG 2000, a JPEG inside Flate...), and written
// back in the same kind of image after a part of them was blacked out
// (redaction) or a line of scanned text was changed (src/core/scan-ink.js).
import { PDFDocument, PDFObjectCopier, PDFRawStream, PDFStream, PDFArray, PDFName } from '@cantoo/pdf-lib';
import { N, get, getBool, getNumber, resolve } from '../../../core/pdf-objects.js';
import { filterNames, jpegInside, jpegQuality, isBilevel, twoColors, bitStream, sampleStream, alphaStream } from '../../../core/image-stream.js';
import { invert, applyPoint } from '../../../core/matrix.js';
import { editLineInk } from '../../../core/scan-ink.js';
import { openPdfjs, destroyPdf } from '../pdf/pdfjs.js';
import { drawableCanvas, imageDataToBytes, jpegAsStored } from './image-tools.js';

// Entries of an image dictionary that say how its data is written, and
// those that belong to the old data only.
const DATA_KEYS = ['Length', 'Filter', 'DecodeParms', 'F', 'FFilter', 'FDecodeParms', 'DL', 'Decode', 'ColorSpace', 'BitsPerComponent', 'Width', 'Height', 'SMaskInData', 'Alternates', 'OPI', 'Metadata', 'PieceInfo', 'AF', 'ID'];

// Number of colour channels of a plain colour space, 0 for others (indexed,
// separations... are left to pdf.js).
function plainChannels(ctx, cs) {
  cs = resolve(ctx, cs);
  if (cs instanceof PDFName) return { DeviceRGB: 3, CalRGB: 3, DeviceGray: 1, CalGray: 1 }[cs.decodeText()] || 0;
  if (!(cs instanceof PDFArray)) return 0;
  const kind = resolve(ctx, cs.get(0));
  const name = kind instanceof PDFName ? kind.decodeText() : '';
  if (name === 'CalRGB') return 3;
  if (name === 'CalGray') return 1;
  if (name !== 'ICCBased') return 0;
  const n = getNumber(ctx, resolve(ctx, cs.get(1))?.dict, 'N', 0);
  return n === 1 || n === 3 ? n : 0;
}

// Channels a JPEG has, 0 when it cannot be told.
function jpegChannels(bytes) {
  let i = 2;
  while (i + 9 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return bytes[i + 9];
    if (marker === 0xda) return 0;
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) return 0;
    i += 2 + len;
  }
  return 0;
}

// The picture as the browser reads the JPEG, with the values that are in it:
// PDF viewers ignore a rotation or a colour profile inside the JPEG.
async function jpegPixels(bytes) {
  const bmp = await createImageBitmap(new Blob([jpegAsStored(bytes)], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' });
  try {
    const { canvas, ctx } = drawableCanvas(bmp.width, bmp.height, { read: true });
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    bmp.close && bmp.close();
  }
}

// The picture as pdf.js draws it: alone on a page of its own size, one point
// per pixel, on nothing. Stencil masks come out black where they paint, on white.
async function drawnPixels(ctx, stream, width, height, keyed) {
  const one = await PDFDocument.create({ updateMetadata: false });
  const dict = stream.dict.clone(ctx);
  for (const key of ['SMask', 'OC', 'Metadata', 'Alternates', 'OPI', 'StructParent', 'PieceInfo', ...(keyed ? [] : ['Mask'])]) dict.delete(N(key));
  const contents = stream instanceof PDFRawStream ? stream.contents : stream.getContents();
  const copy = PDFObjectCopier.for(ctx, one.context).copy(PDFRawStream.of(dict, contents));
  const page = one.addPage([width, height]);
  page.node.set(N('Resources'), one.context.obj({ XObject: { Im: one.context.register(copy) } }));
  page.node.set(N('Contents'), one.context.register(one.context.stream(`0 g q ${width} 0 0 ${height} 0 0 cm /Im Do Q`)));
  const pdf = await openPdfjs(await one.save({ useObjectStreams: false, updateFieldAppearances: false }));
  try {
    const p = await pdf.getPage(1);
    const target = drawableCanvas(width, height, { read: true });
    const { canvas, ctx: c } = target;
    // ("print": pdf.js does not wait for the screen between two steps, which
    // never comes in a tab in the background)
    await p.render({ canvasContext: c, canvas, viewport: p.getViewport({ scale: target.scale }), intent: 'print', background: 'rgba(0,0,0,0)' }).promise;
    const image = c.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = image;
    if (getBool(ctx, stream.dict, 'ImageMask')) {
      for (let o = 0; o < data.length; o += 4) {
        data[o] = data[o + 1] = data[o + 2] = 255 - data[o + 3];
        data[o + 3] = 255;
      }
    } else if (!keyed) {
      // A picture pdf.js cannot read is left out of the drawing without a word.
      let o = 3;
      while (o < data.length && !data[o]) o += 4;
      if (o >= data.length) throw new Error('The picture cannot be read');
    }
    return image;
  } finally {
    destroyPdf(pdf);
  }
}

// The last pictures that were read: after every edit of a scanned page its
// picture is written anew from the original.
const KEEP_BYTES = 96 * 1024 * 1024;
const KEEP_MS = 60000;
const kept = new Map();
let forget = null;

function remember(key, value) {
  kept.set(key, value);
  let total = 0;
  for (const [k, v] of [...kept].reverse()) {
    total += v.imageData.data.length;
    if (total > KEEP_BYTES && k !== key) kept.delete(k);
  }
  clearTimeout(forget);
  forget = setTimeout(() => kept.clear(), KEEP_MS);
}

/**
 * Reads an image XObject of any kind. Returns {
 *   imageData   RGBA pixels, one for each of the image (fewer when the
 *               browser has no canvas that big) - not to be written to
 *   jpeg        the JPEG file in it, when the pixels are just what that holds
 *   bits        whether it is black and white (two colours)
 * }
 */
export async function decodeImage(ctx, stream) {
  const known = kept.get(stream.contents);
  if (known) return known;
  const { dict } = stream;
  const width = getNumber(ctx, dict, 'Width', 0);
  const height = getNumber(ctx, dict, 'Height', 0);
  if (!(width > 0 && height > 0)) throw new Error('Invalid image size');
  const jpeg = jpegInside(ctx, stream);
  const keyed = get(ctx, dict, 'Mask') instanceof PDFArray;
  let result = null;
  if (jpeg && !keyed && !dict.has(N('Decode'))) {
    const n = jpegChannels(jpeg);
    if (n && n === plainChannels(ctx, dict.get(N('ColorSpace')))) {
      try {
        result = { imageData: await jpegPixels(jpeg), jpeg, bits: false };
      } catch {
        // (a JPEG the browser does not take: pdf.js has a decoder of its own)
      }
    }
  }
  if (!result) result = { imageData: await drawnPixels(ctx, stream, width, height, keyed), jpeg: null, bits: isBilevel(ctx, stream) };
  if (stream.contents) remember(stream.contents, result);
  return result;
}

// Writes the pixels as the same kind of image `stream` was.
async function encodeImage(ctx, stream, pixels, { jpeg, bits, colors, soft }) {
  const { dict } = stream;
  const { width, height } = pixels;
  const last = filterNames(ctx, dict).pop();
  let made;
  let space;
  if (bits) {
    made = bitStream(ctx, pixels, colors);
  } else if (!soft && (last === 'DCTDecode' || last === 'JPXDecode')) {
    const quality = jpeg ? jpegQuality(jpeg) : null;
    const bytes = await imageDataToBytes(pixels, 'image/jpeg', quality ? Math.max(0.6, Math.min(0.95, quality + 0.03)) : 0.92);
    made = ctx.stream(bytes, { Filter: 'DCTDecode', BitsPerComponent: 8 });
    // The values of a JPEG were kept as they are, and so is what they mean.
    space = jpeg && plainChannels(ctx, dict.get(N('ColorSpace'))) === 3 ? dict.get(N('ColorSpace')) : N('DeviceRGB');
  } else {
    made = sampleStream(ctx, pixels);
  }
  const out = dict.clone(ctx);
  for (const key of DATA_KEYS) out.delete(N(key));
  for (const [key, value] of made.dict.entries()) out.set(key, value);
  if (space) out.set(N('ColorSpace'), space);
  if (getBool(ctx, dict, 'ImageMask')) out.delete(N('ColorSpace'));
  out.set(N('Width'), ctx.obj(width));
  out.set(N('Height'), ctx.obj(height));
  if (get(ctx, dict, 'Mask') instanceof PDFArray) {
    // Transparency by colour does not survive new values: kept as a mask.
    out.delete(N('Mask'));
    const alpha = alphaStream(ctx, pixels);
    if (alpha) out.set(N('SMask'), ctx.register(alpha));
  }
  return PDFRawStream.of(out, made.contents);
}

// Pixels a user-space rectangle covers in an image of w x h pixels.
function pixelBox(inv, r, w, h) {
  const pts = [applyPoint(inv, r[0], r[1]), applyPoint(inv, r[2], r[1]), applyPoint(inv, r[2], r[3]), applyPoint(inv, r[0], r[3])];
  const us = pts.map((p) => p[0]);
  const vs = pts.map((p) => p[1]);
  return [Math.max(0, Math.floor(Math.min(...us) * w)), Math.max(0, Math.floor((1 - Math.max(...vs)) * h)), Math.min(w, Math.ceil(Math.max(...us) * w)), Math.min(h, Math.ceil((1 - Math.min(...vs)) * h))];
}

// Fills a box ([x0, y0, x1, y1], the last ones not included) of a picture with
// a colour, or with the one that is usual around it: the colour of the paper.
function fillBox({ data, width, height }, [x0, y0, x1, y1], color = null) {
  if (x1 <= x0 || y1 <= y0) return;
  if (!color) {
    const ring = [[], [], []];
    const add = (x, y) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      for (let c = 0; c < 3; c++) ring[c].push(data[(y * width + x) * 4 + c]);
    };
    for (let x = x0 - 1; x <= x1; x++) for (const y of [y0 - 1, y1]) add(x, y);
    for (let y = y0; y < y1; y++) for (const x of [x0 - 1, x1]) add(x, y);
    color = ring.map((list) => (list.length ? list.sort((a, b) => a - b)[list.length >> 1] : 255));
  }
  for (let y = y0; y < y1; y++) {
    for (let o = (y * width + x0) * 4, end = (y * width + x1) * 4; o < end; o += 4) {
      data[o] = color[0];
      data[o + 1] = color[1];
      data[o + 2] = color[2];
      data[o + 3] = 255;
    }
  }
}

// One of the pictures an image is made of: its colours, its soft mask or its
// stencil. Returns a changed copy, or null when nothing in it had to change.
async function editLayer(ctx, stream, inv, kind, { redact, scan }) {
  const { imageData, jpeg, bits } = await decodeImage(ctx, stream);
  const { width: w, height: h } = imageData;
  const pixels = new ImageData(new Uint8ClampedArray(imageData.data), w, h);
  const colors = bits ? twoColors(imageData.data) : null;
  // User space -> pixels of this picture (which grow downwards).
  const matrix = [inv[0] * w, -inv[1] * h, inv[2] * w, -inv[3] * h, inv[4] * w, h - inv[5] * h];
  let changed = false;
  // A line that was changed after a redaction: what was redacted is taken off
  // the paper first, so that none of its ink can be moved out from under the
  // black (which is put there at the end).
  const wiped = new Set();
  const wipe = (r) => {
    const key = r.join();
    if (!wiped.has(key)) fillBox(pixels, pixelBox(inv, r, w, h));
    wiped.add(key);
  };
  for (const op of scan) {
    if (op.after) op.after.forEach(wipe);
    if (editLineInk(pixels, matrix, op.line, { erase: op.erase, move: op.move, cut: op.cut, bilevel: bits })) changed = true;
  }
  // What is blacked out is gone in all of them: black in the colours, opaque
  // in the masks. An image that is a stencil itself paints nothing there.
  const stencil = kind === 'image' && getBool(ctx, stream.dict, 'ImageMask');
  const value = kind === 'soft' || stencil ? 255 : 0;
  for (const r of redact) {
    const box = pixelBox(inv, r, w, h);
    fillBox(pixels, box, [value, value, value]);
    if (box[2] > box[0] && box[3] > box[1]) changed = true;
  }
  if (!changed) return null;
  return encodeImage(ctx, stream, pixels, { jpeg, bits, colors: stencil || kind === 'stencil' ? [[0, 0, 0], [255, 255, 255]] : colors, soft: kind === 'soft' });
}

/**
 * Changes pixels of an image on a page and returns the reference of the new
 * image, or null when nothing in it had to change. Throws when the picture
 * cannot be read.
 *   image    { stream, ctm } of the page model
 *   redact   rectangles in user space to black out for good
 *   scan     changed lines of scanned text: [{ line, erase, move, cut, after }], see editLineInk();
 *            after: those of the redactions that were there before the line was changed
 */
export async function editImagePixels(doc, image, { redact = [], scan = [] }) {
  const ctx = doc.context;
  const { stream } = image;
  if (!(stream instanceof PDFStream)) throw new Error('The picture cannot be read');
  const inv = invert(image.ctm);
  if (!inv) return null;
  const edits = { redact, scan };
  const main = await editLayer(ctx, stream, inv, 'image', edits);
  const masks = {};
  for (const [key, kind] of [['SMask', 'soft'], ['Mask', 'stencil']]) {
    const mask = get(ctx, stream.dict, key);
    if (!(mask instanceof PDFStream)) continue;
    const next = await editLayer(ctx, mask, inv, kind, edits);
    if (next) masks[key] = ctx.register(next);
  }
  if (!main && !Object.keys(masks).length) return null;
  const out = main || PDFRawStream.of(stream.dict.clone(ctx), stream.contents);
  for (const [key, ref] of Object.entries(masks)) out.dict.set(N(key), ref);
  return ctx.register(out);
}
