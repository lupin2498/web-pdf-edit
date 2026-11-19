// Image helpers: decoding PDF image XObjects, preparing image files for
// insertion, pixel-level redaction and export.
import { PDFName, PDFArray, PDFNumber, PDFDict, PDFRawStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import { invert, applyPoint } from '../../../core/matrix.js';

const N = (s) => PDFName.of(s);

function lookup(ctx, v) {
  return v && v.objectNumber !== undefined ? ctx.lookup(v) : v;
}

function filterNames(ctx, dict) {
  const f = lookup(ctx, dict.get(N('Filter')));
  if (!f) return [];
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) {
    const out = [];
    for (let i = 0; i < f.size(); i++) {
      const v = lookup(ctx, f.get(i));
      if (v instanceof PDFName) out.push(v.decodeText());
    }
    return out;
  }
  return [];
}

function colorSpaceInfo(ctx, cs) {
  cs = lookup(ctx, cs);
  if (cs instanceof PDFName) {
    const n = cs.decodeText();
    if (n === 'DeviceRGB' || n === 'CalRGB') return { kind: 'rgb', n: 3 };
    if (n === 'DeviceGray' || n === 'CalGray') return { kind: 'gray', n: 1 };
    if (n === 'DeviceCMYK') return { kind: 'cmyk', n: 4 };
    return null;
  }
  if (cs instanceof PDFArray) {
    const kind = lookup(ctx, cs.get(0));
    const name = kind instanceof PDFName ? kind.decodeText() : '';
    if (name === 'ICCBased') {
      const s = lookup(ctx, cs.get(1));
      const n = s && s.dict ? lookup(ctx, s.dict.get(N('N'))) : null;
      const comps = n instanceof PDFNumber ? n.asNumber() : 3;
      return { kind: comps === 1 ? 'gray' : comps === 4 ? 'cmyk' : 'rgb', n: comps };
    }
    if (name === 'CalRGB') return { kind: 'rgb', n: 3 };
    if (name === 'CalGray') return { kind: 'gray', n: 1 };
    if (name === 'Indexed') {
      const base = colorSpaceInfo(ctx, cs.get(1));
      const hival = lookup(ctx, cs.get(2));
      let table = lookup(ctx, cs.get(3));
      let bytes = null;
      if (table && table.asBytes) bytes = table.asBytes();
      else if (table && table.dict) bytes = table instanceof PDFRawStream ? decodePDFRawStream(table).decode() : table.getContents();
      if (!base || !bytes) return null;
      return { kind: 'indexed', n: 1, base, hival: hival instanceof PDFNumber ? hival.asNumber() : 255, table: bytes };
    }
  }
  return null;
}

/**
 * A 2D drawing surface outside the page: an OffscreenCanvas, or a detached
 * <canvas> where OffscreenCanvas is missing (Safari before 16.4, Firefox
 * before 105). Both work with drawImage, pdf.js and canvasToBytes().
 */
export function createCanvas(width, height) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** An ImageBitmap of what was drawn on a canvas from createCanvas(). */
export function canvasBitmap(canvas) {
  return canvas.transferToImageBitmap ? Promise.resolve(canvas.transferToImageBitmap()) : createImageBitmap(canvas);
}

/**
 * Size of the largest canvas, in pixels, that iOS Safari draws on. Above it
 * the canvas is still made but everything drawn on it is silently dropped
 * (desktop browsers allow far bigger ones).
 */
export const MAX_CANVAS_PIXELS = 4096 * 4096;

/** Whether what is drawn on the canvas really lands there (a probe pixel in the far corner). */
function drawingWorks(canvas, ctx) {
  if (!ctx) return false;
  const x = canvas.width - 1;
  const y = canvas.height - 1;
  try {
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, 1, 1);
    const ok = ctx.getImageData(x, y, 1, 1).data[3] === 255;
    ctx.clearRect(x, y, 1, 1);
    return ok;
  } catch {
    return false;
  }
}

/**
 * A canvas from createCanvas() for width x height pixels, with a 2D context
 * that drawing really reaches. When the browser cannot draw on one that big
 * (iOS Safari above MAX_CANVAS_PIXELS, any browser short of memory) a
 * smaller one with the same proportions is made: `scale` says how much
 * smaller (1 = full size).
 */
export function drawableCanvas(width, height) {
  const fit = Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
  let scale = 1;
  for (let attempt = 0; attempt < 5; attempt++) {
    // Rounded down: rounding up could pass the limit by a few pixels.
    const canvas = createCanvas(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)));
    const ctx = canvas.getContext('2d');
    if (drawingWorks(canvas, ctx)) return { canvas, ctx, scale };
    scale = scale > fit ? fit : scale / 2;
  }
  const err = new Error(`The browser cannot draw a picture of ${width} x ${height} pixels`);
  err.code = 'canvasTooLarge';
  throw err;
}

/**
 * A smaller copy of RGBA pixels: each new pixel is the average of the
 * pixels it covers. Returns an ImageData (a plain object outside browsers).
 */
export function shrinkImageData(src, width, height) {
  const { width: sw, height: sh, data: s } = src;
  const d = new Uint8ClampedArray(width * height * 4);
  const xs = new Int32Array(width + 1);
  for (let x = 0; x <= width; x++) xs[x] = Math.min(sw, Math.round((x * sw) / width));
  for (let y = 0; y < height; y++) {
    const y0 = Math.min(sh - 1, Math.round((y * sh) / height));
    const y1 = Math.max(y0 + 1, Math.min(sh, Math.round(((y + 1) * sh) / height)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.min(sw - 1, xs[x]);
      const x1 = Math.max(x0 + 1, xs[x + 1]);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let o = (yy * sw + x0) * 4, end = (yy * sw + x1) * 4; o < end; o += 4) {
          r += s[o];
          g += s[o + 1];
          b += s[o + 2];
          a += s[o + 3];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const q = (y * width + x) * 4;
      d[q] = r / n;
      d[q + 1] = g / n;
      d[q + 2] = b / n;
      d[q + 3] = a / n;
    }
  }
  return typeof ImageData === 'function' ? new ImageData(d, width, height) : { width, height, data: d };
}

/** Puts RGBA pixels on a canvas made with drawableCanvas() (smaller when it is). */
function putPixels(target, imageData) {
  const { canvas, ctx } = target;
  ctx.putImageData(canvas.width === imageData.width && canvas.height === imageData.height ? imageData : shrinkImageData(imageData, canvas.width, canvas.height), 0, 0);
}

// The pixels of an image file, at most as many as a canvas can hold.
async function blobToImageData(bytes, mime) {
  const bmp = await createImageBitmap(new Blob([mime === 'image/jpeg' ? jpegAsStored(bytes) : bytes], { type: mime }));
  try {
    const { canvas, ctx } = drawableCanvas(bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    bmp.close && bmp.close();
  }
}

/**
 * Decodes an image XObject into RGBA ImageData. Supports DCT (JPEG) and
 * Flate/uncompressed images in Gray/RGB/CMYK/Indexed with 1/8 bits.
 */
export async function decodeImageXObject(ctx, stream) {
  const dict = stream.dict;
  const filters = filterNames(ctx, dict);
  const width = lookup(ctx, dict.get(N('Width')))?.asNumber?.() || 0;
  const height = lookup(ctx, dict.get(N('Height')))?.asNumber?.() || 0;
  if (!width || !height) throw new Error('Invalid image size');
  if (filters.length === 1 && filters[0] === 'DCTDecode') {
    return { imageData: await blobToImageData(stream.contents, 'image/jpeg'), jpeg: true };
  }
  if (filters.some((f) => !['FlateDecode', 'LZWDecode', 'ASCII85Decode', 'ASCIIHexDecode', 'RunLengthDecode'].includes(f))) {
    throw new Error(`Unsupported image filter ${filters.join(',')}`);
  }
  const parms = lookup(ctx, dict.get(N('DecodeParms')));
  const pdict = parms instanceof PDFArray ? lookup(ctx, parms.get(0)) : parms;
  if (pdict instanceof PDFDict) {
    const pred = lookup(ctx, pdict.get(N('Predictor')));
    if (pred instanceof PDFNumber && pred.asNumber() > 1) throw new Error('Predictors not supported');
  }
  const isMask = lookup(ctx, dict.get(N('ImageMask')))?.asBoolean?.() || false;
  const bpc = isMask ? 1 : lookup(ctx, dict.get(N('BitsPerComponent')))?.asNumber?.() || 8;
  const cs = isMask ? { kind: 'gray', n: 1 } : colorSpaceInfo(ctx, dict.get(N('ColorSpace')));
  if (!cs) throw new Error('Unsupported color space');
  if (bpc !== 8 && bpc !== 1) throw new Error('Unsupported bits per component');
  const raw = stream instanceof PDFRawStream ? (filters.length ? decodePDFRawStream(stream).decode() : stream.contents) : stream.getContents();
  const out = new ImageData(width, height);
  const px = out.data;
  const rowBytes = Math.ceil((width * cs.n * bpc) / 8);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let comps;
      if (bpc === 8) {
        const o = y * rowBytes + x * cs.n;
        comps = [];
        for (let k = 0; k < cs.n; k++) comps.push(raw[o + k] ?? 0);
      } else {
        const bit = x;
        const byte = raw[y * rowBytes + (bit >> 3)] ?? 0;
        const v = (byte >> (7 - (bit & 7))) & 1;
        comps = [isMask ? (v ? 255 : 0) : v * 255];
      }
      let r;
      let g;
      let b;
      if (cs.kind === 'indexed') {
        const i = Math.min(comps[0], cs.hival) * cs.base.n;
        const t = cs.table;
        if (cs.base.kind === 'rgb') [r, g, b] = [t[i], t[i + 1], t[i + 2]];
        else if (cs.base.kind === 'gray') r = g = b = t[i];
        else {
          const k = t[i + 3] / 255;
          r = 255 * (1 - t[i] / 255) * (1 - k);
          g = 255 * (1 - t[i + 1] / 255) * (1 - k);
          b = 255 * (1 - t[i + 2] / 255) * (1 - k);
        }
      } else if (cs.kind === 'rgb') [r, g, b] = comps;
      else if (cs.kind === 'gray') r = g = b = comps[0];
      else {
        const k = comps[3] / 255;
        r = 255 * (1 - comps[0] / 255) * (1 - k);
        g = 255 * (1 - comps[1] / 255) * (1 - k);
        b = 255 * (1 - comps[2] / 255) * (1 - k);
      }
      const o = (y * width + x) * 4;
      px[o] = r;
      px[o + 1] = g;
      px[o + 2] = b;
      px[o + 3] = 255;
    }
  }
  return { imageData: out, jpeg: false };
}

export async function imageDataToBytes(imageData, type = 'image/png', quality = 0.9) {
  const target = drawableCanvas(imageData.width, imageData.height);
  putPixels(target, imageData);
  return canvasToBytes(target.canvas, type, quality);
}

/**
 * Paints redaction regions (user space) black inside an image and returns a
 * new embedded image ref, used by the builder for partially covered images.
 */
export async function redactImageRegions(doc, image, regions) {
  if (!image.stream) return null;
  const ctx = doc.context;
  const { imageData, jpeg } = await decodeImageXObject(ctx, image.stream);
  const inv = invert(image.ctm);
  if (!inv) return null;
  const w = imageData.width;
  const hgt = imageData.height;
  const px = imageData.data;
  for (const r of regions) {
    // Map region corners to image unit space, then to pixels.
    const pts = [applyPoint(inv, r[0], r[1]), applyPoint(inv, r[2], r[1]), applyPoint(inv, r[2], r[3]), applyPoint(inv, r[0], r[3])];
    const us = pts.map((p) => p[0]);
    const vs = pts.map((p) => p[1]);
    const x0 = Math.max(0, Math.floor(Math.min(...us) * w));
    const x1 = Math.min(w, Math.ceil(Math.max(...us) * w));
    const y0 = Math.max(0, Math.floor((1 - Math.max(...vs)) * hgt));
    const y1 = Math.min(hgt, Math.ceil((1 - Math.min(...vs)) * hgt));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const o = (y * w + x) * 4;
        px[o] = 0;
        px[o + 1] = 0;
        px[o + 2] = 0;
        px[o + 3] = 255;
      }
    }
  }
  const bytes = await imageDataToBytes(imageData, jpeg ? 'image/jpeg' : 'image/png', 0.92);
  const embedded = jpeg ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
  return embedded.ref;
}

// Reads an image file for insertion; returns { bytes, mime, width, height }.
export async function prepareImageFile(bytes, fileName = '') {
  const lower = fileName.toLowerCase();
  let mime = 'image/png';
  if (/\.jpe?g$/.test(lower) || (bytes[0] === 0xff && bytes[1] === 0xd8)) mime = 'image/jpeg';
  else if (/\.gif$/.test(lower)) mime = 'image/gif';
  else if (/\.webp$/.test(lower)) mime = 'image/webp';
  else if (/\.bmp$/.test(lower)) mime = 'image/bmp';
  else if (/\.tiff?$/.test(lower)) mime = 'image/tiff';
  const blob = new Blob([bytes], { type: mime });
  // Browsers decode with the EXIF orientation applied (as they show it), so
  // width/height are those of the upright picture.
  let bmp;
  try {
    bmp = await createImageBitmap(blob);
  } catch {
    // A damaged file, or a format this browser cannot read (TIFF outside Safari).
    const err = new Error(`Cannot read the image ${fileName}`);
    err.code = 'imageUnsupported';
    throw err;
  }
  const width = bmp.width;
  const height = bmp.height;
  let outBytes = bytes;
  let outMime = mime;
  const isProgressiveOrCmyk = mime === 'image/jpeg' && !isSimpleJpeg(bytes);
  // Phone photos store their rotation in EXIF, which PDF viewers ignore: such
  // a JPEG is redrawn upright instead of being embedded as it is.
  const rotated = mime === 'image/jpeg' && jpegOrientation(bytes) !== 1;
  try {
    if ((mime !== 'image/png' && mime !== 'image/jpeg') || isProgressiveOrCmyk || rotated) {
      // A big photo (24 MP and more) gets fewer pixels where the browser
      // cannot draw it whole; width and height stay those of the photo.
      const { canvas, ctx } = drawableCanvas(width, height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      outMime = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      outBytes = await canvasToBytes(canvas, outMime, 0.92);
    }
  } finally {
    bmp.close && bmp.close();
  }
  return { bytes: outBytes, mime: outMime, width, height };
}

/**
 * EXIF orientation of a JPEG: 1 when the pixels are stored upright (or there
 * is no EXIF), 2-8 when viewers must mirror and/or rotate them.
 */
export function jpegOrientation(bytes) {
  const tag = orientationTag(bytes);
  return tag && tag.value >= 1 && tag.value <= 8 ? tag.value : 1;
}

/**
 * The JPEG with its EXIF orientation set to 1 ("as stored"). Browsers turn a
 * picture by that tag when they decode or show it, PDF viewers never do: a
 * JPEG taken out of a PDF must be decoded and shown as the PDF shows it.
 */
export function jpegAsStored(bytes) {
  const tag = orientationTag(bytes);
  if (!tag || tag.value === 1) return bytes;
  const out = bytes.slice();
  out[tag.offset] = tag.le ? 1 : 0;
  out[tag.offset + 1] = tag.le ? 0 : 1;
  return out;
}

/** The orientation entry of a JPEG's EXIF block: { value, offset of the value, le }, or null. */
function orientationTag(bytes) {
  if (!bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    // Image data starts: no EXIF segment came before it.
    if (marker === 0xda || marker === 0xd9) return null;
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) return null;
    const end = Math.min(bytes.length, i + 2 + len);
    // APP1 "Exif\0\0" followed by a TIFF header (II = little endian, MM = big endian).
    if (marker === 0xe1 && len >= 16 && String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]) === 'Exif' && bytes[i + 8] === 0 && bytes[i + 9] === 0) {
      const t = i + 10;
      const le = bytes[t] === 0x49 && bytes[t + 1] === 0x49;
      if (!le && !(bytes[t] === 0x4d && bytes[t + 1] === 0x4d)) return null;
      const u16 = (o) => (le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]);
      const u32 = (o) => (le ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0 : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0);
      const ifd = t + u32(t + 4);
      if (ifd + 2 > end) return null;
      const count = u16(ifd);
      for (let k = 0; k < count; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 12 > end) break;
        if (u16(e) === 0x0112) return { value: u16(e + 8), offset: e + 8, le };
      }
      return null;
    }
    i += 2 + len;
  }
  return null;
}

// JPEGs that pdf-lib embeds directly (baseline/progressive with 1 or 3 components).
function isSimpleJpeg(bytes) {
  let i = 2;
  while (i < bytes.length - 9) {
    if (bytes[i] !== 0xff) return false;
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const comps = bytes[i + 9];
      return comps === 1 || comps === 3;
    }
    i += 2 + len;
  }
  return false;
}

export async function canvasToBytes(canvas, type = 'image/png', quality = 0.92) {
  const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type, quality }) : await new Promise((r) => canvas.toBlob(r, type, quality));
  return new Uint8Array(await blob.arrayBuffer());
}
