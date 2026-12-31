// Tools no test had touched, used through the interface with the mouse:
// eraser, polyline, squiggly line, whiteout, redaction of selected text,
// cropping a page. One of them needed a word to the user: a whiteout only
// covers, the text under it stays in the file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { launchApp, closeBrowser, ensureFixtures, FIXTURES, OUT, ACTIVE, openDoc, appErrors, downloadCount, waitNewDownload } from './launch.mjs';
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

test('the eraser takes away the stroke it is dragged over, and undo brings it back', async () => {
  const { page } = ctx;
  const b = await pageBox(page);
  await tool(page, 'comment', 'ink');
  await drag(page, [b.x + 100, b.y + 420], [b.x + 260, b.y + 470]);
  await drag(page, [b.x + 100, b.y + 520], [b.x + 260, b.y + 560]);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.filter((o) => o.type === 'ink').length === 2, null, { timeout: 5000 });
  await tool(page, 'comment', 'eraser');
  await drag(page, [b.x + 180, b.y + 400], [b.x + 180, b.y + 490]);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.filter((o) => o.type === 'ink').length === 1, null, { timeout: 5000 });
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.filter((o) => o.type === 'ink').length === 2, null, { timeout: 5000 });
});

test('a polyline is drawn with clicks and ended with a double click; a squiggly line marks selected text', async () => {
  const { page } = ctx;
  const b = await pageBox(page);
  await tool(page, 'comment', 'polyline');
  await page.mouse.click(b.x + 320, b.y + 450);
  await page.mouse.click(b.x + 380, b.y + 500);
  await page.mouse.click(b.x + 440, b.y + 450);
  await page.mouse.dblclick(b.x + 500, b.y + 500);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'polyline'), null, { timeout: 5000 });
  assert.equal((await objects(page)).find((o) => o.type === 'polyline').points, 4);
  const fox = await piece(page, 'quick brown fox');
  await tool(page, 'comment', 'squiggly');
  await drag(page, [fox.left + 2, fox.y], [fox.left + 120, fox.y], 4);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'squiggly'), null, { timeout: 5000 });
  assert.match((await objects(page)).find((o) => o.type === 'squiggly').text, /^The quick/);
});

test('a whiteout over text says that the text stays in the file (once), and it does stay', { skip: !hasPoppler() && 'poppler not installed' }, async () => {
  const { page } = ctx;
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((el) => el.remove()));
  const said = async () => (await notices(page)).filter((n) => /Che trắng chỉ che/.test(n)).length;
  const b = await pageBox(page);
  await tool(page, 'edit', 'whiteout');
  // Over an empty part of the page: nothing to say.
  await drag(page, [b.x + 420, b.y + 620], [b.x + 520, b.y + 680]);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.filter((o) => o.type === 'whiteout').length === 1, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  assert.equal(await said(), 0);
  // Over a line of text: the user is told that it only covers.
  const third = await piece(page, 'Third line');
  await drag(page, [third.left - 4, third.top - 3], [third.right + 4, third.bottom + 3]);
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((el) => /Che trắng chỉ che/.test(el.textContent)), null, { timeout: 5000 });
  assert.match((await notices(page)).find((n) => /Che trắng chỉ che/.test(n)), /vẫn nằm trong tệp.*Bảo vệ/);
  // Once per document, not at every box.
  const heading = await piece(page, 'Page 1 heading');
  await drag(page, [heading.left - 4, heading.top - 3], [heading.right + 4, heading.bottom + 3]);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.filter((o) => o.type === 'whiteout').length === 3, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  assert.equal(await said(), 1);
  // What the notice says is so: the covered text is still in the downloaded file.
  const text = pdfText(fs.readFileSync(await download(page)));
  assert.match(text, /Third line is here/);
  assert.match(text, /Page 1 heading/);
});

test('redacting selected text removes it from the file for good', { skip: !hasPoppler() && 'poppler not installed' }, async () => {
  const { page } = ctx;
  const line = await piece(page, 'KEEPME');
  await tool(page, 'protect', 'redactText');
  await drag(page, [line.left + 2, line.y], [line.right - 2, line.y], 4);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'redact'), null, { timeout: 5000 });
  await page.click('.rb-btn[data-cmd="applyRedact"]');
  await page.waitForSelector('.modal .btn.primary', { timeout: 5000 });
  assert.match(await page.$eval('.modal', (e) => e.textContent), /xóa vĩnh viễn/);
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => !window.__app.activeDoc.session.state.pages[0].objects.some((o) => o.type === 'redact') && !document.querySelector('.modal, .busy'), null, { timeout: 15000 });
  // Page 1 only: page 2 of the sample has the same line, and it was not marked.
  const [first, second] = pdfText(fs.readFileSync(await download(page))).split('\f');
  assert.doesNotMatch(first, /KEEPME|REMOVEME/);
  assert.match(first, /quick brown fox/);
  assert.match(second, /Second line with KEEPME and REMOVEME/);
});

test('a page is cropped by dragging a frame over it', async () => {
  const { page } = ctx;
  await tool(page, 'edit', 'crop');
  const b = await pageBox(page);
  await drag(page, [b.x + 60, b.y + 60], [b.x + 400, b.y + 430]);
  await page.waitForSelector('.modal .btn.primary', { timeout: 5000 });
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => !!window.__app.activeDoc.session.state.pages[0].crop && !document.querySelector('.modal'), null, { timeout: 5000 });
  const crop = await page.evaluate(() => window.__app.activeDoc.session.state.pages[0].crop);
  const doc = await PDFDocument.load(fs.readFileSync(await download(page)));
  const saved = doc.getPage(0).getCropBox();
  assert.ok(Math.abs(saved.width - (crop[2] - crop[0])) < 1 && Math.abs(saved.height - (crop[3] - crop[1])) < 1, JSON.stringify({ saved, crop }));
  assert.ok(saved.width < 400 && saved.height < 500, `smaller than the page: ${JSON.stringify(saved)}`);
  assert.deepEqual(appErrors(ctx.logs), []);
});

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

// The size "as the current page" comes with an orientation, and that one
// always said portrait: beside a landscape page a portrait page was put in.
test('a blank page of the same size as the current page has its orientation too', async () => {
  const { page } = ctx;
  for (const [w, h, rotate] of [[595, 842, 0], [842, 595, 0], [595, 842, 90]]) {
    const file = path.join(OUT, `28-size-${w}-${rotate}.pdf`);
    const lib = await PDFDocument.create();
    lib.addPage([w, h]).setRotation(degrees(rotate));
    fs.writeFileSync(file, await lib.save());
    await page.click('.ribbon-tab[data-rtab="home"]');
    await openDoc(page, file);
    await page.click('.ribbon-tab[data-rtab="page"]');
    await page.click('.rb-btn[data-cmd="insert"]');
    await page.click('.menu-item >> nth=0');
    await page.click('.modal .btn.primary');
    await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.length === 2, null, { timeout: 5000 });
    const blank = await page.evaluate(() => window.__app.activeDoc.session.state.pages[1].blank);
    const shown = rotate % 180 ? [h, w] : [w, h];
    assert.deepEqual([Math.round(blank.width), Math.round(blank.height)], shown, `beside ${w} x ${h} turned by ${rotate}`);
  }
});

// The overlay "working..." takes the mouse; the keys went through to the
// document under it, and what they did was lost or came on top.
test('keys do nothing to a document that is being worked on', async () => {
  const { page } = ctx;
  await page.click('.ribbon-tab[data-rtab="home"]');
  await openDoc(page, path.join(FIXTURES, 'forms.pdf'));
  // Something to undo and to save.
  await page.click('.ribbon-tab[data-rtab="page"]');
  await page.click('.rb-btn[data-cmd="rotR"]');
  await page.click('.ribbon-tab[data-rtab="form"]');
  // The document waits at the first step of the work until it is let go.
  await page.evaluate(() => {
    const s = window.__app.activeDoc.session;
    const build = s.buildBytes.bind(s);
    window.__builds = 0;
    s.buildBytes = async (...args) => {
      window.__builds++;
      await new Promise((resolve) => (window.__go = resolve));
      return build(...args);
    };
  });
  await page.focus('.rb-btn[data-cmd="flattenForm"]');
  await page.click('.rb-btn[data-cmd="flattenForm"]');
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.__builds === 1 && document.querySelector('.busy'), null, { timeout: 5000 });
  const look = () => page.evaluate(() => ({ builds: window.__builds, dialogs: document.querySelectorAll('.modal').length, stamp: window.__app.activeDoc.session.changeStamp(), tab: window.__app.tabs.indexOf(window.__app.active) }));
  const before = await look();
  for (const key of ['Control+z', 'Control+s', 'Control+Tab', 'Delete', 'Enter', 'Escape']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(100);
    assert.deepEqual(await look(), before, key);
  }
  await page.evaluate(() => window.__go());
  await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 15000 });
  // And they work again.
  await page.keyboard.press('Control+f');
  await page.waitForFunction(() => document.activeElement?.tagName === 'INPUT', null, { timeout: 5000 });
  assert.deepEqual(appErrors(ctx.logs), []);
});

// A page and its copy began with one list of contents in the built file, and
// whatever was put on one of them stood on the other as well.
test('numbers on a duplicated page: each page of the file has its own and no other', { skip: !hasPoppler() && 'poppler not installed' }, async () => {
  const { page } = ctx;
  await page.click('.ribbon-tab[data-rtab="home"]');
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  const n = await page.evaluate(() => window.__app.activeDoc.session.state.pages.length);
  await page.click('.ribbon-tab[data-rtab="page"]');
  await page.click(`${ACTIVE} .org-item >> nth=0`);
  await page.click('.rb-btn[data-cmd="dup"]');
  await page.waitForFunction((k) => window.__app.activeDoc.session.state.pages.length === k, n + 1, { timeout: 5000 });
  await page.click('.ribbon-tab[data-rtab="edit"]');
  await page.click('.rb-btn[data-cmd="bates"]');
  await page.click('.menu-item >> nth=0');
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.every((p) => p.objects.some((o) => o.type === 'bates')), null, { timeout: 5000 });
  const count = downloadCount(ctx, 'standard.pdf');
  await page.keyboard.press('Control+s');
  const file = await waitNewDownload(ctx, 'standard.pdf', count);
  const texts = pdfText(fs.readFileSync(file)).split('\f').slice(0, n + 1);
  assert.equal(texts.length, n + 1);
  for (const [i, text] of texts.entries()) assert.deepEqual(text.match(/0{3,}\d+/g), [String(i + 1).padStart(6, '0')], `page ${i + 1}`);
});

// Turning a page takes its measures away until they are read again. A drawing
// that was waiting for the page meanwhile went on without them and failed.
test('a page is turned while it is about to be drawn', async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    const doc = window.__app.activeDoc;
    const s = doc.session;
    const get = s.getRenderPage.bind(s);
    window.__held = [];
    s.getRenderPage = async (entry) => {
      if (window.__held) await new Promise((resolve) => window.__held.push(resolve));
      return get(entry);
    };
    const geometry = s.pageGeometry.bind(s);
    s.pageGeometry = async (entry) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return geometry(entry);
    };
  });
  await page.keyboard.press('Control+=');
  await page.waitForFunction(() => window.__held.length, null, { timeout: 5000 });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const doc = window.__app.activeDoc;
    window.__turned = doc.viewer.currentIndex;
    doc.session.rotatePages(doc.session.state.pages.map((p) => p.uid), 90);
    for (const go of window.__held.splice(0)) go();
    window.__held = null;
  });
  await page.waitForFunction(() => {
    const canvas = document.querySelectorAll('.doc-view:not(.hidden) .page')[window.__turned]?.querySelector('canvas.page-canvas');
    return canvas && canvas.width > canvas.height;
  }, null, { timeout: 10000 });
  assert.deepEqual(appErrors(ctx.logs), []);
});
