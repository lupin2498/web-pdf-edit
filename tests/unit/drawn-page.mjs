// A scanned page drawn pixel by pixel, for the tests of src/core/scan-*.js:
// 200 dpi, y downwards, places in pixels.
export const DPI = 200;
export const EM = (12 * DPI) / 72; // a font of 12 points

export function drawnPage(width, height, { paper = [252, 250, 244], ink = [25, 25, 30] } = {}) {
  const img = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) };
  for (let k = 0; k < width * height; k++) img.data.set(paper, k * 4);
  const bar = (x0, y0, x1, y1) => {
    for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) img.data.set(ink, (y * width + x) * 4);
  };
  const dark = (x, y) => img.data[(Math.round(y) * width + Math.round(x)) * 4] < 100;
  const t = 3; // strokes

  /** A word of the letters n, 0 and I on a baseline: { text, bbox }, as Tesseract gives it. */
  const word = (x, base, text) => {
    let at = x;
    let top = base;
    for (const c of text) {
      const [w, h] = c === 'I' ? [0.27 * EM, 0.66 * EM] : c === '0' ? [0.42 * EM, 0.66 * EM] : [0.42 * EM, 0.46 * EM];
      top = Math.min(top, base - h);
      if (c === 'I') {
        bar(at + w / 2 - 1.5, base - h, at + w / 2 + 1.5, base);
        bar(at, base - h, at + w, base - h + 2);
        bar(at, base - 2, at + w, base);
      } else {
        bar(at, base - h, at + t, base);
        bar(at + w - t, base - h, at + w, base);
        bar(at, base - h, at + w, base - h + t);
        if (c === '0') bar(at, base - t, at + w, base);
      }
      at += w + 0.08 * EM;
    }
    return { text, bbox: { x0: Math.round(x), y0: Math.round(top), x1: Math.round(at - 0.08 * EM), y1: base } };
  };
  /** A dotted line. */
  const dots = (x, base, n, pitch = 0.25 * EM) => {
    for (let k = 0; k < n; k++) bar(x + k * pitch, base - 3, x + k * pitch + 3, base);
    return { x0: Math.round(x), x1: Math.round(x + (n - 1) * pitch + 3) };
  };
  return { img, bar, dark, word, dots };
}

/** The blocks Tesseract gives for lines of words. */
export const blocksOf = (...lines) =>
  lines.map((words) => {
    const base = Math.max(...words.map((w) => w.bbox.y1));
    return {
      blocktype: 1,
      paragraphs: [{ lines: [{ baseline: { x0: words[0].bbox.x0, y0: base, x1: words[words.length - 1].bbox.x1, y1: base }, words: words.map((w) => ({ confidence: 95, ...w })) }] }],
    };
  });
