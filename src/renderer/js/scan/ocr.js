// The text recogniser as the editor sees it: one worker that reads one
// picture after the other. Its files (about 1.6 MB compressed) are fetched
// when a scanned page is read for the first time, nothing before that; the
// pictures never leave the computer.

// Its script and the directory of its files, set by the build (scripts/build.mjs).
const FILES = {
  worker: __OCR_WORKER__,
  data: `${__OCR_BASE__}vie.traineddata`,
  plain: { core: `${__OCR_BASE__}core.js`, wasm: `${__OCR_BASE__}core.wasm` },
  simd: { core: `${__OCR_BASE__}core-simd.js`, wasm: `${__OCR_BASE__}core-simd.wasm` },
};

// A worker that is not needed any more gives its memory back (100-200 MB).
const IDLE_MS = 60000;
// Without a sign of life for this long the engine is taken for stuck. The
// slowest phones need about a minute for a page and report on the way; so
// does a slow connection, with every part of a file.
const SILENT_MS = 90000;

// WebAssembly with SIMD is about twice as fast. Safari has it since 16.4.
let simd = null;
function hasSimd() {
  if (simd === null) {
    try {
      simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    } catch {
      simd = false;
    }
  }
  return simd;
}

const url = (path) => new URL(path, document.baseURI).href;

class Recogniser {
  constructor() {
    this.worker = null;
    this.ready = null;
    this.counter = 0;
    this.waiting = new Map(); // id -> { resolve, reject, onProgress }
    this.queue = Promise.resolve();
    this.idle = null;
  }

  start() {
    if (this.ready) return this.ready;
    const worker = new Worker(url(FILES.worker));
    this.worker = worker;
    worker.onmessage = ({ data: m }) => {
      const w = this.waiting.get(m.id);
      if (!w) return;
      w.alive();
      if (m.alive) return;
      if (m.progress !== undefined) {
        if (w.onProgress) w.onProgress(m.progress);
        return;
      }
      this.waiting.delete(m.id);
      if (m.ok) w.resolve(m.result);
      else w.reject(Object.assign(new Error(m.error), { code: m.stage === 'load' ? 'ocrUnavailable' : 'ocrFailed' }));
    };
    worker.onerror = (e) => {
      e.preventDefault && e.preventDefault();
      this.stop(Object.assign(new Error(e.message || 'The recogniser could not be loaded'), { code: 'ocrUnavailable' }));
    };
    const engine = hasSimd() ? FILES.simd : FILES.plain;
    this.ready = this.ask({ type: 'load', core: url(engine.core), wasm: url(engine.wasm), data: url(FILES.data) }).catch((e) => {
      // (the next page tries again: the connection may be back)
      if (this.worker === worker) this.stop();
      throw e;
    });
    return this.ready;
  }

  ask(message, transfer = [], onProgress = null) {
    const id = ++this.counter;
    return new Promise((resolve, reject) => {
      let timer = null;
      const alive = () => {
        clearTimeout(timer);
        timer = setTimeout(() => this.stop(Object.assign(new Error('The recogniser does not answer'), { code: message.type === 'load' ? 'ocrUnavailable' : 'ocrFailed' })), SILENT_MS);
      };
      const done = (fn) => (v) => {
        clearTimeout(timer);
        fn(v);
      };
      this.waiting.set(id, { resolve: done(resolve), reject: done(reject), onProgress, alive });
      alive();
      this.worker.postMessage({ id, ...message }, transfer);
    });
  }

  /** Ends the worker; whoever waits for it gets `error`. */
  stop(error = Object.assign(new Error('Stopped'), { code: 'ocrStopped' })) {
    clearTimeout(this.idle);
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.ready = null;
    const waiting = [...this.waiting.values()];
    this.waiting.clear();
    for (const w of waiting) w.reject(error);
  }

  /**
   * Reads a page: { width, height, dpi, rgba (ArrayBuffer), matrix, rot, texts },
   * or a function that makes it when its turn comes. Resolves with the lines
   * found, see readScanLines() in src/core/scan-lines.js. `wanted()` is asked
   * before work starts (pages scrolled past, documents closed): false gives
   * null.
   */
  read(picture, { onStart, onProgress, wanted } = {}) {
    const job = async () => {
      if (wanted && !wanted()) return null;
      clearTimeout(this.idle);
      if (onStart) onStart();
      try {
        // (both at once: the engine loads while the page is drawn)
        const [p] = await Promise.all([typeof picture === 'function' ? picture() : picture, this.start()]);
        if (!p || (wanted && !wanted())) return null;
        return await this.ask({ type: 'read', ...p }, [p.rgba], onProgress);
      } finally {
        clearTimeout(this.idle);
        this.idle = setTimeout(() => {
          if (!this.waiting.size) this.stop();
        }, IDLE_MS);
      }
    };
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => {});
    return run;
  }
}

export const recogniser = new Recogniser();
