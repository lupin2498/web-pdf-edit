// Every way a file leaves the editor waits for the charge of its pages.
//
// The server refuses every charge first (as it does at its hourly limit):
// whichever export is asked for, nothing may be downloaded or printed. Then
// it accepts again: each export delivers and costs exactly the pages that
// were not paid for yet. New documents (made from pictures, merged) and a
// flattened document are charged like any changed document, and a download
// that costs nothing leaves its pages unpaid.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { launchApp, startServer, closeBrowser, ensureFixtures, FIXTURES, OUT, ROOT, ACTIVE, account, openDoc, touchDoc, pressInDoc, queueDialog, clearToasts, appErrors } from './launch.mjs';

let server;
let ctx;
before(async () => {
  await ensureFixtures();
  server = await startServer({ FREE_PAGES: '60', PAYMENTS_TEST_MODE: '1' });
  ctx = await launchApp({ server });
  // Printing is counted instead of done, and so is every node that reaches
  // the area the browser prints.
  await ctx.page.evaluate(() => {
    window.__printed = 0;
    window.__printNodes = 0;
    window.print = () => {
      window.__printed++;
    };
    new MutationObserver((records) => {
      for (const r of records) window.__printNodes += r.addedNodes.length;
    }).observe(document.getElementById('print-container'), { childList: true, subtree: true });
  });
});
after(async () => {
  await ctx?.close();
  await server?.close();
  await closeBrowser();
});

const free = async (page) => (await account(page)).free.remaining;
const REFUSAL = { status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'rate_limited', message: 'Too many requests, please try again later' }) };

const dialogOk = async (page) => {
  await page.waitForSelector('.modal .btn.primary');
  await page.click('.modal .btn.primary');
};
// Page 1 into a file of its own, or pages 1 and 2 as two files (a ZIP).
const extract = (separate) => async (page) => {
  await page.click('.rb-btn[data-cmd="extract"]');
  await page.waitForSelector('.modal input.input');
  await page.fill('.modal input.input', separate ? '1-2' : '1');
  if (separate) await page.check('.modal label.check >> nth=0 >> input');
  await page.click('.modal .btn.primary');
};

// name, ribbon tab, how it is started, what arrives.
const WAYS = [
  { name: 'download', tab: 'home', run: (page) => page.click('.download-btn'), gives: /^standard\.pdf$/ },
  {
    name: 'download under another name',
    tab: 'home',
    run: async (page) => {
      await queueDialog(page, path.join(OUT, '21-renamed.pdf'));
      await pressInDoc(page, 'Control+Shift+S');
    },
    gives: /^21-renamed\.pdf$/,
  },
  { name: 'print', tab: 'home', run: async (page) => (await page.click('.rb-btn[data-cmd="print"]'), dialogOk(page)), gives: 'print' },
  { name: 'images', tab: 'convert', run: async (page) => (await page.click('.rb-btn[data-cmd="toImage"]'), dialogOk(page)), gives: /_png\.zip$/ },
  { name: 'text', tab: 'convert', run: (page) => page.click('.rb-btn[data-cmd="toText"]'), gives: /\.txt$/ },
  { name: 'Word', tab: 'convert', run: (page) => page.click('.rb-btn[data-cmd="toWord"]'), gives: /\.docx$/ },
  { name: 'HTML', tab: 'convert', run: (page) => page.click('.rb-btn[data-cmd="toHtml"]'), gives: /\.html$/ },
  { name: 'compress', tab: 'tools', run: async (page) => (await page.click('.rb-btn[data-cmd="compress"]'), dialogOk(page)), gives: /_da_nen\.pdf$/ },
  { name: 'extract to one file', tab: 'page', run: extract(false), gives: /_trich_xuat\.pdf$/ },
  { name: 'extract as separate files', tab: 'page', run: extract(true), gives: /_trich_xuat\.zip$/ },
  {
    name: 'split',
    tab: 'page',
    run: async (page) => {
      await page.click('.rb-btn[data-cmd="split"]');
      await page.waitForSelector('.modal input[type=number]');
      await page.fill('.modal input[type=number]', '2');
      await page.click('.modal .btn.primary');
    },
    gives: /\.zip$/,
  },
];

/** What left the editor so far: names of downloads, print commands, nodes in the print area. */
const handedOver = (page) => page.evaluate(() => ({ files: window.api.test.downloads().map((d) => d.name), printed: window.__printed, printNodes: window.__printNodes }));

/**
 * Starts one export and waits until it either handed something over or was
 * refused with the notice of the hourly limit.
 */
async function attempt(page, way) {
  await clearToasts(page);
  await page.click(`.ribbon-tab[data-rtab="${way.tab}"]`);
  const before = await handedOver(page);
  await way.run(page);
  const h = await page.waitForFunction(
    (b) => {
      const files = window.api.test.downloads().map((d) => d.name).slice(b.files.length);
      if (files.length) return { got: files[0] };
      if (window.__printed > b.printed) return { got: 'print' };
      const notice = [...document.querySelectorAll('.modal')].find((m) => /thao tác quá nhiều lần/.test(m.textContent));
      return notice ? { refused: true } : null;
    },
    before,
    { timeout: 60000 },
  );
  const result = await h.jsonValue();
  if (result.refused) await page.click('.modal .btn.primary');
  // Over when nothing is in the way of the next export.
  await page.waitForFunction(() => !document.querySelector('.busy, .modal') && document.getElementById('print-container').childElementCount === 0, null, { timeout: 30000 });
  return result;
}

test('while the server refuses the charge, no way of exporting hands anything over', async () => {
  const { page, context } = ctx;
  await openDoc(page, path.join(FIXTURES, 'standard.pdf'));
  await touchDoc(page);
  const start = await free(page);
  const before = await handedOver(page);
  let asked = 0;
  await context.route('**/api/usage/consume', (route) => {
    asked++;
    return route.fulfill(REFUSAL);
  });
  try {
    for (const way of WAYS) {
      const asksBefore = asked;
      assert.deepEqual(await attempt(page, way), { refused: true }, way.name);
      assert.equal(asked, asksBefore + 1, `${way.name}: the server was asked once`);
    }
  } finally {
    await context.unroute('**/api/usage/consume');
  }
  await page.click('.ribbon-tab[data-rtab="home"]');
  await page.waitForTimeout(300);
  assert.deepEqual(await handedOver(page), before, 'no file, no print command, nothing in the print area');
  assert.equal(await free(page), start, 'nothing was charged');
});

test('each of them delivers once the charge goes through, and costs only the pages not paid for yet', async () => {
  const { page } = ctx;
  let left = await free(page);
  // The three pages of the document are unpaid; every export gets one new page on top.
  let unpaid = 3;
  for (const way of WAYS) {
    await page.evaluate(() => window.__app.activeDoc.session.insertBlank(0, 595, 842, 1));
    unpaid += 1;
    const result = await attempt(page, way);
    if (way.gives === 'print') assert.deepEqual(result, { got: 'print' }, way.name);
    else assert.match(result.got || '(refused)', way.gives, way.name);
    left -= unpaid;
    assert.equal(await free(page), left, `${way.name}: ${unpaid} page(s) charged`);
    unpaid = 0;
  }
  // The same exports again, nothing new in the document: nothing more is charged.
  for (const way of WAYS.filter((w) => ['Word', 'compress', 'extract to one file'].includes(w.name))) {
    const result = await attempt(page, way);
    assert.match(result.got || '(refused)', way.gives, way.name);
  }
  assert.equal(await free(page), left);
  // Back from the page organizer (documents opened next would start in it).
  await page.click('.ribbon-tab[data-rtab="home"]');
});

test('a PDF made from pictures and a merged PDF are charged when they are downloaded', async () => {
  const { page, context } = ctx;
  const pictures = [path.join(ROOT, 'tests', 'fixtures', 'sample.png'), path.join(ROOT, 'tests', 'fixtures', 'sample.jpg')];
  const start = await free(page);
  // Two pictures become a document of two pages.
  await page.click('.tab-home');
  await queueDialog(page, pictures);
  await page.click('.home-card[data-action="images"]');
  await dialogOk(page);
  await page.waitForFunction(() => window.__app.activeDoc?.session.name === 'sample.pdf' && window.__app.activeDoc.session.state.pages.length === 2, null, { timeout: 20000 });
  await page.waitForSelector(`${ACTIVE} .page canvas`);
  const download = { name: 'download', tab: 'home', run: (p) => p.click('.download-btn') };
  await context.route('**/api/usage/consume', (route) => route.fulfill(REFUSAL));
  try {
    assert.deepEqual(await attempt(page, download), { refused: true });
  } finally {
    await context.unroute('**/api/usage/consume');
  }
  assert.deepEqual(await attempt(page, download), { got: 'sample.pdf' });
  assert.equal(await free(page), start - 2);

  // A PDF of three pages merged with a picture: four pages.
  await page.click('.tab-home');
  await page.click('.home-card[data-action="combine"]');
  await page.waitForSelector('.modal');
  await queueDialog(page, [path.join(FIXTURES, 'standard.pdf'), pictures[1]]);
  await page.click('.modal .form-inline .btn >> nth=0');
  await page.waitForFunction(() => document.querySelectorAll('.modal .file-row').length === 2, null, { timeout: 15000 });
  await page.click('.modal .btn.primary');
  await page.waitForFunction(() => window.__app.activeDoc && window.__app.activeDoc.session.state.pages.length === 4 && !document.querySelector('.busy, .modal'), null, { timeout: 20000 });
  const merged = await page.evaluate(() => window.__app.activeDoc.session.name);
  await context.route('**/api/usage/consume', (route) => route.fulfill(REFUSAL));
  try {
    assert.deepEqual(await attempt(page, download), { refused: true });
  } finally {
    await context.unroute('**/api/usage/consume');
  }
  assert.deepEqual(await attempt(page, download), { got: merged });
  assert.equal(await free(page), start - 6);
});

test('a download that costs nothing leaves the pages unpaid: they are charged once the document is changed', async () => {
  const { page } = ctx;
  const start = await free(page);
  await openDoc(page, path.join(FIXTURES, 'ten-pages.pdf'));
  const download = { name: 'download', tab: 'home', run: (p) => p.click('.download-btn') };
  // Unchanged: free, twice.
  assert.deepEqual(await attempt(page, download), { got: 'ten-pages.pdf' });
  assert.deepEqual(await attempt(page, download), { got: 'ten-pages.pdf' });
  assert.equal(await free(page), start);
  // One page taken out as a file of its own is paid for; the document itself
  // is still unchanged and downloads free, which pays for no other page.
  assert.match((await attempt(page, WAYS.find((w) => w.name === 'extract to one file'))).got || '(refused)', /_trich_xuat\.pdf$/);
  assert.equal(await free(page), start - 1);
  assert.deepEqual(await attempt(page, download), { got: 'ten-pages.pdf' });
  assert.equal(await free(page), start - 1);
  // Changed: the nine other pages are charged, once.
  await touchDoc(page);
  assert.deepEqual(await attempt(page, download), { got: 'ten-pages.pdf' });
  assert.equal(await free(page), start - 10);
  await touchDoc(page);
  assert.deepEqual(await attempt(page, download), { got: 'ten-pages.pdf' });
  assert.equal(await free(page), start - 10);
});

test('a flattened document counts as changed: closing asks first and the download is charged', async () => {
  const { page } = ctx;
  const start = await free(page);
  await openDoc(page, path.join(FIXTURES, 'forms.pdf'));
  assert.equal(await page.evaluate(() => window.__app.activeDoc.session.dirty), false);
  await page.click('.ribbon-tab[data-rtab="form"]');
  await page.click('.rb-btn[data-cmd="flattenForm"]');
  await dialogOk(page);
  await page.waitForFunction(() => !document.querySelector('.busy, .modal') && window.__app.activeDoc.session.externalDirty !== undefined && document.querySelectorAll('.doc-view:not(.hidden) .annotationLayer input').length === 0, null, { timeout: 30000 });
  assert.equal(await page.evaluate(() => window.__app.activeDoc.session.dirty), true, 'marked as changed');
  // Closing the tab asks what to do with the changes.
  await page.click('.tab.active .tab-close');
  await page.waitForSelector('.modal');
  assert.match(await page.textContent('.modal'), /forms\.pdf/);
  await page.click('.modal .btn:not(.primary):not(.danger)');
  await page.waitForSelector('.modal', { state: 'detached' });
  assert.equal(await page.evaluate(() => window.__app.activeDoc.session.name), 'forms.pdf', 'the tab is still there');
  // The download costs its page.
  assert.deepEqual(await attempt(page, { name: 'download', tab: 'home', run: (p) => p.click('.download-btn') }), { got: 'forms.pdf' });
  assert.equal(await free(page), start - 1);
});

test('no errors were logged', () => {
  // The refused charges are reported to the console by the editor.
  assert.deepEqual(appErrors(ctx.logs).filter((l) => !/429|rate_limited|Too many requests|ApiError/.test(l)), []);
});
