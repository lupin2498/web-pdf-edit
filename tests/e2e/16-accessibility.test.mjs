// Every visible control has a name that screen readers (and voice control)
// can announce: icon-only buttons included.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, devices, openDoc, appErrors } from './launch.mjs';

let server;
before(async () => {
  await ensureFixtures();
  server = await startServer({ PAYMENTS_TEST_MODE: '1', BANK_CODE: 'MB', BANK_ACCOUNT: '1903456789012', ADMIN_TOKEN: 'admin-token-123456' });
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
    // Saved as the visitor's choice and reloaded: no colour transition half-way.
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('pdfedit.settings') || '{}');
      localStorage.setItem('pdfedit.settings', JSON.stringify({ ...s, theme: 'dark' }));
    });
    await page.reload();
    await page.waitForFunction(() => window.__app && window.__app.homeTab);
    await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
    assert.deepEqual(await lowContrast(page), [], 'dark');
  } finally {
    await ctx.close();
  }
});

test('the text of the public pages is readable in the light and the dark theme', async () => {
  const ctx = await launchApp({ server, pagePath: '/' });
  try {
    const { page } = ctx;
    // The theme is chosen before the page paints (as a visitor's saved
    // choice), so no colour transition is caught half-way.
    // One page used, so that the payment result page has a restore code to show.
    await page.evaluate(() => fetch('/api/usage/consume', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pages: 1, opId: 'contrast-check-1', action: 'download' }) }));
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => localStorage.setItem('pdfedit.settings', JSON.stringify({ theme: t })), theme);
      for (const p of ['/', '/bang-gia/', '/gop-pdf/', '/en/', '/chinh-sach-bao-mat/', '/pay/done/?status=paid']) {
        await page.goto(server.url + p, { waitUntil: 'load' });
        if (p.startsWith('/pay/')) await page.waitForSelector('.pay-restore-code');
        assert.equal(await page.getAttribute('html', 'data-theme'), theme);
        assert.deepEqual(await lowContrast(page), [], `${p} ${theme}`);
      }
    }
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

// ---------------------------------------------------------------------------
// Working with the keyboard alone: everything below is done with keys only
// (Tab, arrows, Enter, Escape), the way someone who cannot use a mouse does.

const focused = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return 'body';
    return `${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/).filter(Boolean).slice(0, 2).join('.')}|${(el.getAttribute('aria-label') || el.textContent.trim() || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 40)}`;
  });

/** Presses Tab until the focus is on an element matching `selector`; fails after `max` presses. */
async function tabTo(page, selector, max = 90) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), selector)) return;
  }
  assert.fail(`Tab never reached ${selector} (focus is on ${await focused(page)})`);
}

test('a file that was just opened is listed as recent at once, and opens from the home screen with Enter', async () => {
  const ctx = await launchApp({ server });
  try {
    const { page } = ctx;
    // Picked from the computer (the way a visitor opens a file).
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.home-card[data-action="open"]')]);
    await chooser.setFiles(path.join(FIXTURES, 'images.pdf'));
    await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'images.pdf');
    await page.waitForSelector('.doc-view:not(.hidden) .page canvas');
    // File > Recent files has it, without a visit to the home screen first.
    await page.click('.ribbon-file');
    await page.hover('.menu .menu-item:has-text("Tệp gần đây")');
    await page.waitForFunction(() => document.querySelectorAll('.menu').length === 2);
    assert.deepEqual(await page.$$eval('.menu >> nth=1 >> .menu-item .mi-label', (els) => els.map((e) => e.textContent)), ['images.pdf', 'Xóa danh sách']);
    await page.keyboard.press('Escape');
    // On the home screen its row is reached with Tab and opened with Enter.
    await page.click('.tab.active .tab-close');
    await page.waitForFunction(() => window.__app.tabs.length === 1);
    await page.waitForSelector('.recent-item');
    await tabTo(page, '.recent-item');
    assert.match(await focused(page), /^div\.recent-item\|images\.pdf/);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'button');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'images.pdf');
    // The button that removes it from the list is a stop of its own.
    await page.click('.tab-home');
    await tabTo(page, '.recent-item .icon-btn');
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('keyboard only: open documents are switched with Tab, arrows and Enter', async () => {
  const ctx = await launchApp({ server, files: [path.join(FIXTURES, 'standard.pdf'), path.join(FIXTURES, 'ten-pages.pdf')] });
  try {
    const { page } = ctx;
    const activeName = () => page.evaluate(() => (window.__app.activeDoc ? window.__app.activeDoc.session.name : 'home'));
    await page.waitForFunction(() => window.__app.tabs.length === 3 && window.__app.activeDoc?.session.name === 'ten-pages.pdf');
    // The strip of tabs is one stop for Tab; arrows move inside it.
    await tabTo(page, '.tab');
    assert.match(await focused(page), /ten-pages\.pdf/, 'Tab lands on the tab of the document shown');
    await page.keyboard.press('ArrowLeft');
    assert.match(await focused(page), /standard\.pdf/);
    await page.keyboard.press('Enter');
    assert.equal(await activeName(), 'standard.pdf');
    assert.match(await focused(page), /standard\.pdf/, 'the focus stays on the tab that was chosen');
    assert.deepEqual(await page.$$eval('.tab', (els) => els.map((e) => `${e.getAttribute('role')} ${e.getAttribute('aria-selected')}`)), ['tab false', 'tab true', 'tab false']);
    assert.equal(await page.$eval('.tabs', (e) => e.getAttribute('role')), 'tablist');
    // To the home screen and back, with the space bar.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press(' ');
    assert.equal(await activeName(), 'home');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    assert.equal(await activeName(), 'ten-pages.pdf');
    // The focus is shown.
    const ring = await page.evaluate(() => {
      const cs = getComputedStyle(document.activeElement);
      return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 1;
    });
    assert.ok(ring, 'the focused tab has a focus ring');
    // The close button of the tab is the next stop.
    await page.keyboard.press('Tab');
    assert.match(await focused(page), /^button\.tab-close/);
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('keyboard only: menus are opened, walked through and left with the keys', async () => {
  const ctx = await launchApp({ server, files: [path.join(FIXTURES, 'ten-pages.pdf')] });
  try {
    const { page } = ctx;
    const items = () => page.$$eval('.menu', (menus) => menus.map((m) => [...m.querySelectorAll('.menu-item')].map((e) => e.querySelector('.mi-label').textContent)));
    // A file picked from the computer, so that there is a recent file to list.
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tab-new')]);
    await chooser.setFiles(path.join(FIXTURES, 'standard.pdf'));
    await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'standard.pdf');
    await page.waitForSelector('.doc-view:not(.hidden) .page canvas');
    // The File menu: Enter opens it with the focus on its first entry.
    await tabTo(page, '.ribbon-file');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.menu');
    assert.match(await focused(page), /^div\.menu-item\|Tài liệu trống/);
    await page.keyboard.press('ArrowDown');
    assert.match(await focused(page), /\|Mở tệp/);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    assert.match(await focused(page), /\|Giới thiệu/, 'up from the first entry goes to the last');
    await page.keyboard.press('Home');
    assert.match(await focused(page), /\|Tài liệu trống/);
    // Escape closes it and the focus is back on the button.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.menu', { state: 'detached' });
    assert.match(await focused(page), /^button\.ribbon-file/);
    // A sub-menu (recent files): right opens it, left goes back.
    await page.keyboard.press(' ');
    await page.waitForSelector('.menu');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.match(await focused(page), /\|Tệp gần đây/);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelectorAll('.menu').length === 2);
    assert.ok((await items())[1].includes('standard.pdf'), JSON.stringify(await items()));
    assert.equal(await page.evaluate(() => document.querySelectorAll('.menu')[1].contains(document.activeElement)), true, 'the focus moved into the sub-menu');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelectorAll('.menu').length === 1);
    assert.match(await focused(page), /\|Tệp gần đây/);
    // Enter runs an entry: the settings dialog opens.
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowUp');
    assert.match(await focused(page), /\|Cài đặt/);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal');
    assert.equal(await page.locator('.menu').count(), 0);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    // Tab leaves an open menu and closes it.
    await tabTo(page, '.ribbon-file');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.menu');
    await page.keyboard.press('Tab');
    await page.waitForSelector('.menu', { state: 'detached' });
    assert.match(await focused(page), /^button\.ribbon-tab/);
    // A ribbon button with a menu: a blank page is inserted without the mouse.
    await tabTo(page, '.ribbon-tab[data-rtab="page"]');
    await page.keyboard.press('Enter');
    await tabTo(page, '.rb-btn[data-cmd="insert"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.menu');
    assert.match(await focused(page), /^div\.menu-item\|/);
    const first = (await items())[0];
    const blank = first.findIndex((l) => /Chèn trang trống/.test(l));
    assert.ok(blank >= 0, first.join(', '));
    for (let i = 0; i < blank; i++) await page.keyboard.press('ArrowDown');
    assert.match(await focused(page), /\|Chèn trang trống/);
    await page.keyboard.press('Enter');
    // (the entry asks where and how many: Enter accepts what is proposed)
    await page.waitForFunction(() => document.querySelector('.modal') || window.__app.activeDoc.session.state.pages.length === 4);
    if (await page.$('.modal')) await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.length === 4);
    // A menu opened with the mouse does not move the focus into itself.
    await page.click('.ribbon-file');
    await page.waitForSelector('.menu');
    assert.match(await focused(page), /^button\.ribbon-file/);
    await page.keyboard.press('ArrowDown');
    assert.match(await focused(page), /^div\.menu-item\|Tài liệu trống/, 'the arrow keys still work in it');
    await page.keyboard.press('Escape');
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('keyboard only: a dialog takes the focus, is named after its title and gives the focus back', async () => {
  const ctx = await launchApp({ server, files: [path.join(FIXTURES, 'ten-pages.pdf')] });
  try {
    const { page } = ctx;
    const dialog = () =>
      page.evaluate(() => {
        const m = document.querySelector('.modal');
        const label = m.getAttribute('aria-labelledby');
        return { inside: m.contains(document.activeElement), name: label ? document.getElementById(label)?.textContent || '' : m.getAttribute('aria-label') || '' };
      });
    // The purchase dialog has no field to put the cursor in: the focus still moves into it.
    await tabTo(page, '.buy-btn');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal.paywall');
    await page.waitForFunction(() => document.querySelector('.modal').contains(document.activeElement), null, { timeout: 3000 });
    assert.match((await dialog()).name, /Mua thêm trang|trang/i);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    assert.match(await focused(page), /^button\.buy-btn/, 'back on the button that opened it');
    // Extracting pages: the dialog is named, Enter in the field runs it, and
    // afterwards the focus is on the button again (the ribbon was redrawn meanwhile).
    await tabTo(page, '.ribbon-tab[data-rtab="page"]');
    await page.keyboard.press('Enter');
    await tabTo(page, '.rb-btn[data-cmd="extract"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal input.input');
    await page.waitForFunction(() => document.activeElement.matches('.modal input.input'));
    assert.deepEqual(await dialog(), { inside: true, name: 'Trích xuất' });
    await page.keyboard.press('Control+a');
    await page.keyboard.type('2-3');
    const before = await page.evaluate(() => window.api.test.downloads().length);
    await page.keyboard.press('Enter');
    await page.waitForFunction((n) => window.api.test.downloads().length > n && !document.querySelector('.modal, .busy'), before, { timeout: 20000 });
    assert.match(await focused(page), /^button\.rb-btn\|Trích xuất/);
    // A command that redraws the ribbon keeps the focus on its button: twice Enter turns the page twice.
    await page.evaluate(() => window.__app.activeDoc.organizer.selectOnly(window.__app.activeDoc.session.state.pages[0].uid));
    await tabTo(page, '.rb-btn[data-cmd="rotR"]');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].rotate), 180);
    assert.match(await focused(page), /^button\.rb-btn\|Xoay phải/);
    // An error notice takes the focus too.
    await page.evaluate(() => window.__app.openPaths(['/__fixtures/tests/fixtures/sample.txt-does-not-exist.pdf']));
    await page.waitForSelector('.modal');
    await page.waitForFunction(() => document.querySelector('.modal').contains(document.activeElement), null, { timeout: 3000 });
    assert.ok((await dialog()).name.length > 0, 'the notice has a name');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal', { state: 'detached' });
    assert.deepEqual(appErrors(ctx.logs).filter((l) => !/does-not-exist|404|Cannot read/.test(l)), []);
  } finally {
    await ctx.close();
  }
});

test('keyboard only: buying pages keeps the focus on what was chosen and takes it along to every step', async () => {
  const ctx = await launchApp({ server, files: [path.join(FIXTURES, 'standard.pdf')] });
  try {
    const { page } = ctx;
    // (the pack, the way to pay or the button that has the focus)
    const at = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el && el !== document.body ? el.dataset.pack || el.dataset.provider || el.dataset.id || el.className : 'nowhere';
      });
    await tabTo(page, '.buy-btn');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal.paywall .pw-pack');
    // Another pack: the dialog is drawn again and the focus is on that pack
    // (it used to be nowhere: the next Tab started at the top of the dialog).
    await tabTo(page, '.modal.paywall .pw-pack:not(.active)');
    const chosen = await at();
    await page.keyboard.press('Enter');
    await page.waitForFunction((id) => document.querySelector('.modal.paywall .pw-pack.active')?.dataset.pack === id, chosen, { timeout: 5000 });
    assert.equal(await at(), chosen, 'the focus is on the chosen pack');
    // Another way to pay.
    await tabTo(page, '.modal.paywall .pw-method:not(.active)');
    const way = await at();
    await page.keyboard.press('Space');
    await page.waitForFunction((id) => document.querySelector('.modal.paywall .pw-method.active')?.dataset.provider === id, way, { timeout: 5000 });
    assert.equal(await at(), way, 'the focus is on the chosen way to pay');
    // Continue: the focus is in the next step, on its main button.
    await tabTo(page, '.modal.paywall [data-id="pay"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal.paywall [data-step="test"]', { timeout: 15000 });
    await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.id === 'test-complete', null, { timeout: 5000 });
    // Back: on the pack that is chosen.
    await tabTo(page, '.modal.paywall [data-id="back"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.modal.paywall [data-step="select"]', { timeout: 5000 });
    assert.equal(await at(), chosen, 'back on the chosen pack');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal', { state: 'detached' });
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
  }
});

test('keyboard only: the document area shows that it has the focus', async () => {
  const ctx = await launchApp({ server, files: [path.join(FIXTURES, 'ten-pages.pdf')] });
  try {
    const { page } = ctx;
    await tabTo(page, '.viewer');
    const ring = await page.evaluate(() => {
      const cs = getComputedStyle(document.activeElement);
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), offset: parseFloat(cs.outlineOffset) };
    });
    assert.ok(ring.style !== 'none' && ring.width >= 2 && ring.offset < 0, `a ring drawn inside the area: ${JSON.stringify(ring)}`);
    // With the mouse there is no ring around the page being read.
    await page.click('.ribbon-tab[data-rtab="home"]');
    await page.mouse.click(700, 500);
    assert.equal(await page.evaluate(() => document.activeElement.matches('.viewer') && getComputedStyle(document.activeElement).outlineStyle), 'none');
    // Page keys scroll the document from here.
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => document.querySelector('.doc-view:not(.hidden) .viewer').scrollTop > 300);
  } finally {
    await ctx.close();
  }
});

// ---------------------------------------------------------------------------
// Browser zoom of 200 % on a laptop (1366 x 768 or 1280 x 720): the pages get
// half the width and height in CSS pixels. Nothing may need sideways
// scrolling and what a visitor has to reach stays reachable.

for (const [label, viewport] of [
  ['1366 x 768', { width: 683, height: 384 }],
  ['1280 x 720', { width: 640, height: 360 }],
]) {
  test(`at 200 % zoom on ${label} the pages reflow and the editor and the purchase dialog stay usable`, async () => {
    const ctx = await launchApp({ server, pagePath: '/', context: { viewport, deviceScaleFactor: 2 } });
    try {
      const { page } = ctx;
      for (const p of ['/', '/en/', '/bang-gia/', '/gop-pdf/', '/chinh-sach-bao-mat/', '/dieu-khoan/', '/admin/', '/pay/done/?status=paid']) {
        await page.goto(server.url + p, { waitUntil: 'load' });
        const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        assert.ok(sw <= cw, `${p}: ${sw} px wide in ${cw} px`);
      }
      await page.goto(`${server.url}/app/`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__app && window.__app.homeTab);
      await openDoc(page, path.join(FIXTURES, 'ten-pages.pdf'));
      // The page itself never scrolls; the controls of the main flow are on the screen.
      const editor = await page.evaluate(() => {
        const inside = (sel) => {
          const r = document.querySelector(sel).getBoundingClientRect();
          return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
        };
        const viewer = document.querySelector('.doc-view:not(.hidden) .viewer').getBoundingClientRect();
        return { scrolls: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight, download: inside('.download-btn'), buy: inside('.buy-btn'), tabs: inside('.tab.active'), status: inside('.doc-view:not(.hidden) .statusbar'), viewerHeight: Math.round(viewer.height) };
      });
      assert.deepEqual({ ...editor, viewerHeight: 0 }, { scrolls: false, download: true, buy: true, tabs: true, status: true, viewerHeight: 0 });
      assert.ok(editor.viewerHeight >= 150, `the document keeps ${editor.viewerHeight} px of height`);
      // The purchase dialog fits the screen; its content scrolls and the pay button is reached.
      await page.click('.buy-btn');
      await page.waitForSelector('.modal.paywall .pw-pack');
      await page.waitForFunction(() => document.querySelector('.modal.paywall').getAnimations().every((a) => a.playState === 'finished'));
      const box = await page.locator('.modal.paywall').boundingBox();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, JSON.stringify(box));
      const pay = page.locator('.modal.paywall [data-id="pay"]');
      await pay.scrollIntoViewIfNeeded();
      const payBox = await pay.boundingBox();
      assert.ok(payBox.y >= 0 && payBox.y + payBox.height <= viewport.height, JSON.stringify(payBox));
      await pay.click();
      await page.waitForSelector('.modal.paywall .pw-bank, .modal.paywall [data-id="test-complete"], .modal.paywall .pw-qr-wrap', { timeout: 15000 });
      await page.keyboard.press('Escape');
      assert.deepEqual(appErrors(ctx.logs), []);
    } finally {
      await ctx.close();
    }
  });
}
