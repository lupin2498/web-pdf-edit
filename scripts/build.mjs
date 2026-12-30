// Builds the site into dist/: bundles the editor, the landing-page script and
// the admin page with esbuild, copies the pdf.js runtime files and fonts and
// generates every HTML page.
//
//   node scripts/build.mjs          production build (minified, pre-compressed)
//   node scripts/build.mjs --dev    readable bundles with inline source maps
//
// The free edition, for hosting without a server (see scripts/export-static.mjs,
// which calls this and finishes the pages):
//
//   node scripts/build.mjs --free --base=/name/ --out=<directory>
//
// --free   nothing is counted or sold: the editor never asks a server, and
//          only the editor page is built (no site, payment or admin pages)
// --base   path of the site below the root of its host (free edition only)
// --out    where to write (default: dist)
import crypto from 'node:crypto';
import { build, transform } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { outDirProblem } from './out-dir.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const option = (name) => {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  return arg ? arg.slice(name.length + 3) : null;
};
const outdir = option('out') ? path.resolve(option('out')) : path.join(root, 'dist');
const dev = process.argv.includes('--dev');
const free = process.argv.includes('--free');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const pdfjsPkg = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'pdfjs-dist', 'package.json'), 'utf8'));

// The site is served from the root of its domain (see server/). Only the
// free edition, which has no server, may live below it (a project site of
// GitHub Pages is https://<user>.github.io/<name>/).
const base = option('base') || '/';
if (!/^\/([A-Za-z0-9._~-]+\/)*$/.test(base)) throw new Error(`--base must look like /name/ (got "${base}")`);
if (base !== '/' && !free) throw new Error('--base is for the free edition only (--free): the pages of the site and the server expect the root of the domain');
// The directory is emptied before anything is written (scripts/out-dir.mjs
// says what may be lost): dist/ for the build of the server, and for --out a
// directory outside the project that is new, empty or holds an earlier build.
const problem = outDirProblem({ root, outdir, free });
if (problem) {
  throw new Error(
    {
      dist: '--free needs --out=<directory>: dist is the build the server serves, and the free edition counts no pages (see scripts/export-static.mjs)',
      project: `--out: ${outdir} is the project directory, in it or around it; name a directory outside the project`,
      file: `--out: ${outdir} is not a directory`,
      checkout: `--out: ${outdir} is a git checkout; build into an empty directory and copy the files`,
      'other-files': `--out: ${outdir} holds files that are not an earlier build; name a new or an empty directory`,
    }[problem],
  );
}

// Oldest browsers the site supports. esbuild lowers syntax for them; it adds
// no APIs (see tests/e2e/20-browser-support.test.mjs).
export const TARGETS = ['chrome100', 'edge100', 'firefox100', 'safari15.4'];

const started = Date.now();
fs.rmSync(outdir, { recursive: true, force: true });
fs.mkdirSync(path.join(outdir, 'assets'), { recursive: true });

// ---------------------------------------------------------------- pdf.js runtime
// The legacy build carries the polyfills needed by browsers that are a few
// years old; it is used for the display layer and the worker alike.
const pdfjsRoot = path.join(root, 'node_modules', 'pdfjs-dist');
const pdfjsDir = `assets/pdfjs-${pdfjsPkg.version}`;
fs.mkdirSync(path.join(outdir, pdfjsDir), { recursive: true });
// The worker is not part of a bundle, so esbuild never saw it: as shipped by
// pdf.js it has a class static block, which Safari before 16.4 cannot parse
// (no PDF would open there at all). It is lowered to the same targets as the
// editor.
const workerSource = fs.readFileSync(path.join(pdfjsRoot, 'legacy', 'build', 'pdf.worker.min.mjs'), 'utf8');
const worker = await transform(workerSource, { target: TARGETS, format: 'esm', minify: !dev, legalComments: 'none' });
// The scripts that run as workers live below the page of the editor: a
// service worker looks after a worker by the address of its script, like after
// a page. With the scripts under /assets/ whatever they fetched themselves
// (decoders of scanned pictures, fonts, the text recogniser) was never kept,
// and without a connection a scanned page was blank. They are served as
// "never changes" for a year, so their names carry their content.
const workerDir = 'app/worker';
fs.mkdirSync(path.join(outdir, workerDir), { recursive: true });
const writeWorker = (name, ext, code) => {
  const file = `${workerDir}/${name}-${crypto.createHash('sha256').update(code).digest('hex').slice(0, 8)}.${ext}`;
  fs.writeFileSync(path.join(outdir, file), code);
  return file;
};
const pdfWorker = writeWorker('pdf', 'mjs', worker.code);
// (copied from the pdf.js release as they are)
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const src = path.join(pdfjsRoot, dir);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(outdir, pdfjsDir, dir), { recursive: true });
}

// ---------------------------------------------------------------- text recogniser
// Reads the text of scanned pages (src/renderer/js/scan/). Its files are
// fetched when a scanned page is edited for the first time and kept by the
// service worker from then on; they are not part of what the editor needs to
// start. The engine comes in two builds: the faster one needs WebAssembly
// with SIMD, which Safari has only since 16.4. The trained data is described
// in src/assets/ocr/README.md.
const ocrRoot = path.join(root, 'node_modules', 'tesseract.js-core');
const ocrWorker = await build({
  entryPoints: [path.join(root, 'src', 'renderer', 'js', 'scan', 'ocr-worker.js')],
  bundle: true,
  write: false,
  format: 'iife',
  target: TARGETS,
  minify: !dev,
  legalComments: 'none',
  logLevel: 'warning',
});
const ocrWorkerFile = writeWorker('ocr', 'js', Buffer.from(ocrWorker.outputFiles[0].contents));
const ocrFiles = { 'vie.traineddata': fs.readFileSync(path.join(root, 'src', 'assets', 'ocr', 'vie.traineddata')) };
for (const [name, core] of Object.entries({ core: 'tesseract-core-lstm', 'core-simd': 'tesseract-core-simd-lstm' })) {
  // A classic script that leaves the global TesseractCore behind: no
  // `format`, so that esbuild keeps that name.
  const glue = await transform(fs.readFileSync(path.join(ocrRoot, `${core}.js`), 'utf8'), { target: TARGETS, minify: !dev, legalComments: 'none' });
  ocrFiles[`${name}.js`] = Buffer.from(glue.code);
  ocrFiles[`${name}.wasm`] = fs.readFileSync(path.join(ocrRoot, `${core}.wasm`));
}
// (Apache-2.0, for the engine and for the trained data)
ocrFiles['LICENSE.txt'] = fs.readFileSync(path.join(ocrRoot, 'LICENSE'));
// Served as "never changes", like the pdf.js files: the directory is named
// after the content of all of them.
const ocrHash = crypto.createHash('sha256');
for (const [name, data] of Object.entries(ocrFiles)) ocrHash.update(name).update(data);
const ocrDir = `assets/ocr-${ocrHash.digest('hex').slice(0, 8)}`;
fs.mkdirSync(path.join(outdir, ocrDir), { recursive: true });
for (const [name, data] of Object.entries(ocrFiles)) fs.writeFileSync(path.join(outdir, ocrDir, name), data);
const ocrUrl = (name) => `${base}${ocrDir}/${name}`;

// ---------------------------------------------------------------- static assets
fs.cpSync(path.join(root, 'src', 'assets', 'fonts'), path.join(outdir, 'assets', 'fonts'), { recursive: true });
const publicDir = path.join(root, 'src', 'public');
if (fs.existsSync(publicDir)) fs.cpSync(publicDir, outdir, { recursive: true });

// ---------------------------------------------------------------- bundles
const entryPoints = {
  app: path.join(root, 'src', 'renderer', 'js', 'main.js'),
  'app-styles': path.join(root, 'src', 'web', 'editor.css'),
  // A classic script run in <head> before the first paint (no imports).
  theme: path.join(root, 'src', 'site', 'theme.js'),
  // The free edition is the editor alone.
  ...(free
    ? {}
    : {
        site: path.join(root, 'src', 'site', 'site.js'),
        'site-styles': path.join(root, 'src', 'site', 'site.css'),
        admin: path.join(root, 'src', 'site', 'admin.js'),
        pay: path.join(root, 'src', 'site', 'pay.js'),
      }),
};

const result = await build({
  entryPoints,
  bundle: true,
  outdir,
  entryNames: 'assets/[name]-[hash]',
  chunkNames: 'assets/chunk-[hash]',
  assetNames: 'assets/[name]-[hash]',
  publicPath: base,
  format: 'esm',
  splitting: true,
  target: TARGETS,
  sourcemap: dev ? 'inline' : false,
  minify: !dev,
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
  loader: { '.svg': 'text', '.woff2': 'file', '.woff': 'file', '.png': 'file', '.jpg': 'file' },
  define: {
    'process.env.NODE_ENV': dev ? '"development"' : '"production"',
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BASE__: JSON.stringify(base),
    // false: the code of the free edition is not in the bundle at all (src/web/config.js).
    __FREE_EDITION__: JSON.stringify(free),
    __PDFJS_BASE__: JSON.stringify(`${base}${pdfjsDir}/`),
    __PDFJS_WORKER__: JSON.stringify(`${base}${pdfWorker}`),
    __FONT_BASE__: JSON.stringify(`${base}assets/fonts/`),
    // (strings only: esbuild makes a module of an object, and theme.js, a
    // classic script, would import it)
    __OCR_BASE__: JSON.stringify(ocrUrl('')),
    __OCR_WORKER__: JSON.stringify(`${base}${ocrWorkerFile}`),
  },
  platform: 'browser',
  mainFields: ['browser', 'module', 'main'],
});

// entry name -> { js, css } URL paths (without the base prefix).
const manifest = {};
for (const [outFile, info] of Object.entries(result.metafile.outputs)) {
  if (!info.entryPoint) continue;
  const rel = path.relative(outdir, path.join(root, outFile)).split(path.sep).join('/');
  const name = Object.keys(entryPoints).find((k) => path.resolve(entryPoints[k]) === path.resolve(root, info.entryPoint));
  if (!name) continue;
  manifest[name] = manifest[name] || {};
  if (rel.endsWith('.css')) manifest[name].css = rel;
  else manifest[name].js = rel;
  if (info.cssBundle) manifest[name].css = path.relative(outdir, path.join(root, info.cssBundle)).split(path.sep).join('/');
}
// CSS-only entry points leave an empty JS stub behind.
for (const name of Object.keys(manifest)) {
  if (name.endsWith('-styles') && manifest[name].js) {
    fs.rmSync(path.join(outdir, manifest[name].js), { force: true });
    delete manifest[name].js;
  }
}

// ---------------------------------------------------------------- pages
const { buildSite } = await import('../src/site/build-site.mjs');
const pages = await buildSite({ root, outdir, base, manifest, version: pkg.version, dev, free });

// ---------------------------------------------------------------- service worker
// The installed app starts without a connection from what its service worker
// keeps at install: the editor page, the scripts it loads (also the ones it
// loads later), its style sheet with the interface fonts, the pdf.js worker,
// and the decoders of the pictures scanners make (without them such a page is
// blank). Everything else under /assets/ is kept when it is first used.
const relOut = (file) => path.relative(outdir, path.join(root, file)).split(path.sep).join('/');
const outputOf = new Map(Object.entries(result.metafile.outputs).map(([file, info]) => [relOut(file), info]));
const shell = new Set();
const addScript = (rel) => {
  if (shell.has(rel)) return;
  shell.add(rel);
  for (const imp of outputOf.get(rel)?.imports || []) if (!imp.external && imp.path.endsWith('.js')) addScript(relOut(imp.path));
};
addScript(manifest.app.js);
shell.add(manifest.theme.js);
shell.add(manifest['app-styles'].css);
for (const m of fs.readFileSync(path.join(outdir, manifest['app-styles'].css), 'utf8').matchAll(/url\(\s*["']?([^"')]+\.woff2)["']?\s*\)/g)) {
  if (!m[1].startsWith(base)) throw new Error(`Service worker: font ${m[1]} is not under ${base}`);
  shell.add(m[1].slice(base.length));
}
shell.add(pdfWorker);
for (const decoder of ['jbig2', 'openjpeg', 'qcms_bg']) shell.add(`${pdfjsDir}/wasm/${decoder}.wasm`);
for (const rel of shell) if (!fs.existsSync(path.join(outdir, rel))) throw new Error(`Service worker: ${rel} is not in the build`);
const precache = [...shell].sort().map((rel) => `${base}${rel}`);
// The name of the caches: another build, another name (the files carry their
// content in their names; the page does not, so its text counts too).
const swBuild = crypto
  .createHash('sha256')
  .update(JSON.stringify(precache))
  .update(fs.readFileSync(path.join(outdir, 'app', 'index.html')))
  .digest('hex')
  .slice(0, 12);
// Next to the editor page: a service worker controls nothing above its own directory.
await build({
  entryPoints: [path.join(root, 'src', 'web', 'sw.js')],
  bundle: true,
  outfile: path.join(outdir, 'app', 'sw.js'),
  format: 'iife',
  target: TARGETS,
  minify: !dev,
  legalComments: 'none',
  logLevel: 'warning',
  define: {
    __SW_BUILD__: JSON.stringify(swBuild),
    __SW_PRECACHE__: JSON.stringify(precache),
    __SW_APP_JS__: JSON.stringify(`${base}${manifest.app.js}`),
  },
});

fs.writeFileSync(
  path.join(outdir, 'build.json'),
  JSON.stringify({ version: pkg.version, base, free, builtAt: new Date().toISOString(), manifest, pages, sw: { build: swBuild, precache } }, null, 2),
);

// ---------------------------------------------------------------- pre-compression
// Text assets are compressed once here; the server picks .br / .gz by the
// Accept-Encoding header. HTML is compressed by the server after templating.
let compressed = 0;
// (a static host compresses on its own: the copies would only take room there)
if (!dev && !free) {
  const exts = new Set(['.js', '.mjs', '.css', '.svg', '.json', '.webmanifest', '.txt', '.xml', '.ttf', '.wasm', '.bcmap', '.traineddata']);
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (exts.has(path.extname(e.name)) && e.name !== 'build.json' && fs.statSync(p).size >= 1024) files.push(p);
    }
  };
  walk(outdir);
  // (several at a time, the biggest first: Node compresses on its own threads)
  files.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
  const brotli = promisify(zlib.brotliCompress);
  const gzip = promisify(zlib.gzip);
  const next = async () => {
    for (let p = files.shift(); p; p = files.shift()) {
      const data = fs.readFileSync(p);
      const br = await brotli(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
      if (br.length >= data.length * 0.92) continue;
      fs.writeFileSync(`${p}.br`, br);
      fs.writeFileSync(`${p}.gz`, await gzip(data, { level: 9 }));
      compressed++;
    }
  };
  await Promise.all([next(), next(), next(), next()]);
}

const size = (rel) => (rel && fs.existsSync(path.join(outdir, rel)) ? `${(fs.statSync(path.join(outdir, rel)).size / 1024).toFixed(0)} KB` : '-');
console.log(`Built ${pages.length} pages in ${((Date.now() - started) / 1000).toFixed(1)}s (base ${base}${free ? ', free edition' : ''}${dev ? ', dev' : `, ${compressed} files pre-compressed`})`);
console.log(`  editor: ${size(manifest.app?.js)} js, ${size(manifest['app-styles']?.css)} css · site: ${size(manifest.site?.js)} js, ${size(manifest['site-styles']?.css)} css`);
