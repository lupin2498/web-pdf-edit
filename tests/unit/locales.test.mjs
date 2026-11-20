// Both languages carry every string, with the same placeholders, and every
// string the code asks for exists (a missing one would show its key).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import vi from '../../src/renderer/js/locales/vi.js';
import en from '../../src/renderer/js/locales/en.js';
import { vi as webVi, en as webEn } from '../../src/web/locales.js';

const VI = { ...vi, ...webVi };
const EN = { ...en, ...webEn };
const params = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function sources(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.(js|mjs)$/.test(e.name) && !/locales/.test(p)) out.push(p);
  }
  return out;
}

test('Vietnamese and English have the same strings', () => {
  assert.deepEqual(Object.keys(VI).filter((k) => !(k in EN)), [], 'only in Vietnamese');
  assert.deepEqual(Object.keys(EN).filter((k) => !(k in VI)), [], 'only in English');
  for (const dict of [vi, en, webVi, webEn]) for (const [k, v] of Object.entries(dict)) assert.ok(typeof v === 'string' && v.trim(), `empty string: ${k}`);
});

test('a string has the same placeholders in both languages', () => {
  const different = Object.keys(VI).filter((k) => k in EN && JSON.stringify(params(VI[k])) !== JSON.stringify(params(EN[k])));
  assert.deepEqual(different, []);
});

test('every string the editor asks for exists', () => {
  const missing = new Set();
  const dynamic = new Set();
  for (const file of [...sources(path.join(ROOT, 'src', 'renderer', 'js')), ...sources(path.join(ROOT, 'src', 'web'))]) {
    const code = fs.readFileSync(file, 'utf8');
    // t('key'...) with a literal key.
    for (const m of code.matchAll(/\bt\(\s*'([^'\n]+)'/g)) if (!(m[1] in VI)) missing.add(`${m[1]} (${path.relative(ROOT, file)})`);
    // t(cond ? 'a' : 'b'...)
    for (const m of code.matchAll(/\bt\(\s*[^'`,()]+\?\s*'([^'\n]+)'\s*:\s*'([^'\n]+)'/g)) for (const k of [m[1], m[2]]) if (!(k in VI)) missing.add(`${k} (${path.relative(ROOT, file)})`);
    // t(`prefix.${x}`): every key with that prefix must exist in both languages (checked above); the prefix itself must be used.
    for (const m of code.matchAll(/\bt\(\s*`([^`$\n]+)\$\{/g)) dynamic.add(m[1]);
  }
  assert.deepEqual([...missing], []);
  for (const prefix of dynamic) assert.ok(Object.keys(VI).some((k) => k.startsWith(prefix)), `no string starts with "${prefix}"`);
});

test('keys built at run time are complete', () => {
  // Payment methods, order states and error codes named by the server.
  for (const p of ['bank', 'paypal', 'test']) for (const k of [`pay.${p}`, `pay.${p}Desc`]) assert.ok(k in VI && k in EN, k);
  for (const s of ['pending', 'paid', 'expired', 'cancelled']) assert.ok(`order.${s}` in VI && `order.${s}` in EN, s);
  for (const code of ['rate_limited', 'server_error', 'provider_error', 'provider_unavailable', 'unknown_pack', 'fileGone', 'imageUnsupported']) assert.ok(`error.${code}` in VI && `error.${code}` in EN, code);
});

test('the public pages have the same content structure in both languages', async () => {
  const content = await import('../../src/site/content.mjs');
  const shape = (v, p, out) => {
    if (Array.isArray(v)) {
      out.push(`${p}[${v.length}]`);
      v.forEach((x, i) => shape(x, `${p}[${i}]`, out));
    } else if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) shape(v[k], `${p}.${k}`, out);
    } else {
      out.push(`${p}:${typeof v}`);
      if (typeof v === 'string') assert.ok(v.trim(), `empty text at ${p}`);
    }
    return out;
  };
  let pairs = 0;
  const walk = (v, p) => {
    if (!v || typeof v !== 'object') return;
    if (!Array.isArray(v) && 'vi' in v && 'en' in v) {
      pairs++;
      const a = shape(v.vi, '', []);
      const b = shape(v.en, '', []);
      assert.deepEqual(a.filter((x) => !b.includes(x)), [], `${p}: only in Vietnamese`);
      assert.deepEqual(b.filter((x) => !a.includes(x)), [], `${p}: only in English`);
      return;
    }
    for (const k of Object.keys(v)) walk(v[k], `${p}.${k}`);
  };
  for (const name of ['T', 'TOOL_TEXT', 'LEGAL', 'PAGES']) walk(content[name], name);
  assert.ok(pairs >= 14, `language pairs compared: ${pairs}`);
});
