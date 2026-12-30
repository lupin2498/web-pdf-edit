// Reads the text of a page with Tesseract (WebAssembly) and measures what it
// found, in a worker of its own, so that the page stays usable meanwhile.
// Classic worker: the engine is a script loaded with importScripts().
//
// Messages in:  { id, type: 'load', core, wasm, data }   URLs of the engine and of the trained data
//               { id, type: 'read', width, height, dpi, rgba, matrix, rot, texts }
//                 the page as a picture, see readPage() in src/core/scan-read.js
// Messages out: { id, ok: true, result } | { id, error, stage } | { id, progress: 0..1 }
/* global TesseractCore */
import { readPage } from '../../../core/scan-read.js';

let engine = null;
let api = null;
// The page being read, for the progress of its first reading: looking at
// single places again takes a moment only.
let current = null;

async function load({ core, wasm, data }) {
  if (api) return;
  // The trained data first: without a connection this fails before the
  // bigger download starts.
  const res = await fetch(data);
  if (!res.ok) throw new Error(`${data}: ${res.status}`);
  const trained = new Uint8Array(await res.arrayBuffer());
  importScripts(core);
  engine = await TesseractCore({
    locateFile: () => wasm,
    // Layout analysis counts up to 30, reading from there to 100.
    TesseractProgress: (percent) => {
      if (current !== null) self.postMessage({ id: current, progress: Math.max(0, Math.min(1, percent / 100)) });
    },
    print: () => {},
    printErr: () => {},
  });
  engine.FS.writeFile('/scan.traineddata', trained);
  const next = new engine.TessBaseAPI();
  // (1: the neural network recogniser, the only one this data is for)
  if (next.Init('/', 'scan', 1) === -1) throw new Error('The recogniser did not start');
  api = next;
}

const recogniser = {
  open({ width, height, data }, dpi) {
    // The simplest picture format there is: a header and one byte per pixel.
    const head = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
    const file = new Uint8Array(head.length + width * height);
    file.set(head);
    for (let o = 0, q = head.length; q < file.length; o += 4, q++) file[q] = (data[o] * 77 + data[o + 1] * 151 + data[o + 2] * 28) >> 8;
    engine.FS.writeFile('/input', file);
    api.SetVariable('user_defined_dpi', String(Math.round(dpi)));
    if (api.SetImageFile(1, 0) === 1) throw new Error('The picture could not be read');
  },
  read(rect, mode) {
    api.SetVariable('tessedit_pageseg_mode', String(mode));
    if (rect) api.SetRectangle(...rect);
    api.Recognize(null);
    current = null;
    return JSON.parse(api.GetJSONText()).blocks || [];
  },
  close() {
    api.Clear();
    try {
      engine.FS.unlink('/input');
    } catch {
      // The picture never got there: open() failed and says why.
    }
  },
};

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') {
      await load(m);
      self.postMessage({ id: m.id, ok: true });
    } else if (m.type === 'read') {
      current = m.id;
      const result = readPage({ ...m, img: { width: m.width, height: m.height, data: new Uint8ClampedArray(m.rgba) }, engine: recogniser });
      current = null;
      self.postMessage({ id: m.id, ok: true, result });
    }
  } catch (e) {
    current = null;
    self.postMessage({ id: m.id, error: String((e && e.message) || e), stage: m.type });
  }
};
