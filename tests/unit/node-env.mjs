// Node implementations of environment services used by the core.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from '@cantoo/pdf-lib';
import { FontRegistry } from '../../src/core/fonts.js';
import { ROOT } from './helpers.mjs';

export function nodeFontRegistry() {
  return new FontRegistry(async (d) => {
    if (d.source === 'bundled') return new Uint8Array(fs.readFileSync(path.join(ROOT, 'src', 'assets', 'fonts', d.file)));
    return new Uint8Array(fs.readFileSync(d.file));
  });
}

export function assetStore(map = {}) {
  return { get: async (id) => map[id] };
}

/** Those of the words that are anywhere in the file: in its objects as text or hex, or in the data of a stream. */
export async function leftIn(bytes, words) {
  const doc = await PDFDocument.load(bytes);
  const hex = (w, encoding) => Buffer.from(w, encoding);
  const forms = words.map((w) => [w, hex(w).toString('hex').toUpperCase(), hex(w, 'utf16le').swap16().toString('hex').toUpperCase()]);
  const found = new Set();
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    let text = String(o instanceof PDFRawStream ? o.dict : o);
    if (o instanceof PDFRawStream) {
      let data = o.contents;
      try {
        data = decodePDFRawStream(o).decode();
      } catch {
        // (pictures of other kinds)
      }
      text += Buffer.from(data).toString('latin1');
    }
    words.forEach((w, i) => forms[i].some((f) => text.includes(f)) && found.add(w));
  }
  return [...found].sort();
}
