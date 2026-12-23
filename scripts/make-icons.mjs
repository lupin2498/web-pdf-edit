// Draws the maskable icons of the installable app (src/public/icon-maskable-*.png)
// from the logo (src/public/favicon.svg). Run it again when the logo changes:
//
//   node scripts/make-icons.mjs
//
// A maskable icon fills its whole square with the background, and the drawing
// is scaled into the safe zone - a circle of 80 % of the width - so whatever
// shape an Android launcher cuts out, the sheet and the pen stay whole
// (tests/server/pwa.test.mjs measures both). Needs the Chromium that the
// browser tests use (PW_CHROMIUM or /opt/pw-browsers/chromium).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(import.meta.url)('playwright-core');

// How much of its size the drawing keeps.
const SCALE = 0.88;
const logo = fs.readFileSync(path.join(root, 'src', 'public', 'favicon.svg'), 'utf8');
// The background: the same gradient, without the rounded corners and the margin.
let svg = logo.replace(
  /<rect x="48" y="48" width="928" height="928" rx="208" fill="url\(#bg\)"\/>/,
  `<rect x="0" y="0" width="1024" height="1024" fill="url(#bg)"/>\n  <g transform="translate(512 512) scale(${SCALE}) translate(-512 -512)">`,
);
if (svg === logo) throw new Error('The background rectangle of favicon.svg was not found: adapt this script to the new logo.');
svg = svg.replace(/<\/svg>\s*$/, '  </g>\n</svg>\n').replace(/width="1024" height="1024"/, '');

const executablePath = process.env.PW_CHROMIUM || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
try {
  for (const size of [192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    const file = path.join(root, 'src', 'public', `icon-maskable-${size}.png`);
    await page.screenshot({ path: file, clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
    console.log(`${path.relative(root, file)}  ${fs.statSync(file).size} bytes`);
  }
} finally {
  await browser.close();
}
