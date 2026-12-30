// Writes src/core/scan-fonts.js: how wide the letters of the bundled fonts
// are and how much ink they take. With it a line of a scanned page is
// matched to a font without fetching the fonts themselves (400 KB each).
//
//   node scripts/make-scan-fonts.mjs
//
// The result is committed; tests/unit/scan-lines.test.mjs compares it with
// the fonts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { BUNDLED_FAMILIES } from '../src/core/fonts.js';

const fontkit = createRequire(import.meta.url)('@cantoo/fontkit');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const vowels = 'aăâeêioôơuưy';
const marks = ['', '\u0300', '\u0301', '\u0303', '\u0309', '\u0323'];
const lower = [...vowels].flatMap((v) => marks.map((m) => (v + m).normalize('NFC')));
const ascii = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));
export const CHARS = [...new Set([...ascii, ...lower, ...lower.map((c) => c.toUpperCase()), ...'đĐ–—‘’“”„…•·°§«»×÷±²³½¼€£©®™'])].filter((c) => c.length === 1).join('');

// Surface enclosed by the outline of a glyph and the length of the outline,
// in font units.
function measure(glyph) {
  let sum = 0;
  let length = 0;
  let start = [0, 0];
  let at = [0, 0];
  const to = (x, y) => {
    sum += at[0] * y - x * at[1];
    length += Math.hypot(x - at[0], y - at[1]);
    at = [x, y];
  };
  for (const { command, args } of glyph.path.commands) {
    if (command === 'moveTo') start = at = [args[0], args[1]];
    else if (command === 'lineTo') to(args[0], args[1]);
    else if (command === 'closePath') to(start[0], start[1]);
    else {
      const p = [...at, ...args];
      for (let k = 1; k <= 8; k++) {
        const t = k / 8;
        const s = 1 - t;
        if (command === 'quadraticCurveTo') to(s * s * p[0] + 2 * s * t * p[2] + t * t * p[4], s * s * p[1] + 2 * s * t * p[3] + t * t * p[5]);
        else to(s ** 3 * p[0] + 3 * s * s * t * p[2] + 3 * s * t * t * p[4] + t ** 3 * p[6], s ** 3 * p[1] + 3 * s * s * t * p[3] + 3 * s * t * t * p[5] + t ** 3 * p[7]);
      }
    }
  }
  return { area: Math.abs(sum) / 2, length };
}

/**
 * letters: per letter four numbers of three digits (base 36): advance, left
 *          and right end of the ink (plus 1000), ink; thousandths of an em
 * stroke:  how thick the strokes are on average, in ems
 */
export function faceTable(file) {
  const font = fontkit.create(fs.readFileSync(file));
  const k = 1000 / font.unitsPerEm;
  const digits = (v) => Math.max(0, Math.min(46655, Math.round(v))).toString(36).padStart(3, '0');
  let out = '';
  let surface = 0;
  let outline = 0;
  for (const c of CHARS) {
    const g = font.glyphForCodePoint(c.codePointAt(0));
    if (!g || g.id === 0) throw new Error(`${path.basename(file)} has no ${c}`);
    const b = g.bbox;
    const { area, length } = measure(g);
    out += digits(g.advanceWidth * k) + digits(b.minX * k + 1000) + digits(b.maxX * k + 1000) + digits((area * k * k) / 100);
    if (/[a-z]/.test(c)) {
      surface += area;
      outline += length;
    }
  }
  // (a stroke is as thick as twice its surface divided by its outline)
  return { letters: out, stroke: Math.round(((2 * surface) / outline / font.unitsPerEm) * 10000) / 10000 };
}

export function source() {
  const faces = {};
  const strokes = {};
  for (const f of BUNDLED_FAMILIES) {
    const tables = Object.entries(f.faces).map(([style, file]) => [style, faceTable(path.join(root, 'src', 'assets', 'fonts', file))]);
    faces[f.family] = Object.fromEntries(tables.map(([style, t]) => [style, t.letters]));
    strokes[f.family] = Object.fromEntries(tables.map(([style, t]) => [style, t.stroke]));
  }
  return `// Made by scripts/make-scan-fonts.mjs from src/assets/fonts, not to be edited.
export const CHARS = ${JSON.stringify(CHARS)};
export const FACES = ${JSON.stringify(faces, null, 2)};
export const STROKES = ${JSON.stringify(strokes, null, 2)};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = path.join(root, 'src', 'core', 'scan-fonts.js');
  const text = source();
  fs.writeFileSync(file, text);
  console.log(`${path.relative(root, file)}: ${text.length} characters, ${CHARS.length} letters`);
}
