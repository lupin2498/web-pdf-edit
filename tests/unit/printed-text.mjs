// Text printed in the bundled fonts and scanned at 200 dpi, for the tests of
// src/core/scan-lines.js: the outlines of the letters are filled here, no
// browser and no other program takes part.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { BUNDLED_FAMILIES } from '../../src/core/fonts.js';

const fontkit = createRequire(import.meta.url)('@cantoo/fontkit');
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'assets', 'fonts');
const fonts = new Map();
const fontOf = (family, style) => {
  const file = BUNDLED_FAMILIES.find((f) => f.family === family).faces[style];
  if (!fonts.has(file)) fonts.set(file, fontkit.create(fs.readFileSync(path.join(DIR, file))));
  return fonts.get(file);
};

/** The outline of a glyph as edges [x0, y0, x1, y1] in font units. */
function edgesOf(glyph) {
  const edges = [];
  let start = [0, 0];
  let at = [0, 0];
  const to = (x, y) => {
    edges.push([...at, x, y]);
    at = [x, y];
  };
  for (const { command, args } of glyph.path.commands) {
    if (command === 'moveTo') start = at = [args[0], args[1]];
    else if (command === 'lineTo') to(...args);
    else if (command === 'closePath') to(...start);
    else {
      const [x0, y0] = at;
      const c = args;
      for (let k = 1; k <= 6; k++) {
        const t = k / 6;
        const s = 1 - t;
        if (command === 'quadraticCurveTo') to(s * s * x0 + 2 * s * t * c[0] + t * t * c[2], s * s * y0 + 2 * s * t * c[1] + t * t * c[3]);
        else to(s ** 3 * x0 + 3 * s * s * t * c[0] + 3 * s * t * t * c[2] + t ** 3 * c[4], s ** 3 * y0 + 3 * s * s * t * c[1] + 3 * s * t * t * c[3] + t ** 3 * c[5]);
      }
    }
  }
  return edges;
}

const SUB = 5; // rows of a pixel that are looked at

/**
 * Prints a line of text into a picture ({ width, height, data }) in black.
 * em, x, base: pixels. thicker: pixels every stroke gains to the right.
 * Returns its words as Tesseract gives them: [{ text, bbox }].
 */
export function printLine(img, { family, style, text, x, base, em, thicker = 0 }) {
  const font = fontOf(family, style);
  const k = em / font.unitsPerEm;
  const words = [];
  let at = x;
  for (const t of text.split(' ')) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const { glyphs, positions } = font.layout(t, { kern: false, liga: false });
    glyphs.forEach((g, n) => {
      const edges = edgesOf(g).map(([x0, y0, x1, y1]) => [at + x0 * k, base - y0 * k, at + x1 * k, base - y1 * k]);
      const rows = edges.flatMap((e) => [e[1], e[3]]);
      const cover = new Map();
      for (let y = Math.floor(Math.min(...rows)); y <= Math.max(...rows); y++) {
        for (let s = 0; s < SUB; s++) {
          const v = y + (s + 0.5) / SUB;
          const hits = edges.filter((e) => e[1] <= v !== e[3] <= v).map((e) => [e[0] + ((e[2] - e[0]) * (v - e[1])) / (e[3] - e[1]), e[3] > e[1] ? 1 : -1]).sort((a, b) => a[0] - b[0]);
          let winding = 0;
          for (let h = 0; h + 1 < hits.length; h++) {
            winding += hits[h][1];
            if (!winding) continue;
            const [from, to] = [hits[h][0], hits[h + 1][0] + thicker];
            for (let px = Math.floor(from); px < to; px++) {
              const key = y * img.width + px;
              cover.set(key, Math.min(1, (cover.get(key) || 0) + (Math.min(to, px + 1) - Math.max(from, px)) / SUB));
            }
          }
        }
      }
      for (const [key, c] of cover) {
        for (let i = 0; i < 3; i++) img.data[key * 4 + i] = Math.min(img.data[key * 4 + i], 255 - 235 * c);
        if (c < 0.4) continue;
        const [px, py] = [key % img.width, Math.floor(key / img.width)];
        box[0] = Math.min(box[0], px);
        box[1] = Math.min(box[1], py);
        box[2] = Math.max(box[2], px + 1);
        box[3] = Math.max(box[3], py + 1);
      }
      at += positions[n].xAdvance * k;
    });
    words.push({ text: t, bbox: { x0: box[0], y0: box[1], x1: box[2], y1: box[3] } });
    at += font.glyphForCodePoint(32).advanceWidth * k;
  }
  return words;
}

export const paper = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) });
