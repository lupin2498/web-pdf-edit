// Tools no test had touched, used through the interface with the mouse.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, ensureFixtures, FIXTURES, ACTIVE, openDoc, appErrors, downloadCount, waitNewDownload } from './launch.mjs';
import { pdfText, hasPoppler } from '../unit/helpers.mjs';

let ctx;
before(async () => {
  await ensureFixtures();
  ctx = await launchApp({ env: { FREE_PAGES: '500' } });
  await openDoc(ctx.page, path.join(FIXTURES, 'standard.pdf'));
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

const objects = (page) => page.evaluate(() => window.__app.activeDoc.session.state.pages[0].objects.map((o) => ({ type: o.type, text: o.text || '', paths: o.paths ? o.paths.length : 0, points: o.points ? o.points.length : 0 })));
const types = async (page) => (await objects(page)).map((o) => o.type);
const pageBox = (page) => page.locator(`${ACTIVE} .page`).first().boundingBox();
const notices = (page) => page.$$eval('.toast', (els) => els.map((e) => e.textContent));

/** Drags with the mouse the way a hand does: press, move in small steps, release. */
async function drag(page, from, to, step = 6) {
  const n = Math.max(2, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / step));
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.waitForTimeout(50);
  for (let i = 1; i <= n; i++) {
    await page.mouse.move(from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n);
    await page.waitForTimeout(6);
  }
  await page.waitForTimeout(50);
  await page.mouse.up();
}
async function tool(page, tab, cmd) {
  await page.click(`.ribbon-tab[data-rtab="${tab}"]`);
  await page.waitForSelector(`.rb-btn[data-cmd="${cmd}"]:not([disabled])`, { timeout: 5000 });
  if (!(await page.evaluate((c) => document.querySelector(`.rb-btn[data-cmd="${c}"]`).classList.contains('active'), cmd))) await page.click(`.rb-btn[data-cmd="${cmd}"]`);
  await page.waitForFunction((c) => document.querySelector(`.rb-btn[data-cmd="${c}"]`)?.classList.contains('active'), cmd, { timeout: 5000 });
}
/** The piece of text of the first page that contains `part`, on the screen (the page is drawn anew after a download). */
async function piece(page, part) {
  await page.waitForFunction(([sel, p]) => [...document.querySelectorAll(`${sel} .textLayer span`)].some((s) => s.textContent.includes(p)), [ACTIVE, part], { timeout: 15000 });
  await page.waitForTimeout(200);
  return page.evaluate(
    ([sel, p]) => {
      const el = [...document.querySelectorAll(`${sel} .textLayer span`)].find((s) => s.textContent.includes(p));
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, y: r.top + r.height / 2 };
    },
    [ACTIVE, part],
  );
}
async function download(page) {
  const had = downloadCount(ctx, 'standard.pdf');
  await page.keyboard.press('Control+s');
  const file = await waitNewDownload(ctx, 'standard.pdf', had);
  await page.waitForFunction(() => !window.__app.activeDoc.session.dirty && !document.querySelector('.busy'), null, { timeout: 15000 });
  return file;
}

test('going from one tab of the ribbon to another does not move the document, in both languages and narrower windows', async () => {
  // The caret of a button with a menu under a label on two lines ("Đầu/chân
  // trang") made the "Chỉnh sửa" tab 12 px taller: the page jumped at every
  // change of tab, and what was aimed at before the change was missed.
  const { page } = ctx;
  const heights = async () => {
    const out = {};
    for (const tab of await page.$$eval('.ribbon-tab[data-rtab]', (els) => els.map((e) => e.dataset.rtab))) {
      await page.click(`.ribbon-tab[data-rtab="${tab}"]`);
      await page.waitForFunction((tb) => document.querySelector(`.ribbon-tab[data-rtab="${tb}"]`).classList.contains('active'), tab);
      // (the "Trang" tab shows the pages as a grid: only the ribbon is measured there)
      out[tab] = await page.evaluate((sel) => [Math.round(document.querySelector('.ribbon').getBoundingClientRect().height), document.querySelector(`${sel} .viewer:not([hidden])`)?.offsetParent ? Math.round(document.querySelector(`${sel} .doc-main`).getBoundingClientRect().top) : '-'].join('/'), ACTIVE);
    }
    await page.click('.ribbon-tab[data-rtab="home"]');
    return out;
  };
  const same = (out, what) => {
    const v = Object.values(out).map((x) => x.split('/'));
    assert.equal(new Set(v.map((x) => x[0])).size, 1, `ribbon, ${what}: ${JSON.stringify(out)}`);
    assert.equal(new Set(v.map((x) => x[1]).filter((x) => x !== '-')).size, 1, `document, ${what}: ${JSON.stringify(out)}`);
  };
  for (const width of [1400, 1100, 900, 700]) {
    await page.setViewportSize({ width, height: 900 });
    same(await heights(), `vi ${width}`);
  }
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.evaluate(() => (window.__app.skipLeaveGuard = true));
  await page.click('.ribbon-tabs .icon-btn[data-tip="Cài đặt"]');
  await page.waitForSelector('.modal select');
  await page.selectOption('.modal select >> nth=0', 'en');
  await page.click('.modal .btn.primary');
  // (a document is open: the editor asks before reloading)
  await page.waitForSelector('.modal .btn.primary');
  await Promise.all([page.waitForEvent('load'), page.click('.modal .btn.primary')]);
  await page.waitForFunction(() => window.__app && window.__app.homeTab);
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  for (const width of [1400, 1100, 900, 700]) {
    await page.setViewportSize({ width, height: 900 });
    same(await heights(), `en ${width}`);
  }
  await page.setViewportSize({ width: 1400, height: 900 });
  assert.deepEqual(appErrors(ctx.logs), []);
});
