// Reads the text of a page with Tesseract (WebAssembly) and measures what it
// found, in a worker of its own, so that the page stays usable meanwhile.
// Classic worker: the engine is a script loaded with importScripts().
//
// Messages in:  { id, type: 'load', core, wasm, data }   URLs of the engine and of the trained data
//               { id, type: 'read', width, height, dpi, rgba, matrix, rot, texts }
//                 the page as a picture, see readPage() in src/core/scan-read.js
// Messages out: { id, ok: true, result } | { id, error, stage } | { id, progress: 0..1 }
//               | { id, alive: true }   work goes on (whoever waits long for a sign takes the engine for stuck)
/* global TesseractCore */
import { readPage } from '../../../core/scan-read.js';

let engine = null;
let api = null;
// The page being read, for the progress of its first reading: looking at
// single places again only gives signs of life.
let current = null;
let reading = null;

/** Fetches a file. Every part that arrives is a sign of life: a slow connection is no stuck engine. */
async function fetchBytes(address, alive) {
  const res = await fetch(address);
  if (!res.ok) throw new Error(`${address}: ${res.status}`);
  const parts = [];
  const reader = res.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    parts.push(part.value);
    alive();
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

async function load({ id, core, wasm, data }) {
  if (api) return;
  const alive = () => self.postMessage({ id, alive: true });
  // The trained data first: without a connection this fails before the
  // bigger download starts.
  const trained = await fetchBytes(data, alive);
  const wasmBinary = await fetchBytes(wasm, alive);
  importScripts(core);
  engine = await TesseractCore({
    wasmBinary,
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
    if (current === null) self.postMessage({ id: reading, alive: true });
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
      current = reading = m.id;
      const result = readPage({ ...m, img: { width: m.width, height: m.height, data: new Uint8ClampedArray(m.rgba) }, engine: recogniser });
      current = null;
      self.postMessage({ id: m.id, ok: true, result });
    }
  } catch (e) {
    current = null;
    self.postMessage({ id: m.id, error: String((e && e.message) || e), stage: m.type });
  }
};
