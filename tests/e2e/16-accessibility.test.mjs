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
