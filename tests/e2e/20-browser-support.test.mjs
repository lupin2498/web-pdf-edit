// What is shipped must run in the oldest browsers the build is made for
// (scripts/build.mjs: Chrome 100, Firefox 100, Safari 15.4). esbuild lowers
// the syntax of what it bundles and adds no APIs, so three things are checked
// on the built site:
//
//   1. every script served to a browser is at the syntax level of the targets
//      (also files that are copied, not bundled, like the pdf.js worker);
//   2. the site's own code uses no API that a target browser lacks;
//   3. such APIs and CSS features inside bundled libraries and style sheets
//      are on a reviewed list, so that a new one (a library upgrade, a new
//      style) fails here instead of in somebody's old phone.
//
// No browser is needed; the test reads dist/ and src/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const TARGETS = JSON.parse(/export const TARGETS = (\[[^\]]+\]);/.exec(fs.readFileSync(path.join(ROOT, 'scripts', 'build.mjs'), 'utf8'))[1].replace(/'/g, '"'));
const version = (name) => Number(TARGETS.find((t) => t.startsWith(name)).slice(name.length));
const OLDEST = { chrome: version('chrome'), firefox: version('firefox'), safari: version('safari') };

// [feature, pattern, first Chrome, first Firefox, first Safari] (Infinity: not supported).
const JS = [
  ['Array findLast / findLastIndex', /\.findLast(?:Index)?\(/g, 97, 104, 15.4],
  ['Array toSorted / toReversed / toSpliced', /\.to(?:Sorted|Reversed|Spliced)\(/g, 110, 115, 16],
  ['Array with()', /\.with\(\s*-?\d/g, 110, 115, 16],
  ['Object.groupBy / Map.groupBy', /\b(?:Object|Map)\.groupBy\b/g, 117, 119, 17.4],
  ['Promise.withResolvers', /Promise\.withResolvers/g, 119, 121, 17.4],
  ['Array.fromAsync', /Array\.fromAsync/g, 121, 115, 16.4],
  ['AbortSignal.timeout', /AbortSignal\.timeout/g, 103, 100, 16],
  ['AbortSignal.any', /AbortSignal\.any/g, 116, 124, 17.4],
  ['OffscreenCanvas', /\bOffscreenCanvas\b/g, 69, 105, 16.4],
  ['canvas roundRect', /\.roundRect\(/g, 99, 112, 16],
  ['canvas filter', /\.filter\s*=\s*["'`](?:blur|grayscale|brightness|contrast|none)/g, 52, 49, 18],
  ['canvas reset()', /(?:ctx|context)\.reset\(\)/g, 99, 113, 17.2],
  ['canvas letterSpacing / wordSpacing', /(?:ctx|context)\.(?:letterSpacing|wordSpacing)\s*=/g, 99, 115, 17],
  ['createConicGradient', /createConicGradient/g, 99, 112, 16.1],
  ['requestIdleCallback', /\brequestIdleCallback\b/g, 47, 55, Infinity],
  ['scrollIntoViewIfNeeded', /scrollIntoViewIfNeeded/g, 15, Infinity, 3],
  ['inert', /\.inert\b|["']inert["']/g, 102, 112, 15.5],
  ['Intl.Segmenter', /Intl\.Segmenter/g, 87, 125, 14.1],
  ['Intl.DurationFormat', /Intl\.DurationFormat/g, 129, 136, 16.4],
  ['ClipboardItem', /\bClipboardItem\b/g, 76, 127, 13.1],
  ['clipboard.read / write', /clipboard\.(?:read|write)\(/g, 76, 127, 13.1],
  ['CompressionStream / DecompressionStream', /\b(?:De)?[Cc]ompressionStream\b/g, 80, 113, 16.4],
  ['Element.checkVisibility', /\.checkVisibility\(/g, 105, 106, 17.4],
  ['showPicker', /\.showPicker\(/g, 99, 101, 16],
  ['File System Access pickers', /show(?:Save|Open)FilePicker|showDirectoryPicker/g, 86, Infinity, Infinity],
  ['navigator.userAgentData', /userAgentData/g, 90, Infinity, Infinity],
  ['String isWellFormed / toWellFormed', /\.(?:is|to)WellFormed\(/g, 111, 119, 16.4],
  ['URL.canParse', /URL\.canParse/g, 120, 115, 17],
  ['Response.json()', /Response\.json\(/g, 105, 115, 17],
  ['getCoalescedEvents', /getCoalescedEvents/g, 58, 59, Infinity],
  ['startViewTransition', /startViewTransition/g, 111, Infinity, 18],
  ['screen.orientation', /screen\.orientation/g, 38, 43, 16.4],
  ['queryLocalFonts', /queryLocalFonts/g, 103, Infinity, Infinity],
  ['EyeDropper', /\bEyeDropper\b/g, 95, Infinity, Infinity],
  ['navigator.storage', /navigator\.storage\b/g, 55, 57, 17],
  ['navigator.share', /navigator\.(?:share|canShare)\b/g, 89, Infinity, 12.1],
  ['Set union / intersection / difference...', /\.(?:union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/g, 122, 127, 17],
  ['Uint8Array base64 / hex', /\.(?:toBase64|fromBase64|toHex|fromHex)\(/g, 140, 133, 18.2],
  ['Iterator helpers', /Iterator\.from|\.(?:values|entries|keys)\(\)\.(?:map|filter|take|drop|toArray)\(/g, 122, 131, 18.4],
  ['RegExp lookbehind', /\(\?<[=!]/g, 62, 78, 16.4],
  ['popover', /showPopover|togglePopover|popoverTargetElement/g, 114, 125, 17],
  ['ImageDecoder / VideoFrame', /\b(?:ImageDecoder|VideoFrame|VideoEncoder)\b/g, 94, 130, 16.4],
  ['Float16Array', /Float16Array/g, 135, 129, 18.2],
  ['Error.captureStackTrace', /Error\.captureStackTrace/g, 3, 138, 17.2],
  ['ResizeObserver devicePixelContentBoxSize', /devicePixelContentBoxSize/g, 84, 93, Infinity],
];

const CSS = [
  [':has()', /:has\(/g, 105, 121, 15.4],
  ['color-mix()', /color-mix\(/g, 111, 113, 16.2],
  ['@container', /@container\b/g, 105, 110, 16],
  ['dynamic viewport units', /\d(?:dvh|svh|lvh|dvw|svw|lvw)\b/g, 108, 101, 15.4],
  ['translate / rotate / scale properties', /(?:^|[;{\s])(?:translate|rotate|scale)\s*:/g, 104, 72, 14.1],
  ['@property', /@property\b/g, 85, 128, 16.4],
  ['oklch / oklab / lch / lab / color()', /\b(?:oklch|oklab|lch|lab|color)\(/g, 111, 113, 15],
  ['subgrid', /\bsubgrid\b/g, 117, 71, 16],
  ['light-dark()', /light-dark\(/g, 123, 120, 17.5],
  ['@starting-style', /@starting-style/g, 117, 129, 17.5],
  ['text-wrap', /text-wrap\s*:/g, 114, 121, 17.4],
  ['nesting', /(?:^|[{};])\s*&/g, 112, 117, 16.5],
  ['backdrop-filter', /(?:^|[;{\s])backdrop-filter\s*:/g, 76, 103, 18],
  ['scrollbar-gutter', /scrollbar-gutter/g, 94, 97, 18.2],
  ['overscroll-behavior', /overscroll-behavior/g, 63, 59, 16],
  ['content-visibility', /content-visibility/g, 85, 125, 18],
  ['media range syntax', /@media[^{]*\(\s*(?:width|height)\s*[<>]=?/g, 104, 63, 16.4],
  [':user-valid / :user-invalid', /:user-(?:in)?valid/g, 119, 88, 16.5],
  ['anchor positioning', /anchor-name|position-anchor|anchor\(/g, 125, Infinity, 26],
  ['field-sizing', /field-sizing/g, 123, Infinity, Infinity],
  ['@scope', /@scope\b/g, 118, 128, 17.4],
  ['mask (unprefixed)', /(?:^|[;{\s])mask(?:-image|-size|-position|-repeat)?\s*:/g, 120, 53, 15.4],
  ['user-select (unprefixed)', /(?:^|[;{\s])user-select\s*:/g, 54, 69, Infinity],
];

const missing = ([, , c, f, s]) => [c > OLDEST.chrome ? `Chrome < ${c}` : '', f > OLDEST.firefox ? `Firefox < ${f}` : '', s > OLDEST.safari ? `Safari < ${s}` : ''].filter(Boolean);

/** Features of `rules` that `text` uses and a target browser lacks: [[feature, where missing, sample]]. */
function beyondTargets(text, rules) {
  const out = [];
  for (const rule of rules) {
    const lacks = missing(rule);
    if (!lacks.length) continue;
    rule[1].lastIndex = 0;
    const m = rule[1].exec(text);
    if (m) out.push([rule[0], lacks.join(', '), text.slice(Math.max(0, m.index - 60), m.index + 80).replace(/\s+/g, ' ')]);
  }
  return out;
}

function files(dir, re, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, re, out);
    else if (re.test(e.name)) out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

test('every script served to browsers is at the syntax level of the build targets', async () => {
  assert.ok(fs.existsSync(path.join(DIST, 'build.json')), 'run "npm run build" first');
  const scripts = files(DIST, /\.(js|mjs)$/);
  assert.ok(scripts.length >= 8, `scripts found: ${scripts.length}`);
  for (const name of [/worker\/pdf-[0-9a-f]{8}\.mjs$/, /worker\/ocr-[0-9a-f]{8}\.js$/, /core-simd\.js$/]) assert.ok(scripts.some((f) => name.test(f)), `${name} is one of them`);
  const newer = [];
  for (const file of scripts) {
    const code = fs.readFileSync(file, 'utf8');
    const format = /\bimport\.meta\b|(?:^|[;}\s])(?:import|export)[\s{*]/.test(code) ? 'esm' : undefined;
    // Lowered to the targets and not lowered at all: the same text when the
    // file has nothing newer than the targets allow.
    const [kept, lowered] = await Promise.all([transform(code, { target: 'esnext', format, minifyWhitespace: true }), transform(code, { target: TARGETS, format, minifyWhitespace: true })]);
    if (kept.code !== lowered.code) {
      let i = 0;
      while (i < kept.code.length && kept.code[i] === lowered.code[i]) i++;
      newer.push(`${rel(file)}: …${kept.code.slice(Math.max(0, i - 50), i + 70)}…`);
    }
  }
  assert.deepEqual(newer, [], 'syntax that an old target browser cannot parse');
});

// Places in the site's own code where a newer API is named on purpose.
const OWN_REVIEWED = [
  ['OffscreenCanvas', /^src\/(renderer\/js\/doc\/image-tools\.js|core\/convert\/(index|png)\.js)$/, 'only behind typeof checks; createCanvas() falls back to a <canvas> element'],
  ['Set union / intersection / difference...', /^src\/core\/convert\/lattice\.js$/, 'uf.union() is the union-find structure of that file, not Set.prototype.union'],
];

test('the code of the site uses no API that a target browser lacks', () => {
  const found = [];
  for (const file of files(path.join(ROOT, 'src'), /\.(js|mjs)$/)) {
    const name = rel(file);
    for (const [feature, lacks, sample] of beyondTargets(fs.readFileSync(file, 'utf8'), JS)) {
      if (OWN_REVIEWED.some(([f, where]) => f === feature && where.test(name))) continue;
      found.push(`${name}: ${feature} (${lacks}) …${sample}…`);
    }
  }
  assert.deepEqual(found, []);
});

// Newer APIs named inside bundled libraries, each looked at once: why it does no harm.
const LIBRARIES_REVIEWED = {
  'Array findLast / findLastIndex': 'pdf.js, file name from a URL: only reached when URLSearchParams.size exists (Firefox 112+)',
  'Array with()': 'core-js polyfill inside the pdf.js legacy build (feature test)',
  'Promise.withResolvers': 'polyfilled by the pdf.js legacy build (core-js) before use',
  'AbortSignal.any': 'pdf.js annotation editor and its touch manager; the editor of this site does not create them',
  OffscreenCanvas: 'pdf.js asks typeof OffscreenCanvas first',
  'CompressionStream / DecompressionStream': 'pdf.js: inside try/catch with the JavaScript inflate as fallback (worker); signature compression of the unused annotation editor',
  getCoalescedEvents: 'pdf.js: called with ?.()',
  'Set union / intersection / difference...': 'core-js polyfill inside the pdf.js legacy build',
  'Uint8Array base64 / hex': 'core-js polyfill inside the pdf.js legacy build',
  'Iterator helpers': 'polyfilled by the pdf.js legacy build (core-js: filter, map, toArray... on Iterator.prototype) before use',
  'ImageDecoder / VideoFrame': 'pdf.js asks typeof ImageDecoder first',
  Float16Array: 'pdf.js asks typeof Float16Array first',
  'Error.captureStackTrace': 'fflate: only called when it exists',
  'canvas filter': 'pdf.js: an unsupported filter is ignored by the canvas (soft masks are then drawn without it)',
};

test('newer APIs inside the bundled libraries are all on the reviewed list', () => {
  const build = JSON.parse(fs.readFileSync(path.join(DIST, 'build.json'), 'utf8'));
  // The editor, the worker of pdf.js, the worker of the text recogniser and its engine (two builds).
  const bundles = [path.join(DIST, build.manifest.app.js), ...files(path.join(DIST, 'app', 'worker'), /\.m?js$/), ...files(DIST, /^core(-simd)?\.js$/)];
  assert.equal(bundles.length, 5);
  const unknown = [];
  for (const file of bundles) {
    for (const [feature, lacks, sample] of beyondTargets(fs.readFileSync(file, 'utf8'), JS)) {
      if (!(feature in LIBRARIES_REVIEWED)) unknown.push(`${rel(file)}: ${feature} (${lacks}) …${sample}…`);
    }
  }
  assert.deepEqual(unknown, [], 'review each one (guarded? polyfilled? reachable?) and add it to LIBRARIES_REVIEWED with the reason');
  // The small bundles of the public pages, the admin page and the payment page carry no library: nothing newer at all.
  for (const name of ['site', 'admin', 'pay', 'theme']) {
    assert.deepEqual(beyondTargets(fs.readFileSync(path.join(DIST, build.manifest[name].js), 'utf8'), JS), [], name);
  }
});

// CSS a target browser ignores, each looked at once: what is lost there.
const CSS_REVIEWED = {
  ':has()': 'check marks of PDF form boxes without an appearance stream and pdf.js annotation details; the boxes still work (Firefox < 121, Chrome < 105)',
  'color-mix()': 'decoration only; what must stay visible has a plain colour outside @supports (tests/unit/css-fallbacks.test.mjs)',
  'dynamic viewport units': 'follows a 100vh declaration',
  'text-wrap': 'nicer line breaks only',
  'backdrop-filter': 'blur behind overlays and the header; the -webkit- form is there for Safari, without it the background is plain',
  'content-visibility': 'animation of the FAQ items only',
  'mask (unprefixed)': 'the -webkit- form stands next to it',
  'user-select (unprefixed)': 'the -webkit- form stands next to it (added by the build)',
};

test('CSS features newer than the targets are all on the reviewed list', () => {
  const unknown = [];
  const sheets = files(path.join(DIST, 'assets'), /\.css$/);
  assert.ok(sheets.length >= 2);
  for (const file of sheets) {
    const css = fs.readFileSync(file, 'utf8');
    for (const [feature, lacks, sample] of beyondTargets(css, CSS)) {
      if (!(feature in CSS_REVIEWED)) unknown.push(`${rel(file)}: ${feature} (${lacks}) …${sample}…`);
    }
    // Prefixed forms that Safari still needs are present where the plain ones are used.
    if (/(?:^|[;{\s])user-select\s*:/.test(css)) assert.ok(css.includes('-webkit-user-select'), `${rel(file)}: -webkit-user-select`);
    if (/(?:^|[;{\s])backdrop-filter\s*:\s*(?!none)/.test(css)) assert.ok(css.includes('-webkit-backdrop-filter'), `${rel(file)}: -webkit-backdrop-filter`);
    if (/(?:^|[;{\s])mask-image\s*:/.test(css)) assert.ok(css.includes('-webkit-mask-image'), `${rel(file)}: -webkit-mask-image`);
    // The viewport height has a plain fallback before the dynamic unit.
    for (const m of css.matchAll(/([a-z-]+):100dvh/g)) assert.ok(css.includes(`${m[1]}:100vh;${m[1]}:100dvh`), `${rel(file)}: ${m[1]}:100vh before 100dvh`);
  }
  assert.deepEqual(unknown, [], 'review each one (is anything unusable without it?) and add it to CSS_REVIEWED with what is lost');
});

test('a file served as "never changes" that the build makes itself carries its content in its name', async () => {
  // The server tells browsers to keep /assets/pdfjs-<version>/ for a year
  // without asking again. Its files are copied from the pdf.js release as
  // they are. The workers are made by the build, lowered for old browsers: a
  // worker that changes under the same address would stay stale in every
  // browser that had already fetched it (and old iPhones would keep the one
  // they cannot run).
  const dirs = fs.readdirSync(path.join(DIST, 'assets')).filter((d) => /^pdfjs-[\d.]+$/.test(d));
  assert.equal(dirs.length, 1, dirs.join(', '));
  const dir = path.join(DIST, 'assets', dirs[0]);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => /\.m?js$/.test(f)), []);
  const editor = files(path.join(DIST, 'assets'), /^app-[A-Z0-9]{8}\.js$/);
  assert.equal(editor.length, 1);
  const code = fs.readFileSync(editor[0], 'utf8');
  const crypto = await import('node:crypto');
  const workers = fs.readdirSync(path.join(DIST, 'app', 'worker')).filter((f) => !/\.(br|gz)$/.test(f)).sort();
  assert.deepEqual(workers.map((f) => f.replace(/[0-9a-f]{8}/, '#')), ['ocr-#.js', 'pdf-#.mjs']);
  for (const f of workers) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(DIST, 'app', 'worker', f))).digest('hex').slice(0, 8);
    assert.ok(f.includes(`-${hash}.`), f);
    // The editor asks for exactly that file.
    assert.ok(code.includes(`/app/worker/${f}`), `the editor bundle names ${f}`);
  }
  // The files of the text recogniser keep their names; their directory is
  // named after the content of all of them.
  const read = fs.readdirSync(path.join(DIST, 'assets')).filter((d) => /^ocr-/.test(d));
  assert.equal(read.length, 1, read.join(', '));
  const ocr = path.join(DIST, 'assets', read[0]);
  const all = crypto.createHash('sha256');
  for (const f of ['vie.traineddata', 'core.js', 'core.wasm', 'core-simd.js', 'core-simd.wasm', 'LICENSE.txt']) all.update(f).update(fs.readFileSync(path.join(ocr, f)));
  assert.equal(read[0], `ocr-${all.digest('hex').slice(0, 8)}`);
  assert.equal(fs.readdirSync(ocr).filter((f) => !/\.(br|gz)$/.test(f)).length, 6);
  assert.ok(code.includes(`assets/${read[0]}/`), 'the editor bundle names the directory');
  // The other scripts that are cached for good are named by esbuild after their content.
  for (const f of files(path.join(DIST, 'assets'), /\.(js|mjs)$/).filter((x) => !x.startsWith(dir) && !x.startsWith(ocr))) assert.match(path.basename(f), /-[A-Z0-9]{8}\.m?js$/, rel(f));
});
