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
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, OUT, ACTIVE, account, openDoc, fileUrl, waitDownload, appErrors } from './launch.mjs';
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
