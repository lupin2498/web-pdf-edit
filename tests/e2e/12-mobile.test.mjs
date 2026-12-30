// The editor on a phone (iPhone 13 emulation, touch input).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchApp, closeBrowser, ensureFixtures, FIXTURES, ACTIVE, devices, openDoc, touchDoc, downloadCount, waitNewDownload, appErrors } from './launch.mjs';

let ctx;
let cdp;
before(async () => {
  await ensureFixtures();
  ctx = await launchApp({ context: { ...devices['iPhone 13'] } });
  cdp = await ctx.context.newCDPSession(ctx.page);
  await openDoc(ctx.page, path.join(FIXTURES, 'ten-pages.pdf'));
});
after(async () => {
  await ctx?.close();
  await closeBrowser();
});

const scale = (page) => page.evaluate(() => window.__app.activeDoc.viewer.scale);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

test('the side panels start closed and nothing overflows the screen', async () => {
  const { page } = ctx;
  assert.equal(await page.$eval(`${ACTIVE} .side-panel`, (e) => e.classList.contains('hidden')), true);
  assert.equal(await page.$eval(`${ACTIVE} .props-panel`, (e) => e.classList.contains('hidden')), true);
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(sw <= cw, `${sw} > ${cw}`);
  // The page uses most of the width.
  const box = await page.locator(`${ACTIVE} .page`).first().boundingBox();
  assert.ok(box.width > cw * 0.8, `page is ${box.width}px wide`);
});

test('the download button stays visible and downloads the edited file', async () => {
  const { page } = ctx;
  await touchDoc(page);
  const btn = page.locator('.download-btn');
  await btn.waitFor({ state: 'visible' });
  const b = await btn.boundingBox();
  const cw = await page.evaluate(() => document.documentElement.clientWidth);
  assert.ok(b.x >= 0 && b.x + b.width <= cw + 1, `download button at ${b.x}..${b.x + b.width}`);
  const before = downloadCount(ctx, 'ten-pages.pdf');
  await btn.tap();
  await waitNewDownload(ctx, 'ten-pages.pdf', before);
});

test('the thumbnails open over the document and close when a page is picked', async () => {
  const { page } = ctx;
  await page.tap(`${ACTIVE} .rail-btn[data-panel="thumbnails"]`);
  await page.waitForSelector(`${ACTIVE} .side-panel:not(.hidden) .thumb canvas, ${ACTIVE} .side-panel:not(.hidden) .thumb img`, { timeout: 15000 });
  assert.equal(await page.$eval(`${ACTIVE} .side-panel`, (e) => getComputedStyle(e).position), 'absolute');
  await page.locator(`${ACTIVE} .side-panel .thumb`).nth(2).tap();
  await page.waitForFunction((sel) => document.querySelector(sel).classList.contains('hidden'), `${ACTIVE} .side-panel`, { timeout: 5000 });
  await page.waitForFunction(() => window.__app.activeDoc.viewer.currentIndex === 2, null, { timeout: 5000 });
});

test('pinching with two fingers zooms the document', async () => {
  const { page } = ctx;
  const s0 = await scale(page);
  const y = 420;
  await touch('touchStart', [
    [150, y],
    [240, y],
  ]);
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', [
      [150 - i * 12, y],
      [240 + i * 12, y],
    ]);
    await page.waitForTimeout(30);
  }
  await touch('touchEnd', []);
  await page.waitForTimeout(300);
  const s1 = await scale(page);
  assert.ok(s1 > s0 * 1.4, `scale ${s0} -> ${s1}`);
  // The page itself did not zoom.
  assert.equal(await page.evaluate(() => window.visualViewport.scale), 1);
  // Pinching in again.
  await touch('touchStart', [
    [80, y],
    [310, y],
  ]);
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', [
      [80 + i * 15, y],
      [310 - i * 15, y],
    ]);
    await page.waitForTimeout(30);
  }
  await touch('touchEnd', []);
  await page.waitForTimeout(300);
  assert.ok((await scale(page)) < s1, 'zoomed out');
});

test('with the hand tool, a tap does not block scrolling', async () => {
  const { page } = ctx;
  await page.tap('.rb-btn[data-cmd="hand"]');
  await page.waitForFunction(() => window.__app.activeDoc.tools.tool === 'hand');
  const viewer = `${ACTIVE} .viewer`;
  const box = await page.locator(viewer).boundingBox();
  await page.tap(viewer, { position: { x: box.width / 2, y: box.height / 2 } });
  assert.equal(await page.$eval(viewer, (e) => e.classList.contains('panning')), false);
  // A one-finger drag scrolls the document natively.
  const top0 = await page.$eval(viewer, (e) => e.scrollTop);
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height * 0.7);
  await touch('touchStart', [[x, y]]);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [[x, y - i * 30]]);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd', []);
  await page.waitForTimeout(500);
  const top1 = await page.$eval(viewer, (e) => e.scrollTop);
  assert.ok(top1 > top0 + 100, `scrollTop ${top0} -> ${top1}`);
  assert.equal(await page.$eval(viewer, (e) => e.classList.contains('panning')), false);
});

test('the paywall fits the phone screen', async () => {
  const { page } = ctx;
  await page.tap('.buy-btn');
  await page.waitForSelector('.modal.paywall .pw-pack');
  const cw = await page.evaluate(() => document.documentElement.clientWidth);
  const box = await page.locator('.modal.paywall').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= cw, `paywall ${box.x}..${box.x + box.width} on ${cw}`);
  const pay = page.locator('.modal.paywall [data-id="pay"]');
  await pay.scrollIntoViewIfNeeded();
  assert.equal(await pay.isVisible(), true);
  await page.tap('.modal.paywall [data-id="later"]');
  await page.waitForSelector('.modal.paywall', { state: 'detached' });
});

/** Things to tap that are smaller than `min` px one way: "selector WxH name". */
const smallTargets = (page, min, root = 'body') =>
  page.evaluate(
    ({ min, root }) => {
      const out = [];
      for (const el of document.querySelector(root).querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=radio]')) {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (!r.width || !r.height || cs.visibility === 'hidden' || el.disabled || el.closest('.hidden, [hidden]')) continue;
        // A link inside a sentence is as high as its line (exempt in WCAG 2.5.8).
        if (el.tagName === 'A' && cs.display === 'inline' && el.closest('p, li, small, td, dd')) continue;
        if (r.width < min || r.height < min) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/).filter(Boolean).slice(0, 2).join('.')} ${Math.round(r.width)}x${Math.round(r.height)} ${(el.getAttribute('aria-label') || el.textContent.trim() || el.getAttribute('title') || '').replace(/\s+/g, ' ').slice(0, 30)}`);
      }
      return out;
    },
    { min, root },
  );

test('nothing to tap is smaller than 24 px, and the buttons of a purchase are 44 px high', async () => {
  const { page } = ctx;
  // The editor with a document open: title bar, ribbon, side rail, status bar.
  assert.deepEqual(await smallTargets(page, 24), []);
  // The search, properties and settings buttons keep their size next to the ribbon tabs.
  assert.deepEqual(await page.$$eval('.ribbon-tabs .icon-btn', (els) => els.map((e) => Math.round(e.getBoundingClientRect().width))), [28, 28, 28]);
  // The purchase dialog.
  await page.click('.buy-btn');
  await page.waitForSelector('.modal.paywall .pw-pack');
  // (the dialog grows into place: measured once it stands still)
  await page.waitForFunction(() => document.querySelector('.modal.paywall').getAnimations().every((a) => a.playState === 'finished'));
  assert.deepEqual(await smallTargets(page, 24, '.modal.paywall'), []);
  const heights = await page.$$eval('.modal.paywall .pw-actions .btn', (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  assert.ok(heights.length >= 2 && heights.every((h) => h >= 44), `buttons of the purchase dialog: ${heights}`);
  // The dialog still fits the screen and its buttons can be reached.
  const box = await page.locator('.modal.paywall').boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 844 + 1, JSON.stringify(box));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal.paywall', { state: 'detached' });
  // The home screen of the editor.
  await page.click('.tab-home');
  assert.deepEqual(await smallTargets(page, 24), []);
  await page.click('.tab:not(.tab-home)');
});

test('with a notch and a home indicator the controls stay in the safe area', async () => {
  // iPhone 13 in landscape: notch and rounded corners left and right, home indicator below.
  const other = await launchApp({ context: { ...devices['iPhone 13 landscape'] }, files: [path.join(FIXTURES, 'standard.pdf')] });
  try {
    const { page } = other;
    const s = await other.context.newCDPSession(page);
    const check = async (insets) => {
      await s.send('Emulation.setSafeAreaInsetsOverride', { insets });
      await page.waitForTimeout(200);
      const r = await page.evaluate(() => {
        // The part of a control that can be seen: clipped by scrolling bars (the ribbon scrolls sideways).
        const visible = (e) => {
          if (getComputedStyle(e).visibility === 'hidden') return null;
          let { left, top, right, bottom } = e.getBoundingClientRect();
          for (let a = e.parentElement; a; a = a.parentElement) {
            const st = getComputedStyle(a);
            if (st.overflowX !== 'visible' || st.overflowY !== 'visible') {
              const c = a.getBoundingClientRect();
              left = Math.max(left, c.left);
              top = Math.max(top, c.top);
              right = Math.min(right, c.right);
              bottom = Math.min(bottom, c.bottom);
            }
          }
          return right - left > 1 && bottom - top > 1 ? { left, top, right, bottom } : null;
        };
        const sel = '.titlebar a, .titlebar button, .ribbon button, .doc-view:not(.hidden) .rail-btn, .doc-view:not(.hidden) .statusbar button, .doc-view:not(.hidden) .statusbar input, .doc-view:not(.hidden) .statusbar select';
        const boxes = [...document.querySelectorAll(sel)].map((e) => ({ name: e.getAttribute('aria-label') || e.textContent.trim().slice(0, 20) || e.className, b: visible(e) })).filter((x) => x.b);
        return { w: innerWidth, h: innerHeight, boxes: boxes.map(({ name, b }) => ({ name, l: b.left, t: b.top, r: b.right, btm: b.bottom })) };
      });
      const out = r.boxes.filter((b) => b.l < insets.left - 0.5 || b.r > r.w - insets.right + 0.5 || b.t < insets.top - 0.5 || b.btm > r.h - insets.bottom + 0.5);
      assert.deepEqual(out.map((b) => b.name), [], JSON.stringify(insets));
      assert.ok(r.boxes.length > 15, `checked ${r.boxes.length} controls`);
    };
    await check({ top: 0, left: 47, right: 47, bottom: 21 });
    // Portrait, installed as an app: the status bar area at the top.
    await page.setViewportSize({ width: 390, height: 664 });
    await check({ top: 47, left: 0, right: 0, bottom: 34 });
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assert.ok(sw <= cw, `${sw} > ${cw}`);
    assert.deepEqual(appErrors(other.logs), []);
  } finally {
    await other.close();
  }
});

test('a tap on a ribbon button that is cut by the edge of the screen does not move the ribbon under the finger', async () => {
  const { page } = ctx;
  const was = await page.evaluate(() => {
    const tool = window.__app.activeDoc.tools.tool;
    window.__app.activeDoc.setTool('select');
    return tool;
  });
  await page.waitForFunction(() => !document.querySelector('.rb-btn.active:not([data-cmd="select"])'), null, { timeout: 5000 });
  // The ribbon is wider than the phone and is scrolled sideways. A tool
  // further along it is cut by the left edge: 24 px of its button show.
  const before = await page.evaluate(() => {
    const body = document.querySelector('.ribbon-body');
    const max = body.scrollWidth - body.clientWidth;
    for (const cmd of ['highlight', 'addText']) {
      const btn = document.querySelector(`.rb-btn[data-cmd="${cmd}"]`);
      const to = body.scrollLeft + btn.getBoundingClientRect().right - body.getBoundingClientRect().left - 24;
      if (to < 150 || to > max) continue;
      body.scrollLeft = to;
      const r = btn.getBoundingClientRect();
      return { cmd, scroll: Math.round(body.scrollLeft), from: Math.round(r.left), to: Math.round(r.right), y: Math.round(r.top + r.height / 2) };
    }
    return null;
  });
  assert.ok(before && before.from < 0 && before.to >= 20, `a tool button is cut by the edge: ${JSON.stringify(before)}`);
  await touch('touchStart', [[before.to - 10, before.y]]);
  await page.waitForTimeout(70);
  await touch('touchEnd', []);
  // The ribbon is drawn anew with the tool switched on - and is where it was
  // (giving the focus back to the new button used to scroll that button to
  // the middle: the strip jumped, and a second tap hit another button).
  await page.waitForFunction((cmd) => window.__app.activeDoc.tools.tool === cmd && document.querySelector(`.rb-btn[data-cmd="${cmd}"]`).classList.contains('active'), before.cmd, { timeout: 5000 });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => Math.round(document.querySelector('.ribbon-body').scrollLeft)), before.scroll);
  await page.evaluate((tool) => {
    window.__app.activeDoc.setTool(tool);
    document.querySelector('.ribbon-body').scrollLeft = 0;
  }, was);
});

test('a finger moves an object that is selected, and the page does not scroll away under it', async () => {
  const { page } = ctx;
  // A filled rectangle on the first page (put there directly; drawing with a
  // finger is not what is tried here), and the select tool.
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.setTool('select');
    document.querySelector('.doc-view:not(.hidden) .viewer').scrollTop = 0;
    d.session.addObject(d.session.state.pages[0].uid, { type: 'rect', rect: [150, 300, 400, 520], stroke: [0.9, 0.1, 0.1], fill: [1, 1, 0.6], width: 2, opacity: 1 });
  });
  // Where it is on the screen (measured there: the page may be turned).
  const where = () =>
    page.evaluate((sel) => {
      const el = [...document.querySelectorAll(`${sel} .page .obj.rect-obj`)].at(-1);
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(document.querySelector(`${sel} .viewer`).scrollTop) };
    }, ACTIVE);
  await page.waitForSelector(`${ACTIVE} .page .obj.rect-obj`, { timeout: 5000 });
  const before = await where();
  // A tap selects it; then the finger goes down on it again and drags.
  await touch('touchStart', [[before.x, before.y]]);
  await page.waitForTimeout(70);
  await touch('touchEnd', []);
  await page.waitForSelector(`${ACTIVE} .sel-box .move-area`, { timeout: 5000 });
  await touch('touchStart', [[before.x, before.y]]);
  await page.waitForTimeout(80);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [[before.x + 5 * i, before.y + 4 * i]]);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(60);
  await touch('touchEnd', []);
  await page.waitForTimeout(400);
  const after = await where();
  assert.ok(Math.abs(after.x - before.x - 50) <= 4 && Math.abs(after.y - before.y - 40) <= 4, `the rectangle went with the finger (50 px right, 40 px down): ${JSON.stringify({ before, after })}`);
  assert.deepEqual([after.w, after.h], [before.w, before.h], 'its size is kept');
  assert.equal(after.top, before.top, 'the page did not scroll');
  // (one step to undo for the move, one for the rectangle itself)
  await page.evaluate(() => window.__app.undo());
  await page.evaluate(() => window.__app.undo());
  assert.equal(await page.locator(`${ACTIVE} .page .obj.rect-obj`).count(), 0);
});

test('a finger that lands a little beside a line, a border or a line of text still catches it', async () => {
  const { page } = ctx;
  // An empty rectangle, a line and one line of text on the second page (put
  // there directly; that page is upright), as wide as the screen, the select tool.
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    const second = d.session.state.pages[1];
    d.setTool('select');
    d.viewer.setZoomMode('page-width');
    d.session.addObject(second.uid, { type: 'rect', rect: [120, 560, 300, 680], stroke: [0.9, 0.1, 0.1], fill: null, width: 2, opacity: 1 });
    d.session.addObject(second.uid, { type: 'line', p1: [120, 420], p2: [300, 420], stroke: [0.9, 0.1, 0.1], width: 2, opacity: 1 });
    d.session.addObject(second.uid, { type: 'text', rect: [120, 280, 190, 296], text: 'Keo toi di', size: 12, font: { family: 'Liberation Sans', bold: false, italic: false }, color: [0, 0, 0], align: 'left', wrap: false });
    d.viewer.goToIndex(1);
  });
  const second = `${ACTIVE} .page >> nth=1`;
  await page.locator(second).locator('.obj.text-obj').waitFor({ timeout: 5000 });
  // (zooming and scrolling lay the pages out again: wait until the objects stay put)
  const places = () => page.locator(second).locator('.obj').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round).join(','); }).join(' '));
  let last = '';
  for (let i = 0; i < 40; i++) {
    const now = await places();
    if (now === last && i > 2) break;
    last = now;
    await page.waitForTimeout(150);
  }
  const box = (cls) =>
    page.locator(second).locator(`.obj.${cls}`).evaluate((el) => {
      const shape = el.querySelector('rect, line') || el;
      const r = shape.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  const selectedType = () =>
    page.evaluate(() => {
      const o = window.__app.activeDoc.overlay.selectedObject();
      return o ? o.type : null;
    });
  const tap = async (x, y) => {
    await touch('touchStart', [[x, y]]);
    await page.waitForTimeout(70);
    await touch('touchEnd', []);
    await page.waitForTimeout(250);
  };
  const none = async () => {
    await page.evaluate(() => window.__app.activeDoc.overlay.clearSelection());
    await page.waitForSelector(`${ACTIVE} .sel-box`, { state: 'detached', timeout: 5000 });
  };
  // 9 px beside the left border of the rectangle, 9 px above the line.
  const rect = await box('rect-obj');
  await tap(rect.left - 9, rect.y);
  assert.equal(await selectedType(), 'rect');
  await none();
  const line = await box('line-obj');
  await tap(line.x, line.y - 9);
  assert.equal(await selectedType(), 'line');
  await none();
  // 6 px below the line of text (which is some 8 px high here): selected,
  // and then moved by a finger that goes down at that same spot.
  const text = await box('text-obj');
  assert.ok(text.bottom - text.top < 14, `the line of text is small on the screen: ${JSON.stringify(text)}`);
  await tap(text.x, text.bottom + 6);
  assert.equal(await selectedType(), 'text');
  await touch('touchStart', [[text.x, text.bottom + 6]]);
  await page.waitForTimeout(80);
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', [[text.x + 5 * i, text.bottom + 6 + 5 * i]]);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(60);
  await touch('touchEnd', []);
  await page.waitForTimeout(400);
  const moved = await box('text-obj');
  assert.ok(Math.abs(moved.x - text.x - 40) <= 4 && Math.abs(moved.y - text.y - 40) <= 4, `the text went with the finger: ${JSON.stringify({ from: [text.x, text.y], to: [moved.x, moved.y] })}`);
  // (the three objects and the move are taken back)
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) window.__app.undo();
    window.__app.activeDoc.viewer.goToIndex(0);
  });
  assert.equal(await page.locator(second).locator('.obj').count(), 0);
});

test('with the highlight tool a finger dragged over text marks it, and beside the text the page still scrolls', async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.viewer.setZoomMode('page-width');
    d.viewer.goToIndex(1);
    d.setTool('highlight');
  });
  const second = `${ACTIVE} .page >> nth=1`;
  await page.locator(second).locator('.textLayer span').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
  // The longest piece of text on that page, from its first letters to its last.
  const piece = await page.locator(second).locator('.textLayer span').evaluateAll((els) => {
    const el = els.filter((e) => e.textContent.trim().length > 5).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    const r = el.getBoundingClientRect();
    return { text: el.textContent, left: r.left, right: r.right, y: r.top + r.height / 2 };
  });
  const marks = () => page.evaluate(() => window.__app.activeDoc.session.state.pages[1].objects.filter((o) => o.type === 'highlight').map((o) => o.text));
  assert.deepEqual(await marks(), []);
  await touch('touchStart', [[piece.left + 3, piece.y]]);
  await page.waitForTimeout(80);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [[piece.left + 3 + ((piece.right - piece.left - 6) * i) / 10, piece.y]]);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(60);
  await touch('touchEnd', []);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages[1].objects.some((o) => o.type === 'highlight'), null, { timeout: 5000 });
  const [marked] = await marks();
  assert.ok(piece.text.includes(marked.trim()) && marked.trim().length >= piece.text.trim().length - 4, `marked ${JSON.stringify(marked)} of ${JSON.stringify(piece.text)}`);
  // A finger that goes down beside the text scrolls the page, and marks nothing.
  const viewer = `${ACTIVE} .viewer`;
  const top = await page.$eval(viewer, (e) => e.scrollTop);
  const free = await page.locator(second).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const spans = [...el.querySelectorAll('.textLayer span')].map((s) => s.getBoundingClientRect());
    // (a spot of the page with no text within 30 px, as low as the screen shows)
    for (let y = Math.min(r.bottom, innerHeight) - 30; y > r.top + 30; y -= 20) {
      const x = r.left + r.width / 2;
      if (!spans.some((q) => x > q.left - 30 && x < q.right + 30 && y > q.top - 30 && y < q.bottom + 30)) return { x, y };
    }
    return null;
  });
  assert.ok(free, 'a spot without text on the page');
  await touch('touchStart', [[free.x, free.y]]);
  await page.waitForTimeout(60);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [[free.x, free.y - 12 * i]]);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd', []);
  await page.waitForFunction(([sel, t]) => document.querySelector(sel).scrollTop > t + 40, [viewer, top], { timeout: 5000 });
  assert.equal((await marks()).length, 1);
  await page.evaluate(() => {
    window.__app.undo();
    const d = window.__app.activeDoc;
    d.setTool('select');
    d.viewer.goToIndex(0);
  });
});

test('the handles of a selected line of text leave the text to the finger: any part of it moves it, a double tap opens it', async () => {
  const { page } = ctx;
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.setTool('select');
    d.viewer.setZoomMode('page-width');
    d.session.addObject(d.session.state.pages[1].uid, { type: 'text', rect: [120, 280, 190, 296], text: 'Keo toi di', size: 12, font: { family: 'Liberation Sans', bold: false, italic: false }, color: [0, 0, 0], align: 'left', wrap: false });
    d.viewer.goToIndex(1);
  });
  const second = `${ACTIVE} .page >> nth=1`;
  const text = page.locator(second).locator('.obj.text-obj');
  await text.waitFor({ timeout: 5000 });
  let last = '';
  for (let i = 0; i < 40; i++) {
    const now = JSON.stringify(await text.boundingBox());
    if (now === last && i > 2) break;
    last = now;
    await page.waitForTimeout(150);
  }
  const b = await text.boundingBox();
  assert.ok(b.height < 14, `the line of text is small on the screen: ${JSON.stringify(b)}`);
  const tap = async (x, y) => {
    await touch('touchStart', [[x, y]]);
    await page.waitForTimeout(70);
    await touch('touchEnd', []);
  };
  await tap(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForSelector(`${ACTIVE} .sel-box .move-area`, { timeout: 5000 });
  // Under both ends of the text and under its middle is the area it is moved
  // by, not a handle (the handles used to sit on the corners and covered it).
  const under = await page.evaluate((r) => [r.x + 2, r.x + r.width / 2, r.x + r.width - 2].map((x) => String(document.elementFromPoint(x, r.y + r.height / 2).className)), b);
  assert.deepEqual(under, ['move-area', 'move-area', 'move-area']);
  // Each handle takes a fingertip.
  const sizes = await page.$$eval(`${ACTIVE} .sel-box .handle`, (els) => els.map((e) => Math.round(Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))));
  assert.ok(sizes.length >= 4 && sizes.every((n) => n >= 24), `handles: ${sizes}`);
  // A double tap on the end of the text opens it for typing.
  await page.evaluate(() => window.__app.activeDoc.overlay.clearSelection());
  await page.waitForSelector(`${ACTIVE} .sel-box`, { state: 'detached', timeout: 5000 });
  // (a pause first: the browser counts taps that follow each other within
  // 300 ms, and the tap above must not be the first of this pair)
  await page.waitForTimeout(600);
  await tap(b.x + b.width - 3, b.y + b.height / 2);
  await page.waitForTimeout(150);
  await tap(b.x + b.width - 3, b.y + b.height / 2);
  await page.waitForFunction(() => !!window.__app.activeDoc.overlay.editing, null, { timeout: 5000 });
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.overlay.commitEditing();
    window.__app.undo();
    d.viewer.goToIndex(0);
  });
});

test('a signature is drawn with a finger on a pad that fits the phone, and the ink is under the finger', async () => {
  const { page } = ctx;
  const tapOn = async (selector) => {
    const at = await page.evaluate((sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
      el.scrollIntoView({ block: 'nearest', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, selector);
    await page.waitForTimeout(150);
    const again = await page.evaluate((sel) => {
      const r = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, selector);
    await touch('touchStart', [[again.x, again.y]]);
    await page.waitForTimeout(70);
    await touch('touchEnd', []);
    return at;
  };
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.setTool('select');
    d.viewer.setZoomMode('page-width');
    d.viewer.goToIndex(1);
  });
  await tapOn('.ribbon-tab[data-rtab="comment"]');
  await page.waitForSelector('.rb-btn[data-cmd="signature"]', { timeout: 5000 });
  await tapOn('.rb-btn[data-cmd="signature"]');
  await page.waitForSelector('.menu .menu-item', { timeout: 5000 });
  await tapOn('.menu .menu-item:last-child');
  await page.waitForSelector('.modal .sig-pad', { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector('.modal').getAnimations().every((a) => a.playState === 'finished'));
  // The pad is inside the dialog (it used to be 520 px wide whatever the screen, cut off at the right).
  const pad = await page.evaluate(() => {
    const r = document.querySelector('.modal .sig-pad').getBoundingClientRect();
    const m = document.querySelector('.modal').getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, modalRight: m.right };
  });
  assert.ok(pad.right <= pad.modalRight - 8, `the pad ends inside the dialog: ${JSON.stringify(pad)}`);
  // One stroke from 20 % to 80 % of its width, half way down.
  const y = pad.top + pad.height / 2;
  const from = pad.left + pad.width * 0.2;
  const to = pad.left + pad.width * 0.8;
  await touch('touchStart', [[from, y]]);
  await page.waitForTimeout(50);
  for (let i = 1; i <= 12; i++) {
    await touch('touchMove', [[from + ((to - from) * i) / 12, y]]);
    await page.waitForTimeout(12);
  }
  await touch('touchEnd', []);
  const ink = await page.evaluate(() => {
    const c = document.querySelector('.modal .sig-pad');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let minX = Infinity;
    let maxX = -1;
    let sumY = 0;
    let n = 0;
    for (let yy = 0; yy < c.height; yy += 2) {
      for (let xx = 0; xx < c.width; xx += 2) {
        if (d[(yy * c.width + xx) * 4 + 3] > 40) {
          minX = Math.min(minX, xx);
          maxX = Math.max(maxX, xx);
          sumY += yy;
          n += 1;
        }
      }
    }
    const r = c.getBoundingClientRect();
    return n ? { from: r.left + (minX * r.width) / c.width, to: r.left + (maxX * r.width) / c.width, y: r.top + ((sumY / n) * r.height) / c.height } : null;
  });
  assert.ok(ink && Math.abs(ink.from - from) <= 4 && Math.abs(ink.to - to) <= 4 && Math.abs(ink.y - y) <= 4, `the ink is where the finger went: ${JSON.stringify({ ink, from, to, y })}`);
  // Confirmed and put on the page with one more tap.
  // (a hand needs a moment to get from the pad to the button; a touch that
  // follows a fast stroke within a quarter of a second is not a tap for the browser)
  await page.waitForTimeout(600);
  await tapOn('.modal .btn.primary');
  await page.waitForSelector('.modal', { state: 'detached', timeout: 10000 });
  await page.waitForFunction(() => window.__app.activeDoc.tools.tool === 'signature', null, { timeout: 5000 });
  const second = await page.locator(`${ACTIVE} .page >> nth=1`).boundingBox();
  await touch('touchStart', [[second.x + second.width / 2, Math.max(second.y, 180) + 120]]);
  await page.waitForTimeout(70);
  await touch('touchEnd', []);
  await page.waitForFunction(() => window.__app.activeDoc.session.state.pages.some((p) => p.objects.some((o) => o.type === 'signature')), null, { timeout: 5000 });
  await page.evaluate(() => {
    window.__app.undo();
    const d = window.__app.activeDoc;
    d.setTool('select');
    d.viewer.goToIndex(0);
  });
  await tapOn('.ribbon-tab[data-rtab="home"]');
});

test('in Edit mode a finger scrolls and zooms the page from its text and its pictures; a tap opens them', async () => {
  const { page } = ctx;
  await openDoc(page, path.join(FIXTURES, 'images.pdf'));
  await page.evaluate(() => window.__app.activeDoc.setTool('edit'));
  const picture = page.locator(`${ACTIVE} .edit-image`).first();
  await picture.waitFor();
  await page.waitForTimeout(400);
  const viewer = `${ACTIVE} .viewer`;
  const state = () =>
    page.evaluate(() => {
      const d = window.__app.activeDoc;
      return { top: Math.round(d.viewer.container.scrollTop), typing: !!document.querySelector('.text-editor'), selected: !!document.querySelector('.edit-image.selected'), undo: d.session.undoStack.length, moved: d.session.state.pages.flatMap((p) => p.imageEdits || []).length };
    });
  const middle = async (locator) => {
    const b = await locator.boundingBox();
    return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)];
  };
  const swipe = async ([x, y], dy) => {
    await touch('touchStart', [[x, y]]);
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', [[x, y + (dy * i) / 10]]);
      await page.waitForTimeout(16);
    }
    await touch('touchEnd', []);
    await page.waitForTimeout(700);
  };
  const tap = async ([x, y]) => {
    await touch('touchStart', [[x, y]]);
    await page.waitForTimeout(70);
    await touch('touchEnd', []);
  };
  const back = () => page.$eval(viewer, (e) => (e.scrollTop = 0));
  // Scrolling from a picture and from a text.
  const text = page.locator(`${ACTIVE} .edit-block`).first();
  for (const what of [picture, text]) {
    await back();
    await page.waitForTimeout(200);
    const was = await state();
    await swipe(await middle(what), -120);
    const now = await state();
    assert.ok(now.top > was.top + 60, `the page scrolled: ${JSON.stringify({ was, now })}`);
    assert.deepEqual([now.typing, now.selected, now.undo, now.moved], [false, false, 0, 0]);
  }
  await back();
  await page.waitForTimeout(200);
  // Two fingers, the first of them on the text.
  const [x, y] = await middle(text);
  const s0 = await scale(page);
  await touch('touchStart', [[x, y]]);
  await touch('touchStart', [
    [x, y],
    [x + 60, y + 60],
  ]);
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', [
      [x, y],
      [x + 60 + i * 12, y + 60 + i * 12],
    ]);
    await page.waitForTimeout(30);
  }
  await touch('touchEnd', []);
  await page.waitForTimeout(500);
  assert.ok((await scale(page)) > s0 * 1.2, 'the page is larger');
  assert.equal((await state()).typing, false);
  await page.evaluate(() => window.__app.activeDoc.viewer.setZoomMode('page-width'));
  await back();
  await page.waitForTimeout(600);
  // A tap selects a picture; from then on the finger moves it.
  await tap(await middle(picture));
  await page.waitForSelector(`${ACTIVE} .edit-image.selected`, { timeout: 5000 });
  await page.waitForTimeout(200);
  assert.equal((await state()).moved, 0);
  await swipe(await middle(page.locator(`${ACTIVE} .edit-image.selected`)), 40);
  assert.deepEqual([(await state()).moved, (await state()).top], [1, 0]);
  // And a tap opens a text.
  await tap(await middle(text));
  await page.waitForSelector(`${ACTIVE} .text-editor`, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement.isContentEditable), true);
  await page.evaluate(() => {
    const d = window.__app.activeDoc;
    d.overlay.commitEditing();
    d.setTool('select');
  });
});

test('no errors were logged', () => {
  assert.deepEqual(appErrors(ctx.logs), []);
});
