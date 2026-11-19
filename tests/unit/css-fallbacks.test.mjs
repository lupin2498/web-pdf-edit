// Styles that older supported browsers (Safari 15.4-16.1, Chrome 100-110)
// must still render: a declaration with color-mix() and var() that cannot be
// computed falls back to nothing, so key elements keep plain colours outside
// an @supports (color-mix) block.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

/** Top-level rules of a stylesheet as [prelude, body], blocks of @supports color-mix removed. */
function rulesWithoutColorMixSupports(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  let i = 0;
  const block = (start) => {
    // Index just after the brace that closes the block opened at `start`.
    let depth = 0;
    for (let k = start; k < css.length; k++) {
      if (css[k] === '{') depth++;
      else if (css[k] === '}' && --depth === 0) return k + 1;
    }
    return css.length;
  };
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    const prelude = css.slice(i, open).trim();
    const end = block(open);
    if (/^@supports\s*\(\s*color:\s*color-mix/.test(prelude)) {
      i = end;
      continue;
    }
    if (prelude.startsWith('@')) rules.push(...rulesWithoutColorMixSupports(css.slice(open + 1, end - 1)));
    else rules.push([prelude, css.slice(open + 1, end - 1)]);
    i = end;
  }
  return rules;
}

for (const [file, selectors] of [
  ['src/site/site.css', ['.dz-button', '.site-header', '.tool-badge']],
  ['src/web/web.css', ['.spinner']],
]) {
  test(`${file}: ${selectors.join(', ')} render without color-mix()`, () => {
    const css = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const rules = rulesWithoutColorMixSupports(css);
    let checked = 0;
    for (const sel of selectors) {
      // Rules outside the @supports block: no colour that needs color-mix().
      for (const [prelude, body] of rules.filter(([pre]) => pre.split(',').some((p) => p.trim() === sel))) {
        for (const decl of body.split(';')) {
          if (!/^\s*(background|border|border-color|color)\s*:/.test(decl)) continue;
          checked++;
          assert.doesNotMatch(decl, /color-mix\(/, `${prelude}: ${decl.trim()}`);
        }
      }
    }
    assert.ok(checked > 0, 'some declarations were checked');
    // The richer colours are still there for browsers that have color-mix().
    assert.match(css, /@supports \(color: color-mix\(in srgb, red 50%, blue\)\)/);
  });
}
