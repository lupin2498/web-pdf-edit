// The service worker of the editor (src/web/sw.js), run against a pretend
// server and a Cache API small enough to read (sw-env.mjs).
//
// What must hold: the editor starts from what was kept when the network is
// gone; a page and its files are never mixed between two builds; nothing but
// the editor page and the files under /assets/ is ever answered by the
// worker - above all not the API that charges pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { transform } from 'esbuild';
import { ROOT } from './helpers.mjs';
import { runWorker } from './sw-env.mjs';

const SOURCE = fs.readFileSync(path.join(ROOT, 'src', 'web', 'sw.js'), 'utf8');

/** The worker as scripts/build.mjs writes it, for a build with these files. */
async function workerOf(build, precache, appJs) {
  const out = await transform(SOURCE, {
    format: 'iife',
    define: { __SW_BUILD__: JSON.stringify(build), __SW_PRECACHE__: JSON.stringify(precache), __SW_APP_JS__: JSON.stringify(appJs) },
  });
  return out.code;
}

const page = (appJs, note = '') => `<!doctype html><script type="module" src="${appJs}"></script>${note}`;

// Build A of the site, and build B that replaces it.
const A = { build: 'aaaa', appJs: '/assets/app-AAAAAAAA.js', precache: ['/assets/app-AAAAAAAA.js', '/assets/app-styles-AAAAAAAA.css', '/app/worker/pdf-11111111.mjs', '/assets/pdfjs-1.0/wasm/jbig2.wasm'] };
const B = { build: 'bbbb', appJs: '/assets/app-BBBBBBBB.js', precache: ['/assets/app-BBBBBBBB.js', '/assets/app-styles-AAAAAAAA.css', '/app/worker/pdf-11111111.mjs', '/assets/pdfjs-1.0/wasm/jbig2.wasm'] };
const siteOf = (b) => ({
  '/app/': page(b.appJs),
  ...Object.fromEntries(b.precache.map((p) => [p, `content of ${p}`])),
  '/assets/fonts/LiberationSans-Regular.ttf': 'font bytes',
  '/app/worker/ocr-22222222.js': 'the text recogniser',
  '/api/me': '{"account":{"available":5}}',
  '/': 'home page',
});
const SHELL_A = 'pdfedit-shell-aaaa';
const ASSETS_A = 'pdfedit-assets-aaaa';

async function installed(b = A, options = {}) {
  const env = runWorker(await workerOf(b.build, b.precache, b.appJs), { site: siteOf(b), ...options });
  await env.lifecycle('install');
  await env.lifecycle('activate');
  env.fetched.length = 0;
  return env;
}

test('install keeps the page and every file the editor starts with', async () => {
  const env = await installed();
  assert.deepEqual(env.cachePaths()[SHELL_A], ['/app/', ...A.precache].sort());
  assert.equal(env.claimed, 1, 'the page that registered the worker is served by it at once');
  assert.equal(env.skippedWaiting, 0, 'a new worker waits until the windows of the old one are closed');
});

test('install fails as a whole when a file is missing or the page belongs to another build', async () => {
  const code = await workerOf(A.build, A.precache, A.appJs);
  const site = siteOf(A);
  delete site[A.precache[1]];
  const missing = runWorker(code, { site });
  await assert.rejects(missing.lifecycle('install'));
  assert.deepEqual(missing.cachePaths()[SHELL_A], [], 'no half set of files');

  // The server already has the next build: this worker's files would not fit its page.
  const other = runWorker(code, { site: { ...siteOf(A), '/app/': page(B.appJs) } });
  await assert.rejects(other.lifecycle('install'));
  assert.equal(other.cachePaths()[SHELL_A].includes('/app/'), false);

  const offline = runWorker(code, { site: siteOf(A) });
  offline.online = false;
  await assert.rejects(offline.lifecycle('install'));
});

test('the worker answers only the editor page, its workers and files under /assets/', async () => {
  const env = await installed();
  const left = [
    ['/api/me', {}],
    ['/api/usage/consume', { method: 'POST' }],
    ['/app/', { method: 'POST', mode: 'navigate' }],
    ['/', { mode: 'navigate' }],
    ['/pay/done/?status=paid', { mode: 'navigate' }],
    ['/admin/', { mode: 'navigate' }],
    ['/api/pay/paypal/return?token=abc', { mode: 'navigate' }],
    ['/manifest.webmanifest', {}],
    ['/__fixtures/tests/a.pdf', {}],
    ['/favicon.svg', {}],
    ['/app/sw.js', {}],
    ['/app/worker', {}],
    // A part of a file is not the file.
    [A.precache[0], { headers: { Range: 'bytes=0-99' } }],
    // Ads, analytics, PayPal: other sites are not touched.
    ['/pagead/js/adsbygoogle.js', { origin: 'https://pagead2.googlesyndication.com', mode: 'no-cors' }],
    ['/assets/app.js', { origin: 'https://elsewhere.test' }],
  ];
  for (const [p, options] of left) assert.equal(await env.request(p, options), null, `${options.method || 'GET'} ${p} is left to the browser`);
  assert.deepEqual(env.fetched, [], 'and the worker fetched nothing for them');
  // Nothing of the API is ever in a cache.
  for (const paths of Object.values(env.cachePaths())) for (const p of paths) assert.match(p, /^\/(app\/$|app\/worker\/|assets\/)/);
});

test('the script of a worker is answered from what was kept, and kept when it is first used', async () => {
  const env = await installed();
  let res = await env.request('/app/worker/pdf-11111111.mjs', { destination: 'worker' });
  assert.equal(await res.text(), 'content of /app/worker/pdf-11111111.mjs');
  assert.deepEqual(env.fetched, [], 'not fetched again');
  const reader = '/app/worker/ocr-22222222.js';
  res = await env.request(reader, { destination: 'worker' });
  assert.equal(await res.text(), 'the text recogniser');
  assert.deepEqual(env.fetched, [reader]);
  env.online = false;
  res = await env.request(reader, { destination: 'worker' });
  assert.equal(await res.text(), 'the text recogniser');
});

test('the page comes from the network, and from the kept copy when the network or the server is gone', async () => {
  const env = await installed();
  env.site['/app/'] = page(A.appJs, '<!-- new settings -->');
  let res = await env.request('/app/?lang=en', { mode: 'navigate' });
  assert.match(await res.text(), /new settings/, 'online: the page of the server');
  assert.deepEqual(env.fetched, ['/app/?lang=en'], 'asked for as the browser asked');
  // (a copy in the browser's own cache may be of the build before this one)
  assert.deepEqual({ ...env.options }, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' });
  // ... and that answer is what is kept from now on.
  env.online = false;
  res = await env.request('/app/?open=handoff', { mode: 'navigate' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /new settings/, 'offline: the copy of the last visit, whatever the query');

  // The proxy answers for a server that is down (an update, a crash).
  env.online = true;
  env.down = true;
  res = await env.request('/app/', { mode: 'navigate' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /app-AAAAAAAA/);

  // A request that never ends: the kept copy after the timeout, not before.
  env.down = false;
  env.hang = true;
  let done = false;
  const pending = env.request('/app/', { mode: 'navigate' }).then((r) => {
    done = true;
    return r;
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(done, false, 'waits for the network first');
  await env.tick();
  res = await pending;
  assert.match(await res.text(), /app-AAAAAAAA/);
});

test('without a kept page the failure of the network is not hidden', async () => {
  const env = runWorker(await workerOf(A.build, A.precache, A.appJs), { site: siteOf(A) });
  // Activated without a successful install is not possible; an emptied cache is.
  await env.lifecycle('activate');
  env.online = false;
  await assert.rejects(env.request('/app/', { mode: 'navigate' }), /Failed to fetch/);
  env.online = true;
  env.down = true;
  const res = await env.request('/app/', { mode: 'navigate' });
  assert.equal(res.status, 502, 'the answer of the proxy, as it is');
});

test('a page of the next build is shown but not kept next to the files of this one', async () => {
  const env = await installed();
  // The site was updated; the old worker still controls the open window.
  Object.assign(env.site, siteOf(B));
  let res = await env.request('/app/', { mode: 'navigate' });
  assert.match(await res.text(), /app-BBBBBBBB/, 'online: the new page');
  // Its new bundle is not among the kept files: fetched, then kept.
  res = await env.request(B.appJs);
  assert.equal(await res.text(), `content of ${B.appJs}`);
  // Offline the old worker starts the build whose files it has completely.
  env.online = false;
  res = await env.request('/app/', { mode: 'navigate' });
  assert.match(await res.text(), /app-AAAAAAAA/, 'offline: page and files of one build');
});

test('files under /assets/ are answered from what was kept; others are fetched once and kept', async () => {
  const env = await installed();
  let res = await env.request(A.precache[0]);
  assert.equal(await res.text(), `content of ${A.precache[0]}`);
  assert.deepEqual(env.fetched, [], 'no request for a file kept at install');

  const font = '/assets/fonts/LiberationSans-Regular.ttf';
  res = await env.request(font);
  assert.equal(await res.text(), 'font bytes');
  assert.deepEqual(env.fetched, [font]);
  assert.deepEqual(env.cachePaths()[ASSETS_A], [font]);
  env.online = false;
  res = await env.request(font);
  assert.equal(await res.text(), 'font bytes', 'offline: the copy of the first use');

  // What the server does not have is not kept, and a failure stays a failure.
  env.online = true;
  res = await env.request('/assets/gone-12345678.js');
  assert.equal(res.status, 404);
  assert.deepEqual(env.cachePaths()[ASSETS_A], [font]);
  env.online = false;
  await assert.rejects(env.request('/assets/fonts/Other.ttf'), /Failed to fetch/);
});

test('a new build takes its own caches and deletes those of the old one, nothing else', async () => {
  const old = await installed(A);
  await old.request('/assets/fonts/LiberationSans-Regular.ttf');
  const stores = old.stores;
  // Something else on the same site keeps a cache of its own.
  stores.set('other-library-v1', { paths: () => ['/x'] });
  assert.deepEqual([...stores.keys()].sort(), ['other-library-v1', ASSETS_A, SHELL_A].sort());

  const next = runWorker(await workerOf(B.build, B.precache, B.appJs), { site: siteOf(B), caches: stores });
  await next.lifecycle('install');
  // Installed and waiting: the old editor still has all its files.
  assert.ok(stores.has(SHELL_A) && stores.has('pdfedit-shell-bbbb'));
  await next.lifecycle('activate');
  assert.deepEqual([...stores.keys()].sort(), ['other-library-v1', 'pdfedit-shell-bbbb']);
  next.online = false;
  const res = await next.request('/app/', { mode: 'navigate' });
  assert.match(await res.text(), /app-BBBBBBBB/);
});

test('two editions side by side on one host (GitHub Pages) leave each other alone', async () => {
  const below = (base, b) => ({ build: `${b.build}-${base.slice(1, -1)}`, appJs: base + b.appJs.slice(1), precache: b.precache.map((p) => base + p.slice(1)) });
  const start = async (base, b, stores) => {
    const x = below(base, b);
    const site = { [`${base}app/`]: page(x.appJs), [`${base}assets/late-12345678.js`]: 'late', ...Object.fromEntries(x.precache.map((p) => [p, p])) };
    const env = runWorker(await workerOf(x.build, x.precache, x.appJs), { site, caches: stores, at: `${base}app/sw.js` });
    await env.lifecycle('install');
    await env.lifecycle('activate');
    await env.request(`${base}assets/late-12345678.js`);
    return env;
  };
  const one = await start('/one/', A, null);
  const stores = one.stores;
  // The name of the second begins like the first, and it is there next to it.
  await start('/one/two/', A, stores);
  const both = ['pdfedit-assets-aaaa-one', 'pdfedit-assets-aaaa-one/two', 'pdfedit-shell-aaaa-one', 'pdfedit-shell-aaaa-one/two'];
  assert.deepEqual([...stores.keys()].sort(), both);
  one.online = false;
  assert.match(await (await one.request('/one/app/', { mode: 'navigate' })).text(), /app-AAAAAAAA/, 'the first still starts without a connection');

  // An update of the first replaces what the first kept, and that alone.
  await start('/one/', B, stores);
  assert.deepEqual([...stores.keys()].sort(), ['pdfedit-assets-aaaa-one/two', 'pdfedit-assets-bbbb-one', 'pdfedit-shell-aaaa-one/two', 'pdfedit-shell-bbbb-one']);
});

test('a new worker never takes over an editor that is open', () => {
  // skipWaiting would hand an open editor to a worker that has just deleted
  // the files it started with. (Comments may name it; the code may not.)
  assert.equal(/skipWaiting/.test(SOURCE.replace(/\/\/.*$/gm, '')), false);
});
