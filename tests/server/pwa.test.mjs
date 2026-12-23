// The installable app (PWA) as the server presents it: the manifest and its
// icons, the address of the service worker, and the switch that takes the
// worker out of every browser again (OFFLINE_APP=0).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { startApp, fakeDist } from './helpers.mjs';
import { runWorker } from '../unit/sw-env.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC = path.join(ROOT, 'src', 'public');

/** Width, height and pixels (RGBA rows) of a PNG file that is not interlaced. */
function readPng(file) {
  const data = fs.readFileSync(file);
  assert.equal(data.subarray(1, 4).toString('latin1'), 'PNG', file);
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idat = [];
  for (let at = 8; at < data.length; ) {
    const length = data.readUInt32BE(at);
    const type = data.subarray(at + 4, at + 8).toString('latin1');
    const body = data.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      assert.equal(body[8], 8, 'bit depth');
      colorType = body[9];
      assert.equal(body[12], 0, 'not interlaced');
    } else if (type === 'IDAT') idat.push(body);
    at += 12 + length;
  }
  const channels = { 2: 3, 6: 4 }[colorType];
  assert.ok(channels, `colour type ${colorType} of ${file}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rows = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      line[i] = (line[i] + [0, a, b, (a + b) >> 1, paeth][filter]) & 255;
    }
    rows.push(line);
    prev = line;
  }
  const pixel = (x, y) => {
    const o = x * channels;
    return [rows[y][o], rows[y][o + 1], rows[y][o + 2], channels === 4 ? rows[y][o + 3] : 255];
  };
  return { width, height, pixel };
}

describe('manifest of the installable app', () => {
  let srv;
  let manifest;
  before(async () => {
    srv = await startApp({ SITE_NAME: 'Sửa PDF của Quán Nhỏ' });
    const r = await srv.raw({ path: '/manifest.webmanifest' });
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-type'], 'application/manifest+json; charset=utf-8');
    manifest = JSON.parse(r.body.toString('utf8'));
  });
  after(() => srv.close());

  test('it opens the editor in a window of its own, under the name of the site', () => {
    assert.equal(manifest.name, 'Sửa PDF của Quán Nhỏ');
    assert.ok(manifest.short_name.length <= 12 && 'Sửa PDF của Quán Nhỏ'.startsWith(manifest.short_name), manifest.short_name);
    assert.equal(manifest.start_url, '/app/');
    // The identity of an install: the same as before `id` was written out
    // (it defaulted to start_url), so installs made earlier stay the same app.
    assert.equal(manifest.id, '/app/');
    assert.equal(manifest.scope, '/', 'the pages of the site and of the payment stay in the window');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.lang, 'vi');
    assert.match(manifest.background_color, /^#[0-9a-f]{6}$/);
    assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/);
    assert.ok(manifest.description.length > 20);
    assert.notEqual(manifest.prefer_related_applications, true);
  });

  test('PDF files open in the window that is already there', () => {
    assert.deepEqual(manifest.file_handlers, [{ action: '/app/', accept: { 'application/pdf': ['.pdf'] } }]);
    assert.equal(manifest.launch_handler.client_mode[0], 'focus-existing', 'a second window would not have the open documents');
  });

  test('every icon exists with the size it declares', () => {
    const need = new Set(['192x192 any', '512x512 any', '192x192 maskable', '512x512 maskable']);
    for (const icon of manifest.icons) {
      const file = path.join(PUBLIC, icon.src);
      assert.ok(icon.src.startsWith('/') && fs.existsSync(file), `${icon.src} is in src/public (copied to the site by the build)`);
      need.delete(`${icon.sizes} ${icon.purpose}`);
      if (icon.type !== 'image/png') continue;
      const png = readPng(file);
      assert.equal(`${png.width}x${png.height}`, icon.sizes, icon.src);
    }
    assert.deepEqual([...need], [], 'sizes that Chrome and Android ask for');
  });

  test('a maskable icon fills its square and keeps the drawing inside the safe zone', () => {
    // Android cuts a circle, a rounded square or another shape out of the
    // icon; only a circle of 80 % of the width is sure to be shown.
    for (const icon of manifest.icons.filter((i) => i.purpose === 'maskable')) {
      const png = readPng(path.join(PUBLIC, icon.src));
      const size = png.width;
      const isBackground = ([r, g, b]) => r > 200 && g < 125 && b < 125;
      for (const [x, y] of [[0, 0], [size - 1, 0], [0, size - 1], [size - 1, size - 1], [size >> 1, 0], [0, size >> 1]]) {
        const p = png.pixel(x, y);
        assert.equal(p[3], 255, `${icon.src}: opaque at ${x},${y}`);
        assert.ok(isBackground(p), `${icon.src}: background colour at the edge ${x},${y} (${p})`);
      }
      let far = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const [r, g, b] = png.pixel(x, y);
          // The sheet (white) and the pen (blue).
          if ((r > 235 && g > 235 && b > 235) || (b > 180 && r < 120)) far = Math.max(far, Math.hypot(x - size / 2, y - size / 2));
        }
      }
      assert.ok(far > size * 0.25, `${icon.src}: the drawing is there (${far.toFixed(0)} px)`);
      assert.ok(far < size * 0.4, `${icon.src}: the drawing reaches ${((100 * far) / size).toFixed(1)} % of the width from the centre, the safe zone ends at 40 %`);
    }
    // The plain icons keep their rounded shape (transparent corners).
    const plain = readPng(path.join(PUBLIC, '/icon-512.png'));
    assert.equal(plain.pixel(0, 0)[3], 0);
  });
});

describe('address of the service worker', () => {
  let srv;
  let dist;
  const WORKER = '/* built worker */ self.addEventListener("fetch", () => {});';
  before(async () => {
    dist = fakeDist();
    fs.writeFileSync(path.join(dist, 'app', 'sw.js'), WORKER);
    srv = await startApp({ DIST_DIR: dist });
  });
  after(async () => {
    await srv.close();
    fs.rmSync(dist, { recursive: true, force: true });
  });

  test('the worker is served next to the editor and asked for again at every visit', async () => {
    const r = await srv.raw({ path: '/app/sw.js' });
    assert.equal(r.status, 200);
    assert.equal(r.body.toString('utf8'), WORKER);
    assert.equal(r.headers['content-type'], 'text/javascript; charset=utf-8');
    // A worker kept by the browser's own cache would hold every visitor on an old build.
    assert.equal(r.headers['cache-control'], 'no-cache');
    // Nothing lets it control more than its own directory.
    assert.equal(r.headers['service-worker-allowed'], undefined);
    assert.equal((await srv.raw({ path: '/sw.js' })).status, 404);
  });

  test('the page is told that the offline copy is on', async () => {
    const html = (await srv.raw({ path: '/app/' })).body.toString('utf8');
    const config = JSON.parse(/id="pe-config">([\s\S]*?)<\/script>/.exec(html)[1]);
    assert.equal(config.offlineApp, true);
  });
});

describe('OFFLINE_APP=0', () => {
  let srv;
  let dist;
  before(async () => {
    dist = fakeDist();
    fs.writeFileSync(path.join(dist, 'app', 'sw.js'), '/* built worker */');
    srv = await startApp({ DIST_DIR: dist, OFFLINE_APP: '0' });
  });
  after(async () => {
    await srv.close();
    fs.rmSync(dist, { recursive: true, force: true });
  });

  test('the page registers nothing', async () => {
    const html = (await srv.raw({ path: '/app/' })).body.toString('utf8');
    assert.equal(JSON.parse(/id="pe-config">([\s\S]*?)<\/script>/.exec(html)[1]).offlineApp, false);
  });

  test('a browser that still has the worker gets one that deletes its copies and takes itself out', async () => {
    const r = await srv.raw({ path: '/app/sw.js' });
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.equal(r.headers['cache-control'], 'no-cache');
    const code = r.body.toString('utf8');
    assert.equal(code.includes('built worker'), false);
    // Run it in a browser that has the copies of two builds and a cache of something else.
    const stores = new Map([
      ['pdfedit-shell-aaaa', {}],
      ['pdfedit-assets-aaaa', {}],
      ['pdfedit-shell-bbbb', {}],
      ['other-library-v1', {}],
    ]);
    const env = runWorker(code, { caches: stores });
    await env.lifecycle('install');
    assert.equal(env.skippedWaiting, 1, 'it does not wait for the windows to close');
    await env.lifecycle('activate');
    assert.deepEqual([...stores.keys()], ['other-library-v1']);
    assert.equal(env.unregistered, 1);
    assert.deepEqual(env.fetched, [], 'and it answers nothing');
  });
});
