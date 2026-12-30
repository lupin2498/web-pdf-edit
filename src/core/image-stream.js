// Pictures inside a PDF as streams: taking a JPEG out of its wrapping,
// turning an inline image into an object of its own, and writing changed
// pixels back in the same kind of image. Works without a browser.
import { PDFName, PDFArray, PDFDict, PDFNumber, PDFRawStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import { N, get, getDict, getBool, resolve } from './pdf-objects.js';
import { PdfName, PdfString } from './content-stream.js';

/** Names of the filters of a stream, in the order they are undone. */
export function filterNames(ctx, dict) {
  const f = get(ctx, dict, 'Filter');
  if (f instanceof PDFName) return [f.decodeText()];
  if (!(f instanceof PDFArray)) return [];
  const out = [];
  for (let i = 0; i < f.size(); i++) {
    const v = resolve(ctx, f.get(i));
    if (v instanceof PDFName) out.push(v.decodeText());
  }
  return out;
}

/**
 * The JPEG file inside an image stream, or null when it holds something
 * else. Some scanners wrap the JPEG in another filter (/Filter
 * [/FlateDecode /DCTDecode]), which is undone here.
 */
export function jpegInside(ctx, stream) {
  const filters = filterNames(ctx, stream.dict);
  if (!filters.length || filters[filters.length - 1] !== 'DCTDecode') return null;
  if (filters.length === 1) return stream.contents;
  const parms = get(ctx, stream.dict, 'DecodeParms');
  const dict = ctx.obj({ Filter: filters.slice(0, -1) });
  if (parms instanceof PDFArray) {
    const outer = PDFArray.withContext(ctx);
    for (let i = 0; i < Math.min(parms.size(), filters.length - 1); i++) outer.push(parms.get(i));
    dict.set(N('DecodeParms'), outer);
  }
  try {
    const bytes = decodePDFRawStream(PDFRawStream.of(dict, stream.contents)).decode();
    return bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes : null;
  } catch {
    return null;
  }
}

/** Whether every pixel of the image is one of two values (scans in black and white, stencil masks). */
export function isBilevel(ctx, stream) {
  const { dict } = stream;
  if (getBool(ctx, dict, 'ImageMask')) return true;
  const last = filterNames(ctx, dict).pop();
  if (last === 'CCITTFaxDecode' || last === 'JBIG2Decode') return true;
  const bpc = get(ctx, dict, 'BitsPerComponent');
  if (!(bpc instanceof PDFNumber) || bpc.asNumber() !== 1 || last === 'DCTDecode' || last === 'JPXDecode') return false;
  // (one bit for each of three colours makes eight of them)
  const cs = get(ctx, dict, 'ColorSpace');
  const name = cs instanceof PDFName ? cs.decodeText() : cs instanceof PDFArray ? resolve(ctx, cs.get(0))?.decodeText?.() : '';
  if (name === 'ICCBased') {
    const n = get(ctx, resolve(ctx, cs.get(1))?.dict, 'N');
    return n instanceof PDFNumber && n.asNumber() === 1;
  }
  return ['DeviceGray', 'CalGray', 'Indexed', 'Separation'].includes(name);
}

const INLINE_KEYS = { BPC: 'BitsPerComponent', CS: 'ColorSpace', D: 'Decode', DP: 'DecodeParms', F: 'Filter', H: 'Height', IM: 'ImageMask', I: 'Interpolate', W: 'Width' };
const INLINE_FILTERS = { AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', Fl: 'FlateDecode', RL: 'RunLengthDecode', CCF: 'CCITTFaxDecode', DCT: 'DCTDecode' };
const INLINE_SPACES = { G: 'DeviceGray', RGB: 'DeviceRGB', CMYK: 'DeviceCMYK', I: 'Indexed' };

/**
 * An image written inside the content stream (BI ... ID ... EI) as a stream
 * object, or null when it cannot be read. op: { args: [dict, data] } as
 * parseContentStream() returns it.
 */
export function inlineImageStream(ctx, op, resources) {
  const [map, data] = op.args || [];
  if (!(map instanceof Map) || !data) return null;
  const spaces = resources ? getDict(ctx, resources, 'ColorSpace') : null;
  const convert = (v, key) => {
    if (v instanceof PdfName) {
      if (key === 'Filter') return N(INLINE_FILTERS[v.name] || v.name);
      if (key === 'ColorSpace') return N(INLINE_SPACES[v.name] || v.name);
      return N(v.name);
    }
    if (v instanceof PdfString) return ctx.obj(new Uint8Array(v.bytes));
    if (Array.isArray(v)) {
      const arr = PDFArray.withContext(ctx);
      for (const x of v) arr.push(convert(x, key));
      return arr;
    }
    if (v instanceof Map) {
      const dict = PDFDict.withContext(ctx);
      for (const [k, x] of v) dict.set(N(k), convert(x, k));
      return dict;
    }
    return ctx.obj(v === undefined ? null : v);
  };
  const dict = ctx.obj({ Type: 'XObject', Subtype: 'Image' });
  try {
    for (const [k, v] of map) {
      const key = INLINE_KEYS[k] || k;
      // A colour space may be one the page names in its resources.
      const named = key === 'ColorSpace' && v instanceof PdfName && !INLINE_SPACES[v.name] && spaces ? spaces.get(N(v.name)) : null;
      dict.set(N(key), named || convert(v, key));
    }
  } catch {
    return null;
  }
  dict.delete(N('Length'));
  return PDFRawStream.of(dict, data);
}

/**
 * Quality (as browsers count it, 0..1) a JPEG was saved with, estimated from
 * its table of the brightness, so that a changed copy looks the same and is
 * about as big. null when it cannot be told.
 */
export function jpegQuality(bytes) {
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xda || len < 2) return null;
    if (marker === 0xdb) {
      const wide = bytes[i + 4] >> 4;
      if ((bytes[i + 4] & 15) === 0) {
        // Sum of the table against the one of the standard (quality 50).
        let sum = 0;
        for (let k = 0; k < 64; k++) sum += wide ? (bytes[i + 5 + k * 2] << 8) | bytes[i + 6 + k * 2] : bytes[i + 5 + k];
        const scale = (sum * 100) / 3688;
        const q = scale <= 100 ? (200 - scale) / 200 : 50 / scale;
        return Math.max(0.05, Math.min(1, q));
      }
    }
    i += 2 + len;
  }
  return null;
}

/** The two colours of a black-and-white image, dark one first ([r, g, b] in 0..255). */
export function twoColors(data) {
  let dark = null;
  let light = null;
  let lo = Infinity;
  let hi = -Infinity;
  for (let o = 0; o < data.length; o += 4) {
    const v = data[o] * 77 + data[o + 1] * 151 + data[o + 2] * 28;
    if (v < lo) {
      lo = v;
      dark = [data[o], data[o + 1], data[o + 2]];
    }
    if (v > hi) {
      hi = v;
      light = [data[o], data[o + 1], data[o + 2]];
    }
  }
  return [dark || [0, 0, 0], light || [255, 255, 255]];
}

/** One bit per pixel, rows padded to whole bytes: 0 = the darker of two colours. */
export function packBits({ width, height, data }, [dark, light]) {
  const row = (width + 7) >> 3;
  const out = new Uint8Array(row * height);
  const mid = ((dark[0] + light[0]) * 77 + (dark[1] + light[1]) * 151 + (dark[2] + light[2]) * 28) / 2;
  let o = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++, o += 4) {
      if (data[o] * 77 + data[o + 1] * 151 + data[o + 2] * 28 > mid) out[y * row + (x >> 3)] |= 128 >> (x & 7);
    }
  }
  return out;
}

// Rows of samples as differences to the row above or the pixel before,
// whichever is smaller (the filters of PNG): scans shrink to about half.
function predicted(samples, rowBytes, step) {
  const rows = samples.length / rowBytes;
  const out = new Uint8Array(samples.length + rows);
  for (let y = 0; y < rows; y++) {
    const at = y * rowBytes;
    let up = 0;
    let left = 0;
    for (let x = 0; x < rowBytes; x += 3) {
      const v = samples[at + x];
      up += Math.abs(v - (y ? samples[at + x - rowBytes] : 0));
      left += Math.abs(v - (x >= step ? samples[at + x - step] : 0));
    }
    const useUp = up < left;
    const to = at + y;
    out[to] = useUp ? 2 : 1;
    for (let x = 0; x < rowBytes; x++) out[to + 1 + x] = samples[at + x] - (useUp ? (y ? samples[at + x - rowBytes] : 0) : x >= step ? samples[at + x - step] : 0);
  }
  return out;
}

/** 8-bit samples without loss: one channel when every pixel is grey, otherwise three. */
export function sampleStream(ctx, { width, height, data }) {
  let grey = true;
  for (let o = 0; o < data.length && grey; o += 4) grey = data[o] === data[o + 1] && data[o] === data[o + 2];
  const n = grey ? 1 : 3;
  const samples = new Uint8Array(width * height * n);
  if (grey) for (let k = 0, o = 0; k < samples.length; k++, o += 4) samples[k] = data[o];
  else {
    for (let k = 0, o = 0; o < data.length; o += 4) {
      samples[k++] = data[o];
      samples[k++] = data[o + 1];
      samples[k++] = data[o + 2];
    }
  }
  return ctx.flateStream(predicted(samples, width * n, n), {
    ColorSpace: grey ? 'DeviceGray' : 'DeviceRGB',
    BitsPerComponent: 8,
    DecodeParms: { Predictor: 15, Colors: n, BitsPerComponent: 8, Columns: width },
  });
}

/** One bit per pixel, without loss. */
export function bitStream(ctx, pixels, colors) {
  const bits = packBits(pixels, colors);
  const [dark, light] = colors;
  const plain = dark.every((v) => v === 0) && light.every((v) => v === 255);
  return ctx.flateStream(predicted(bits, (pixels.width + 7) >> 3, 1), {
    ColorSpace: plain ? 'DeviceGray' : ctx.obj(['Indexed', 'DeviceRGB', 1, ctx.obj(Uint8Array.from([...dark, ...light]))]),
    BitsPerComponent: 1,
    DecodeParms: { Predictor: 15, Colors: 1, BitsPerComponent: 1, Columns: pixels.width },
  });
}

/** How opaque the pixels are, as a soft mask; null when all of them are. */
export function alphaStream(ctx, { width, height, data }) {
  let clear = false;
  for (let o = 3; o < data.length && !clear; o += 4) clear = data[o] < 255;
  if (!clear) return null;
  const a = new Uint8Array(width * height);
  for (let k = 0, o = 3; k < a.length; k++, o += 4) a[k] = data[o];
  return ctx.flateStream(predicted(a, width, 1), {
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: height,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 8,
    DecodeParms: { Predictor: 15, Colors: 1, BitsPerComponent: 8, Columns: width },
  });
}
