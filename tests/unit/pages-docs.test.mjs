// docs/ is what GitHub Pages serves (README, section "GitHub Pages"): one
// whole export of the free edition for the address of this repository. A copy
// that lost a file, mixes two exports or was made for another address leaves
// visitors with a page that does not start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs');
const BASE = '/web-pdf-edit/';
const read = (name) => fs.readFileSync(path.join(DOCS, name), 'utf8');
const exists = (address) => fs.existsSync(path.join(DOCS, address.slice(BASE.length)));

test('docs/ is one whole export of the free edition for the address of this repository', () => {
  // Without it GitHub runs the files through Jekyll.
  assert.ok(fs.existsSync(path.join(DOCS, '.nojekyll')));
  for (const page of ['index.html', '404.html', 'app/index.html']) assert.match(read(page), /<meta name="robots" content="noindex, nofollow"/, page);

  const editor = read('app/index.html');
  const named = [...editor.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]);
  assert.ok(named.some((a) => /\/assets\/app-[^/]+\.js$/.test(a)), 'the page names the bundle of the editor');
  for (const address of named) assert.ok(address.startsWith(BASE) && exists(address), `named by the page: ${address}`);

  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, `${BASE}app/`);
  for (const { src } of manifest.icons) assert.ok(src.startsWith(BASE) && exists(src), `icon: ${src}`);

  const kept = [...new Set(read('app/sw.js').match(/(?:assets|app\/worker)\/[A-Za-z0-9._/-]+\.[a-z0-9]+/g))];
  assert.ok(kept.length > 5, 'the worker lists the files the editor starts with');
  for (const file of kept) assert.ok(fs.existsSync(path.join(DOCS, file)), `kept by the worker: ${file}`);
  const bundles = fs.readdirSync(path.join(DOCS, 'assets')).filter((n) => /^app-[^/]+\.js$/.test(n));
  assert.equal(bundles.length, 1, `files of one export only: ${bundles.join(', ')}`);
});

test('docs/ holds no part of the paid edition and no build notes', () => {
  for (const name of ['admin', 'pay', 'build.json', 'bang-gia']) assert.ok(!fs.existsSync(path.join(DOCS, name)), name);
  assert.ok(read(`assets/${fs.readdirSync(path.join(DOCS, 'assets')).find((n) => /^app-[^/]+\.js$/.test(n))}`).includes('The free edition has no server'));
});
