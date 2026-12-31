// Pages that were scanned: which ones they are, a picture of them for the
// recogniser, and the lines of text it found. Everything happens on this
// computer.
import { pdfjsLib } from '../pdf/pdfjs.js';
import { allImages } from '../../../core/interpreter.js';
import { drawableCanvas } from '../doc/image-tools.js';
import { buildTextBlocks } from '../doc/text-blocks.js';
import { recogniser } from './ocr.js';
import { coveredRects, removalsBelow } from './scan-edit.js';

// Resolution of the picture. Below the lower one letters are too small for
// the recogniser, above the upper one it only gets slower. A photo of a
// document often says nothing true about its resolution (a page as large as
// a poster): there the number of pixels counts, those of a sheet of A4.
const MIN_DPI = 150;
const MAX_DPI = 315;
const MIN_PIXELS = 2.2e6;
const MAX_PIXELS = 9.4e6;

const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/** What the result of a page depends on: its pictures without the changed lines, and which way up it is shown. */
export function scanKey(entry) {
  return JSON.stringify([entry.src, entry.rotate || 0, removalsBelow(entry).filter((r) => r.kind !== 'text'), entry.imageEdits || []]);
}

/** The page as it is without the changes made to scanned lines. */
const originalOf = (entry) => ({ ...entry, removals: removalsBelow(entry), annotEdits: {} });

/**
 * What a page consists of: { images: resolution and place of its pictures,
 * texts: rectangles of the real text on it, scan: whether it is a scan (a
 * page that is a picture, with little real text or none) }.
 */
async function inspect(session, entry, page) {
  const [analysis, textContent] = await Promise.all([session.analyze(entry), page.getTextContent({ includeMarkedContent: false })]);
  const view = page.view;
  const area = (view[2] - view[0]) * (view[3] - view[1]);
  let covered = 0;
  let best = null;
  for (const { image } of allImages(analysis)) {
    const share = overlap(image.bbox, view) / area;
    if (!(share > 0)) continue;
    covered += share;
    // Dots per point, along the wider side of the picture.
    const side = Math.max(Math.hypot(image.ctm[0], image.ctm[1]), Math.hypot(image.ctm[2], image.ctm[3]));
    const density = image.width && image.height && side > 0 ? Math.max(image.width, image.height) / side : 0;
    if (density && (!best || share > best.share)) best = { share, density };
  }
  const blocks = buildTextBlocks(textContent, { mode: 'line', analysis }).filter((b) => !b.invisible && !b.covered);
  const letters = blocks.reduce((n, b) => n + b.text.replace(/\s/g, '').length, 0);
  return { covered, density: best ? best.density : 0, texts: blocks.map((b) => b.rect), scan: covered > 0.5 && letters < 600 };
}

/**
 * Pixels per point for the picture of a page (width x height in points)
 * whose scan has `density` pixels per point. The pixels of the scan are kept
 * as they are where that is possible: drawn one to one, or every second or
 * third of them.
 */
export function pictureScale(width, height, density) {
  const native = density || 200 / 72;
  const pixels = width * height * native * native;
  const dpi = native * 72;
  let scale = native;
  if (dpi > MAX_DPI && pixels > MIN_PIXELS) scale = native / Math.ceil(dpi / MAX_DPI);
  else if (dpi < MIN_DPI && pixels < MIN_PIXELS) scale = native * Math.min(4, Math.ceil(Math.min(MIN_DPI / dpi, Math.sqrt(MIN_PIXELS / pixels))));
  const over = (width * height * scale * scale) / MAX_PIXELS;
  return over > 1 ? scale / Math.ceil(Math.sqrt(over)) : scale;
}

/** Whether the text of the page is in a picture (a scan, a photo of a document). */
export async function isScan(session, entry) {
  if (!entry.src) return false;
  return (await inspect(session, entry, await session.getPdfPage(entry.src.doc, entry.src.index))).scan;
}

// (the black of a redaction covers the pixels at its edge as a whole)
const grown = ([x0, y0, x1, y1], by) => [x0 - by, y0 - by, x1 + by, y1 + by];

/** Draws a page for the recogniser (see Recogniser.read). */
async function pagePicture(session, entry) {
  const original = originalOf(entry);
  const { page, done } = await session.openRenderPage(original);
  try {
    const info = await inspect(session, original, page);
    const [x0, y0, x1, y1] = page.view;
    const scale = pictureScale(x1 - x0, y1 - y0, info.density);
    const rotation = (((page.rotate + (entry.rotate || 0)) % 360) + 360) % 360;
    let viewport = page.getViewport({ scale, rotation });
    const target = drawableCanvas(Math.round(viewport.width), Math.round(viewport.height), { read: true });
    if (target.scale !== 1) viewport = page.getViewport({ scale: scale * target.scale, rotation });
    const { canvas, ctx } = target;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas: null, viewport, annotationMode: pdfjsLib.AnnotationMode.DISABLE }).promise;
    const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    // (iOS keeps the memory of a canvas until it is made small)
    canvas.width = canvas.height = 1;
    const matrix = viewport.transform;
    const dpi = Math.hypot(matrix[0], matrix[1]) * 72;
    return { width, height, dpi: dpi >= 100 && dpi <= 450 ? dpi : Math.max(100, Math.min(400, Math.max(width, height) / 11.7)), rgba: data.buffer, matrix, rot: rotation, texts: [...info.texts, ...coveredRects(entry).map((r) => grown(r, 1 / scale))] };
  } finally {
    done();
  }
}

/**
 * The scanned pages of an open document and their lines. `changed(uid)` is
 * called whenever the state of a page is another one.
 */
export class ScanPages {
  constructor(session, { changed, progress, wanted }) {
    this.session = session;
    this.changed = changed;
    this.progress = progress;
    this.wanted = wanted;
    this.pages = new Map(); // scanKey -> { state, progress, lines, error }
    this.kinds = new Map(); // source page -> Promise of isScan()
  }

  isScan(entry) {
    if (!entry.src) return Promise.resolve(false);
    const key = `${entry.src.doc}:${entry.src.index}`;
    if (!this.kinds.has(key)) {
      this.kinds.set(
        key,
        isScan(this.session, entry).catch((e) => {
          console.warn('page could not be looked at', e);
          this.kinds.delete(key);
          return false;
        }),
      );
    }
    return this.kinds.get(key);
  }

  /** What is known of the page: { state: 'waiting' | 'reading' | 'done' | 'failed', progress, lines, error } or null. */
  get(entry) {
    return this.pages.get(scanKey(entry)) || null;
  }

  /** Reads the page unless that was done or is under way. */
  read(entry) {
    const key = scanKey(entry);
    const known = this.pages.get(key);
    if (known && known.state !== 'failed') return known;
    const page = { state: 'waiting', progress: 0, lines: [], error: null };
    this.pages.set(key, page);
    const wanted = () => !this.session.closed && this.pages.get(key) === page && this.wanted(entry.uid, key);
    recogniser
      .read(() => pagePicture(this.session, entry), {
        wanted,
        onStart: () => {
          page.state = 'reading';
          this.changed(entry.uid);
        },
        onProgress: (p) => {
          page.progress = p;
          this.progress(entry.uid, page);
        },
      })
      .then(
        (lines) => {
          if (!lines) {
            // Not wanted any more: it is asked for again when it is shown.
            if (this.pages.get(key) === page) this.pages.delete(key);
            return;
          }
          page.state = 'done';
          page.lines = lines;
        },
        (e) => {
          console.warn('page could not be read', e);
          page.state = 'failed';
          page.error = e;
        },
      )
      .then(() => {
        if (!this.session.closed) this.changed(entry.uid);
      });
    return page;
  }

  clear() {
    this.pages.clear();
    this.kinds.clear();
  }
}
