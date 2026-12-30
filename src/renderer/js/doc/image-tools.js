// Image helpers: canvases, preparing image files for insertion and export.
// (The pictures inside a PDF are read and changed by image-xobject.js.)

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
 * smaller (1 = full size). `read`: the pixels are read back afterwards.
 */
export function drawableCanvas(width, height, { read = false } = {}) {
  const fit = Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
  let scale = 1;
  for (let attempt = 0; attempt < 5; attempt++) {
    // Rounded down: rounding up could pass the limit by a few pixels.
    const canvas = createCanvas(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)));
    const ctx = canvas.getContext('2d', read ? { willReadFrequently: true } : undefined);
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

export async function imageDataToBytes(imageData, type = 'image/png', quality = 0.9) {
  const target = drawableCanvas(imageData.width, imageData.height);
  putPixels(target, imageData);
  return canvasToBytes(target.canvas, type, quality);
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
