// Every visible control has a name that screen readers (and voice control)
// can announce: icon-only buttons included.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, devices, appErrors } from './launch.mjs';

let server;
before(async () => {
  await ensureFixtures();
  server = await startServer({ PAYMENTS_TEST_MODE: '1', BANK_CODE: 'MB', BANK_ACCOUNT: '0123456789', ADMIN_TOKEN: 'admin-token-123456' });
});
after(async () => {
  await server?.close();
  await closeBrowser();
});

/** Visible buttons, links and fields without an accessible name. */
const unnamed = (page) =>
  page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest('[aria-hidden="true"]') || getComputedStyle(el).visibility === 'hidden') continue;
      if (el.matches('input[type="hidden"]')) continue;
      let name = el.getAttribute('aria-label') || el.getAttribute('title') || '';
      if (!name && el.getAttribute('aria-labelledby')) name = el.getAttribute('aria-labelledby').split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
      if (!name && el.matches('input, select, textarea')) name = el.closest('label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) ? 'label' : el.getAttribute('placeholder') || '';
      if (!name) name = (el.textContent || '').trim() || el.querySelector('img[alt]')?.alt || '';
      if (!name) out.push(`${el.tagName.toLowerCase()}.${String(el.className).trim().replace(/\s+/g, '.')}`);
    }
    return out;
  });

for (const [label, context] of [
  ['desktop', {}],
  ['phone', { ...devices['iPhone 13'] }],
]) {
  test(`editor controls have names (${label})`, async () => {
    const ctx = await launchApp({ server, files: [path.join(FIXTURES, 'standard.pdf')], context });
    try {
      const { page } = ctx;
      assert.deepEqual(await unnamed(page), []);
      await page.click('.buy-btn');
      await page.waitForSelector('.modal.paywall .pw-pack');
      assert.deepEqual(await unnamed(page), []);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.modal.paywall', { state: 'detached' });
      await page.click('.quota-pill');
      await page.waitForSelector('.modal.account-dialog');
      assert.deepEqual(await unnamed(page), []);
      assert.deepEqual(appErrors(ctx.logs), []);
    } finally {
      await ctx.close();
    }
  });
}

/** Text of the editor below the WCAG AA contrast ratio (4.5, 3 for large text). */
const lowContrast = (page) =>
  page.evaluate(() => {
    const parse = (c) => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    const lum = ({ r, g, b }) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    // The first solid background behind an element (none under a gradient: not measured).
    const bgOf = (el) => {
      for (let e = el; e; e = e.parentElement) {
        const st = getComputedStyle(e);
        if (/gradient|url\(/.test(st.backgroundImage)) return null;
        const c = parse(st.backgroundColor);
        if (c && c.a > 0.5) return c;
      }
      return { r: 255, g: 255, b: 255 };
    };
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || el.closest('.page, .thumb, .org-item, :disabled, [disabled]')) continue;
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || Number(st.opacity) < 0.5) continue;
      const fg = parse(st.color);
      const bg = bgOf(el);
      if (!fg || !bg) continue;
      const [l1, l2] = [lum(fg), lum(bg)];
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(st.fontSize);
      const large = size >= 24 || (Number(st.fontWeight) >= 700 && size >= 18.66);
      if (ratio < (large ? 3 : 4.5)) out.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 30)}" ${st.color}`);
    }
    return out;
  });

test('the editor text is readable in the light and the dark theme', async () => {
  const ctx = await launchApp({ server, files: [path.join(FIXTURES, 'standard.pdf')] });
  try {
    const { page } = ctx;
    assert.deepEqual(await lowContrast(page), [], 'light');
    await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
    await page.waitForTimeout(200);
    assert.deepEqual(await lowContrast(page), [], 'dark');
  } finally {
    await ctx.close();
  }
});

test('keyboard focus stays inside an open dialog', async () => {
  const ctx = await launchApp({ server, files: [path.join(FIXTURES, 'standard.pdf')] });
  try {
    const { page } = ctx;
    for (const open of [() => page.click('.buy-btn'), () => page.click('.ribbon-tabs .icon-btn[data-tip="Cài đặt"]')]) {
      await open();
      await page.waitForSelector('.modal');
      await page.waitForTimeout(200);
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let i = 0; i < 25; i++) {
          await page.keyboard.press(key);
          assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.modal')), true, `${key} #${i + 1} left the dialog`);
        }
      }
      await page.keyboard.press('Escape');
      await page.waitForSelector('.modal', { state: 'detached' });
    }
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('public pages, payment result and admin login have names for every control', async () => {
  const ctx = await launchApp({ server, pagePath: '/' });
  try {
    const { page } = ctx;
    for (const p of ['/', '/en/', '/bang-gia/', '/gop-pdf/', '/en/jpg-to-pdf/', '/pay/done/?status=paid', '/admin/']) {
      await page.goto(server.url + p, { waitUntil: 'load' });
      assert.deepEqual(await unnamed(page), [], p);
      assert.equal(await page.$$eval('img:not([alt])', (els) => els.length), 0, `${p}: images without alt`);
    }
  } finally {
    await ctx.close();
  }
});
