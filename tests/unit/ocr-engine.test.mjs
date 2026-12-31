// The worker of the text recogniser as the editor waits for it: a slow
// connection and a slow phone are not a stuck engine, silence is.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

globalThis.__OCR_WORKER__ = 'worker.js';
globalThis.__OCR_BASE__ = 'ocr/';
globalThis.document ||= { baseURI: 'https://example.com/app/' };

const workers = [];
globalThis.Worker = class {
  constructor() {
    this.asked = [];
    workers.push(this);
  }

  postMessage(m) {
    this.asked.push(m);
  }

  terminate() {
    this.ended = true;
  }

  say(m) {
    this.onmessage({ data: { id: this.asked.at(-1).id, ...m } });
  }
};

const { recogniser } = await import('../../src/renderer/js/scan/ocr.js');
const turn = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const page = () => ({ rgba: new ArrayBuffer(4) });

test('a download that takes minutes goes on as long as something arrives', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const read = recogniser.read(page());
  await turn();
  const worker = workers.at(-1);
  assert.equal(worker.asked[0].type, 'load');
  for (let i = 0; i < 10; i++) {
    t.mock.timers.tick(60000);
    worker.say({ alive: true });
  }
  worker.say({ ok: true });
  await turn();
  assert.equal(worker.asked[1].type, 'read');
  // The slow phone: signs of life while it looks at single places again.
  for (let i = 0; i < 10; i++) {
    t.mock.timers.tick(60000);
    worker.say({ alive: true });
  }
  worker.say({ ok: true, result: ['line'] });
  assert.deepEqual(await read, ['line']);
  recogniser.stop();
});

test('a connection that has died is told as one, a stuck engine as what it is; the next page starts anew', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = assert.rejects(recogniser.read(page()), { code: 'ocrUnavailable' });
  await turn();
  const dead = workers.at(-1);
  t.mock.timers.tick(90001);
  await first;
  assert.ok(dead.ended);
  const second = assert.rejects(recogniser.read(page()), { code: 'ocrFailed' });
  await turn();
  const stuck = workers.at(-1);
  assert.notEqual(stuck, dead);
  stuck.say({ ok: true });
  await turn();
  t.mock.timers.tick(90001);
  await second;
  assert.ok(stuck.ended);
});

/** The worker itself, with a pretend engine. Resolves with the messages it sent. */
async function runWorker(files, act) {
  const sent = [];
  const self = { postMessage: (m) => sent.push(m) };
  const fetched = [];
  let options = null;
  const source = fs.readFileSync(path.join(ROOT, 'src/renderer/js/scan/ocr-worker.js'), 'utf8')
    .replace(/^import .*$/gm, '');
  const context = vm.createContext({
    self, Blob, Uint8Array, Error, Object, console, setTimeout,
    readPage: async () => [],
    importScripts: () => {},
    fetch: async (address) => {
      fetched.push(address);
      const parts = files[address];
      if (!parts) return new Response('gone', { status: 404 });
      return new Response(new ReadableStream({
        start(c) {
          for (const p of parts) c.enqueue(p);
          c.close();
        },
      }));
    },
    TesseractCore: async (o) => {
      options = o;
      throw new Error('enough');
    },
  });
  vm.runInContext(source, context);
  await act(self);
  return { sent, fetched, options };
}

test('every part of its files that arrives is a sign of life; a file that is missing is an error of loading', async () => {
  const part = (n) => new Uint8Array(3).fill(n);
  const load = { type: 'load', id: 7, core: 'core.js', wasm: 'core.wasm', data: 'vie' };
  const { sent, options } = await runWorker({ vie: [part(1), part(2)], 'core.wasm': [part(3), part(4), part(5)] }, (self) => self.onmessage({ data: load }));
  assert.equal(sent.filter((m) => m.alive && m.id === 7).length, 5);
  assert.deepEqual([...options.wasmBinary], [3, 3, 3, 4, 4, 4, 5, 5, 5], 'the engine gets what was fetched');
  assert.equal(sent.at(-1).stage, 'load');
  const gone = await runWorker({ vie: [part(1)] }, (self) => self.onmessage({ data: load }));
  assert.equal(gone.sent.at(-1).stage, 'load');
  assert.match(gone.sent.at(-1).error, /404/);
});
