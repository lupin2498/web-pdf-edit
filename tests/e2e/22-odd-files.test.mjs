// Files that are damaged, strange or very large (tests/fixtures/odd-pdfs.mjs).
//
// Whatever is opened, the tab must stay usable and what the editor says must
// be understandable in the page language: a file is either refused with a
// reason, or it opens and can be changed and downloaded, or the download is
// refused with a reason and nothing is charged. Closing a document gives its
// memory back.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PDFDocument } from '@cantoo/pdf-lib';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, OUT, ACTIVE, account, openDoc, fileUrl, waitDownload, waitUntil, appErrors } from './launch.mjs';
import { notPdf, unreadable, noPages, repairable, unwritable, slowPage, manyPages, scanLike } from '../fixtures/odd-pdfs.mjs';
import { pdfText, hasPoppler } from '../unit/helpers.mjs';

const DIR = path.join(OUT, '22');
let server;
let ctx;
before(async () => {
  await ensureFixtures();
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  server = await startServer({ FREE_PAGES: '5000' });
  ctx = await launchApp({ server });
});
after(async () => {
  await ctx?.close();
  await server?.close();
  await closeBrowser();
  // The large files made here are not kept.
  fs.rmSync(DIR, { recursive: true, force: true });
});

const free = async (page) => (await account(page)).free.remaining;
const docTabs = (page) => page.evaluate(() => window.__app.tabs.filter((t) => t.kind === 'doc').length);

// A test that failed half way must not make the next ones fail too.
beforeEach(async () => {
  const { page } = ctx;
  for (let i = 0; i < 5 && (await page.$('.modal')); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    if (await page.$('.modal .btn.primary')) await page.click('.modal .btn.primary').catch(() => {});
  }
  await closeAll(page);
});

/**
 * Drops a file on the window, as a visitor does, and resolves to what the
 * editor did with it: { refused: the notice } or { pages } once the first
 * page is drawn (`drawn: false` does not wait for that).
 */
async function drop(page, name, bytes, { drawn = true } = {}) {
  await page.evaluate(
    ({ data, name }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(data)], name, { type: 'application/pdf' }));
      document.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    },
    { data: [...bytes], name },
  );
  const h = await page.waitForFunction(
    ({ n, drawn }) => {
      const m = document.querySelector('.modal');
      if (m) return { refused: m.innerText.replace(/\s+/g, ' ').trim() };
      const d = window.__app.activeDoc;
      if (!d || d.session.name !== n || !d.session.state.pages.length) return null;
      return !drawn || document.querySelector('.doc-view:not(.hidden) .page canvas') ? { pages: d.session.state.pages.length } : null;
    },
    { n: name, drawn },
    { timeout: 30000 },
  );
  return h.jsonValue();
}

/** Waits until no PDF worker of the page is running any more; resolves to how many are left. */
async function workersLeft(page) {
  const t0 = Date.now();
  while (page.workers().length && Date.now() - t0 < 10000) await page.waitForTimeout(100);
  return page.workers().length;
}

async function dismiss(page) {
  await page.click('.modal .btn.primary');
  await page.waitForSelector('.modal', { state: 'detached' });
}

/** Closes every open document, discarding changes. */
async function closeAll(page) {
  for (;;) {
    const n = await docTabs(page);
    if (!n) break;
    await page.evaluate(() => {
      window.__app.closeTab(window.__app.tabs.find((t) => t.kind === 'doc'));
    });
    const fewer = (count) => window.__app.tabs.filter((t) => t.kind === 'doc').length < count;
    const h = await page.waitForFunction((count) => (document.querySelector('.modal .btn.danger') ? 'asks' : window.__app.tabs.filter((t) => t.kind === 'doc').length < count ? 'closed' : null), n, { timeout: 10000 });
    if ((await h.jsonValue()) === 'asks') {
      await page.click('.modal .btn.danger');
      await page.waitForFunction(fewer, n, { timeout: 10000 });
    }
  }
}

/** Rotates page 1 and asks for the download; resolves to the downloaded file or to the notice shown instead. */
async function changeAndDownload(page, name) {
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.session.rotatePages([d.session.state.pages[0].uid], 90);
  });
  const before = await page.evaluate(() => window.api.test.downloads().length);
  await page.click('.download-btn');
  const h = await page.waitForFunction(
    (n) => {
      const m = document.querySelector('.modal');
      if (m) return { refused: m.innerText.replace(/\s+/g, ' ').trim() };
      return window.api.test.downloads().length > n && !window.__app.activeDoc.session.dirty ? { file: window.api.test.downloads().at(-1).name } : null;
    },
    before,
    { timeout: 60000 },
  );
  const result = await h.jsonValue();
  if (result.file) assert.equal(result.file, name);
  return result;
}

test('what is not a PDF, or only part of one, is refused with a reason in the page language', async () => {
  const { page } = ctx;
  for (const [name, bytes] of Object.entries(notPdf())) {
    const result = await drop(page, name, bytes);
    assert.equal(result.refused, `PDF Edit Không thể mở "${name}": Tệp không phải PDF hợp lệ hoặc bị hỏng. Đồng ý`, name);
    await dismiss(page);
    assert.equal(await docTabs(page), 0, `${name}: no tab is left behind`);
  }
  // Nor a PDF worker for any of them.
  assert.equal(await workersLeft(page), 0);
});

test('a file the PDF reader gives up on is refused in the page language, with the technical detail', async () => {
  const { page } = ctx;
  const detail = { 'page-tree-loop.pdf': 'Pages tree contains circular reference.', 'page-tree-parent-loop.pdf': 'Pages tree contains circular reference.', 'unknown-encryption.pdf': 'unknown encryption method' };
  for (const [name, bytes] of Object.entries(unreadable())) {
    const result = await drop(page, name, bytes);
    assert.equal(result.refused, `PDF Edit Không thể mở "${name}": Trình chỉnh sửa không đọc được tệp PDF này: tệp có thể bị hỏng hoặc dùng tính năng chưa được hỗ trợ. (Chi tiết kỹ thuật: ${detail[name]}) Đồng ý`, name);
    await dismiss(page);
    assert.equal(await docTabs(page), 0, `${name}: no tab is left behind`);
  }
});

test('a file without pages is refused instead of opening an empty editor', async () => {
  const { page } = ctx;
  for (const [name, bytes] of Object.entries(noPages())) {
    const result = await drop(page, name, bytes);
    assert.equal(result.refused, `PDF Edit Không thể mở "${name}": Tệp không có trang nào. Đồng ý`, name);
    await dismiss(page);
    assert.equal(await docTabs(page), 0, `${name}: no tab is left behind`);
  }
});

test('running out of memory while a file is read is said in plain words', async () => {
  const { page } = ctx;
  // What Chromium throws when a buffer of this size cannot be had.
  await page.evaluate(() => {
    window.__arrayBuffer = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = () => Promise.reject(new RangeError('Array buffer allocation failed'));
  });
  try {
    const result = await drop(page, 'too-big.pdf', manyPages(1));
    assert.match(result.refused || '', /^PDF Edit Không thể mở "too-big\.pdf": Trình duyệt không đủ bộ nhớ cho tệp này\. Hãy đóng bớt các tab và tài liệu khác rồi thử lại/);
    assert.doesNotMatch(result.refused, /allocation failed/);
    await dismiss(page);
  } finally {
    await page.evaluate(() => {
      File.prototype.arrayBuffer = window.__arrayBuffer;
    });
  }
  assert.equal(await docTabs(page), 0);
});

test('damaged and strange files that open can be changed and downloaded', async () => {
  const { page } = ctx;
  const start = await free(page);
  const files = Object.entries(repairable());
  for (const [name, bytes] of files) {
    assert.deepEqual(await drop(page, name, bytes), { pages: 1 }, name);
    // The page is drawn, on a canvas the browser can hold.
    const canvas = await page.$eval(`${ACTIVE} .page canvas`, (c) => ({ w: c.width, h: c.height }));
    assert.ok(canvas.w >= 1 && canvas.h >= 1 && canvas.w <= 4096 && canvas.h <= 4096, `${name}: canvas ${canvas.w} x ${canvas.h}`);
    const result = await changeAndDownload(page, name);
    assert.deepEqual(result, { file: name }, name);
    const out = await PDFDocument.load(fs.readFileSync(await waitDownload(ctx, name)));
    assert.equal(out.getPageCount(), 1, name);
    assert.equal(out.getPage(0).getRotation().angle, 90, `${name}: the rotation is in the file`);
    await closeAll(page);
  }
  assert.equal(await free(page), start - files.length, 'one page charged for each');
});

test('when a file cannot be written back the editor says so, hands nothing over and charges nothing', async () => {
  const { page } = ctx;
  const start = await free(page);
  const handed = await page.evaluate(() => window.api.test.downloads().length);
  for (const [name, bytes] of Object.entries(unwritable())) {
    const opened = await drop(page, name, bytes);
    assert.ok(opened.pages >= 1, `${name}: ${JSON.stringify(opened)}`);
    const result = await changeAndDownload(page, name);
    assert.match(result.refused || '', /^PDF Edit Không thể tạo tệp: Đã xảy ra lỗi ngoài dự kiến\. \(Chi tiết kỹ thuật: .+\) Tệp gốc có thể có cấu trúc không chuẩn: hãy thử in tệp ra PDF mới bằng một trình đọc PDF khác rồi mở tệp mới ở đây\. Chưa có trang nào bị trừ cho lần tải này\. Đồng ý$/, name);
    await dismiss(page);
    await closeAll(page);
  }
  assert.equal(await page.evaluate(() => window.api.test.downloads().length), handed, 'nothing was downloaded');
  assert.equal(await free(page), start, 'nothing was charged');
});

test('a page that takes minutes to draw does not block the editor', async () => {
  const { page } = ctx;
  assert.deepEqual(await drop(page, 'slow-page.pdf', slowPage(), { drawn: false }), { pages: 1 });
  // The page is still being drawn (by the PDF worker); the tab answers at once.
  for (let i = 0; i < 4; i++) {
    const t0 = Date.now();
    assert.equal(await page.evaluate(() => document.querySelectorAll('.doc-view:not(.hidden) .page').length), 1);
    assert.ok(Date.now() - t0 < 2000, `the page answered after ${Date.now() - t0} ms`);
    await page.waitForTimeout(400);
  }
  await page.click('.ribbon-tab[data-rtab="page"]');
  await page.waitForSelector(`${ACTIVE} .org-item`);
  await page.click('.ribbon-tab[data-rtab="home"]');
  // Closing the document stops the work: its worker is gone.
  await closeAll(page);
  await page.waitForFunction(() => window.__app.active === window.__app.homeTab, null, { timeout: 5000 });
  assert.equal(await workersLeft(page), 0, 'the worker of the closed document was stopped');
  // Another document opens and is drawn as usual.
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  await closeAll(page);
});

test('a document of 1,500 pages opens, shows its last page and downloads', async () => {
  const { page } = ctx;
  const file = path.join(DIR, 'pages-1500.pdf');
  fs.writeFileSync(file, manyPages(1500));
  const start = await free(page);
  let t0 = Date.now();
  await openDoc(page, file);
  assert.equal(await page.evaluate(() => window.__app.activeDoc.session.state.pages.length), 1500);
  const opened = Date.now() - t0;
  await page.evaluate(() => window.__app.activeDoc.viewer.goToIndex(1499));
  await page.waitForFunction(() => {
    const pages = document.querySelectorAll('.doc-view:not(.hidden) .page');
    return pages.length === 1500 && pages[1499].querySelector('canvas') && /Page 1500 of 1500/.test(pages[1499].textContent);
  }, null, { timeout: 30000 });
  t0 = Date.now();
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.session.rotatePages([d.session.state.pages[1499].uid], 90);
  });
  await page.click('.download-btn');
  const out = fs.readFileSync(await waitDownload(ctx, 'pages-1500.pdf', 120000));
  const saved = Date.now() - t0;
  const doc = await PDFDocument.load(out);
  assert.equal(doc.getPageCount(), 1500);
  assert.equal(doc.getPage(1499).getRotation().angle, 90);
  assert.equal(doc.getPage(0).getRotation().angle, 0);
  if (hasPoppler()) assert.match(pdfText(out, { page: 1500 }), /Page 1500 of 1500/);
  await page.waitForFunction(() => !window.__app.activeDoc.session.dirty && !document.querySelector('.busy'), null, { timeout: 60000 });
  assert.equal(await free(page), start - 1500);
  // Generous limits: about 1 s to open and 1.5 s to download on a laptop.
  assert.ok(opened < 60000 && saved < 120000, `opened in ${opened} ms, downloaded in ${saved} ms`);
  await closeAll(page);
});

test('a scan of more than 100 MB picked with the file dialog downloads whole', async () => {
  const { page } = ctx;
  const file = path.join(DIR, 'scan-112mb.pdf');
  fs.writeFileSync(file, scanLike(56));
  const size = fs.statSync(file).size;
  assert.ok(size > 105 * 1024 * 1024, `${size} bytes`);
  const start = await free(page);
  await page.click('.tab-home');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.home-card[data-action="open"]')]);
  await chooser.setFiles(file);
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'scan-112mb.pdf' && window.__app.activeDoc.session.state.pages.length === 56, null, { timeout: 120000 });
  await page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 60000 });
  // The picture of the page is on the canvas (not a blank page).
  await page.waitForFunction(
    () => {
      const c = document.querySelector('.doc-view:not(.hidden) .page canvas');
      const px = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
      return px[3] === 255 && px[0] < 250;
    },
    null,
    { timeout: 30000 },
  );
  assert.deepEqual(await changeAndDownload(page, 'scan-112mb.pdf'), { file: 'scan-112mb.pdf' });
  const out = await waitDownload(ctx, 'scan-112mb.pdf', 180000);
  const outSize = fs.statSync(out).size;
  assert.ok(Math.abs(outSize - size) < size * 0.02, `downloaded ${outSize} bytes of ${size}`);
  if (hasPoppler()) {
    const info = execFileSync('pdfinfo', [out], { encoding: 'utf8' });
    assert.match(info, /Pages:\s+56\b/);
    assert.match(info, /Page rot:\s+90\b/);
  }
  assert.equal(await free(page), start - 56);
  await closeAll(page);
  fs.rmSync(file, { force: true });
  fs.rmSync(out, { force: true });
});

test('closing a document gives its memory back', async () => {
  const { page, context } = ctx;
  // 20 MB of pictures on 10 pages.
  const file = path.join(DIR, 'scan-20mb.pdf');
  fs.writeFileSync(file, scanLike(10));
  const mb = fs.statSync(file).size / 1048576;
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const measure = async () => {
    for (let i = 0; i < 3; i++) {
      await cdp.send('HeapProfiler.collectGarbage');
      await page.waitForTimeout(100);
    }
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    const heap = await cdp.send('Runtime.getHeapUsage');
    // Memory of array buffers (where the bytes of a file are kept), in MB.
    return { buffers: (heap.backingStorageSize || 0) / 1048576, nodes: m.Nodes, listeners: m.JSEventListeners };
  };
  await closeAll(page);
  await page.click('.tab-home');
  const idle = await measure();
  const after = [];
  let open;
  for (let round = 0; round < 5; round++) {
    await openDoc(page, file);
    await page.waitForTimeout(300);
    if (!open) open = await measure();
    await closeAll(page);
    await page.waitForTimeout(300);
    after.push(await measure());
  }
  assert.ok(open.buffers - idle.buffers > mb * 0.9, `the test sees the file in memory while it is open (${open.buffers.toFixed(1)} MB against ${idle.buffers.toFixed(1)} MB)`);
  const perDoc = { nodes: open.nodes - idle.nodes, listeners: open.listeners - idle.listeners };
  assert.ok(perDoc.nodes > 200 && perDoc.listeners > 50, JSON.stringify(perDoc));
  const last = after.at(-1);
  const report = `idle ${JSON.stringify(idle)}, open ${JSON.stringify(open)}, after each close ${JSON.stringify(after)}`;
  // Five documents were opened and closed: not even one of them may still be held.
  assert.ok(last.buffers - idle.buffers < mb * 0.5, `the bytes of closed files are released: ${report}`);
  assert.ok(last.nodes - idle.nodes < perDoc.nodes * 0.5, `the pages of closed documents are released: ${report}`);
  assert.ok(last.listeners - idle.listeners < perDoc.listeners * 0.5, `their event listeners too: ${report}`);
  assert.equal(await workersLeft(page), 0, 'no PDF worker is left running');
  await cdp.detach();
});

// pdf.js keeps the decoded pictures of a page for the next time it is drawn.
// Without letting go of them a scan of 60 pages, looked through once, took
// more than 1 GB, which a phone does not give to a tab.
test('looking through a scan does not keep the pictures of every page in memory', async () => {
  const { page } = ctx;
  const count = 24;
  const file = path.join(DIR, 'scan-24.pdf');
  fs.writeFileSync(file, scanLike(count, 700));
  await closeAll(page);
  // (the refusals of the tests before are in the log)
  const before = appErrors(ctx.logs).length;
  await page.evaluate(() => {
    window.__let = 0;
    window.__close ??= ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function close() {
      // (the thumbnails, bitmaps of the editor itself, are smaller)
      if (this.width === 700) window.__let++;
      return window.__close.call(this);
    };
  });
  try {
    await openDoc(page, file);
    const drawn = await page.evaluate(async () => {
      const { viewer } = window.__app.activeDoc;
      const seen = new Set();
      const v = viewer.container;
      const until = Date.now() + 40000;
      for (let i = 0; i < viewer.order.length; i++) {
        v.scrollTop = viewer.positions[i].top;
        while (!viewer.pageViewAt(i).renderedKey && Date.now() < until) await new Promise((r) => setTimeout(r, 20));
        if (viewer.pageViewAt(i).renderedKey) seen.add(i);
      }
      await new Promise((r) => setTimeout(r, 500));
      return { pages: seen.size, shown: v.querySelectorAll('canvas.page-canvas').length, let: window.__let };
    });
    assert.ok(drawn.pages === count, `every page was drawn: ${JSON.stringify(drawn)}`);
    assert.ok(drawn.shown < count / 2, `only the pages near the window are kept drawn: ${JSON.stringify(drawn)}`);
    assert.ok(drawn.let >= count - drawn.shown, `the pictures of the others are gone: ${JSON.stringify(drawn)}`);
    // A page that was let go of is drawn again when it comes back.
    await page.evaluate(() => (window.__app.activeDoc.viewer.container.scrollTop = 0));
    await waitUntil(page, () => !!window.__app.activeDoc.viewer.pageViewAt(0).renderedKey);
    assert.deepEqual(appErrors(ctx.logs).slice(before), []);
  } finally {
    await page.evaluate(() => (ImageBitmap.prototype.close = window.__close));
    await closeAll(page);
    fs.rmSync(file, { force: true });
  }
});

test('a document closed while it is still being opened goes quietly and takes no other tab with it', async () => {
  // Its own window: every line of the console counts here.
  const other = await launchApp({ server });
  try {
    const page = other.page;
    // Another document is open, with a change that was not downloaded yet.
    await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
    await page.evaluate(() => {
      const d = window.__app.activeDoc;
      d.session.rotatePages([d.session.state.pages[0].uid], 90);
    });
    const file = path.join(DIR, 'pages-300.pdf');
    fs.writeFileSync(file, manyPages(300));
    // Closed the instant its tab appears (its first page is being read then:
    // with a large file that takes long enough to click), when its pages
    // are laid out, and when the first page is drawn.
    for (const when of ['tab', 'pages', 'tab', 'drawn', 'pages']) {
      await page.evaluate(
        async ({ u, when }) => {
          const app = window.__app;
          const mine = (tab) => tab.kind === 'doc' && tab.view.session.name === 'pages-300.pdf';
          if (when === 'tab') {
            const activate = app.activate;
            app.activate = function (tab) {
              activate.call(app, tab);
              if (!mine(tab)) return;
              app.activate = activate;
              queueMicrotask(() => app.closeTab(tab));
            };
          }
          const opening = app.openPaths([u]);
          if (when !== 'tab') {
            const there = () => app.active && mine(app.active) && !!document.querySelector(`.doc-view:not(.hidden) .page${when === 'drawn' ? ' canvas' : ''}`);
            while (!there()) await new Promise((r) => setTimeout(r, 0));
            await app.closeTab(app.active);
          }
          await opening;
        },
        { u: fileUrl(file), when },
      );
      await page.waitForTimeout(300);
      const state = await page.evaluate(() => ({
        tabs: window.__app.tabs.map((t) => (t.kind === 'home' ? 'home' : t.view.session.name)),
        notice: document.querySelector('.modal') ? document.querySelector('.modal').innerText : null,
        shown: window.__app.activeDoc ? window.__app.activeDoc.session.name : 'home',
        views: document.querySelectorAll('.doc-view').length,
      }));
      // No "cannot open" notice, the home tab and the other document are still there, and one of them is shown.
      assert.deepEqual(state, { tabs: ['home', 'standard.pdf'], notice: null, shown: 'standard.pdf', views: 1 }, `closed at "${when}"`);
    }
    assert.equal(await page.evaluate(() => window.__app.activeDoc.session.dirty && window.__app.activeDoc.session.state.pages[0].rotate), 90, 'the change of the other document is kept');
    // Only the worker of the document that is still open is running.
    const t0 = Date.now();
    while (page.workers().length > 1 && Date.now() - t0 < 10000) await page.waitForTimeout(100);
    assert.equal(page.workers().length, 1);
    assert.deepEqual(appErrors(other.logs), []);
  } finally {
    await other.close();
  }
});

test('nothing went wrong beyond what the editor reported', () => {
  // Refused files and failed downloads are logged by the editor (console.error);
  // an exception nobody caught would be a bug.
  const uncaught = ctx.logs.filter((l) => /^\[pageerror\]|\[unhandledrejection\]/.test(l));
  assert.deepEqual(uncaught, []);
  assert.ok(appErrors(ctx.logs).length > 0, 'the refusals were logged');
});
