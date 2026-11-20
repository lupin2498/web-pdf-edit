// "Your file never leaves your computer": a whole editing session is
// recorded request by request, on a site with Google Analytics, AdSense and
// another ad network switched on. The scripts of those networks cannot be
// loaded here, so a stand-in tag is served in their place that reports what
// such tags report by default: the page address, title and referrer (on
// load, on history changes and as a heartbeat) and, for every click, the
// link that was clicked and the file it downloads.
//
// Nothing that is sent anywhere may carry the name of the document, its
// text, what was typed into it or an address found inside it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, PDFString } from '@cantoo/pdf-lib';
import { launchApp, startServer, closeBrowser, ensureFixtures, ACTIVE, waitDownload, pressInDoc, appErrors } from './launch.mjs';

const FILE_NAME = 'Hop dong Nguyen Van An 0912345678.pdf';
const LINK = 'https://secret-partner.example.org/contract?id=778899';
// Pieces of the file name, of the text, of the link and of what is typed.
const NEEDLES = ['Hop dong', 'Hop%20dong', 'Hop+dong', 'Nguyen', '0912345678', 'MARKER-TEXT-55aa', 'luong thang', 'secret-partner', '778899', 'TYPED-BY-USER-42'];

const TAG = `(() => {
  if (window.__tag) return;
  window.__tag = true;
  const send = (type, extra = {}) => {
    const q = new URLSearchParams({ t: type, dl: location.href, dt: document.title, dr: document.referrer, ...extra });
    fetch('https://collect.tags.test/c?' + q, { mode: 'no-cors', keepalive: true }).catch(() => {});
  };
  send('page_view');
  document.addEventListener('click', (e) => {
    const path = e.composedPath ? e.composedPath() : [];
    const a = path.find((n) => n && n.tagName === 'A') || (e.target && e.target.closest ? e.target.closest('a') : null);
    send('click', a ? { link_url: a.href || '', link_text: (a.textContent || '').trim().slice(0, 100), link_id: a.id || '', link_classes: a.className || '', file_name: a.getAttribute('download') || '' } : { link_url: '' });
  }, true);
  for (const fn of ['pushState', 'replaceState']) {
    const orig = history[fn];
    history[fn] = function (...args) {
      const r = orig.apply(this, args);
      send('page_view');
      return r;
    };
  }
  setInterval(() => send('engagement'), 300);
})();`;

async function makePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText('MARKER-TEXT-55aa bang luong thang 11', { x: 40, y: 780, size: 14, font });
  page.drawText('Partner portal', { x: 44, y: 708, size: 12, font });
  const ctx = doc.context;
  page.node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 700, 300, 730], Border: [0, 0, 1], A: { Type: 'Action', S: 'URI', URI: PDFString.of(LINK) } })));
  doc.setTitle('Hop dong lao dong Nguyen Van An');
  doc.setAuthor('Nguyen Van An');
  return Buffer.from(await doc.save());
}

async function openByPicker(page, buffer) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.home-card[data-action="open"]')]);
  await chooser.setFiles({ name: FILE_NAME, mimeType: 'application/pdf', buffer });
  await page.waitForSelector(`${ACTIVE} .page canvas`, { timeout: 30000 });
  await page.waitForSelector(`${ACTIVE} .annotationLayer a`, { timeout: 15000 });
}

let pdf;
before(async () => {
  await ensureFixtures();
  pdf = await makePdf();
});
after(() => closeBrowser());

test('with analytics and ads on the pages, nothing about the document is sent anywhere', async () => {
  const server = await startServer({
    FREE_PAGES: '50',
    GA_MEASUREMENT_ID: 'G-TESTTEST12',
    ADSENSE_CLIENT: 'ca-pub-1234567890123456',
    ADSENSE_SLOT_APP_HOME: '1234567890',
    ADSENSE_SLOT_APP_SIDE: '1234567891',
    ADS_CUSTOM_HEAD: '<script async src="https://cdn.tags.test/tag.js"></script>',
  });
  // A page without scripts first: the stand-ins must be in place before any
  // page asks for the real tags (no test talks to the real networks).
  const ctx = await launchApp({ server, pagePath: '/robots.txt' });
  try {
    const { page, context } = ctx;
    const requests = [];
    context.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() || '', headers: r.headers() }));
    for (const host of ['www.googletagmanager.com', 'pagead2.googlesyndication.com', 'cdn.tags.test']) await context.route(`https://${host}/**`, (route) => route.fulfill({ contentType: 'text/javascript', body: TAG }));
    await context.route('https://collect.tags.test/**', (route) => route.fulfill({ status: 204, body: '' }));
    // Come to the editor from the home page of the site, as visitors do.
    await page.goto(`${server.url}/`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__tag);
    await page.goto(`${server.url}/app/`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__app && window.__app.homeTab && window.__tag);

    await openByPicker(page, pdf);
    // The tab is not named after the file here.
    assert.equal(await page.title(), 'PDF Edit');
    // A link of the document: its address is not in the page, the click still offers to open it.
    assert.deepEqual(await page.$$eval(`${ACTIVE} .annotationLayer a`, (els) => els.map((a) => a.getAttribute('href'))), ['#']);
    const box = await page.$eval(`${ACTIVE} .annotationLayer a`, (a) => {
      const r = a.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    await page.waitForSelector('.modal');
    assert.ok((await page.textContent('.modal')).includes(LINK), 'the visitor is shown where the link goes');
    await page.click('.modal .modal-footer .btn:not(.primary)');
    await page.waitForSelector('.modal', { state: 'detached' });

    // Search for a word of the text, add a note with typed text, turn a page.
    await page.click('.rail-btn[data-panel="search"]');
    await page.fill(`${ACTIVE} .search-panel input, ${ACTIVE} input[type="search"], ${ACTIVE} .panel input`, 'MARKER-TEXT-55aa');
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      const d = window.__app.activeDoc;
      const p = d.session.state.pages[0];
      d.session.addObject(p.uid, { type: 'freetext', rect: [60, 500, 300, 540], text: 'TYPED-BY-USER-42', contents: 'TYPED-BY-USER-42', size: 12, color: [0, 0, 0] });
      d.session.rotatePages([p.uid], 90);
    });
    assert.equal(await page.title(), '* PDF Edit');

    // Every way a file leaves the editor: download, text, HTML, Word.
    await pressInDoc(page, 'Control+s');
    await waitDownload(ctx, FILE_NAME);
    await page.waitForFunction(() => !window.__app.activeDoc.session.dirty);
    await page.click('.ribbon-tab[data-rtab="convert"]');
    for (const [cmd, ext] of [['toText', 'txt'], ['toHtml', 'html'], ['toWord', 'docx']]) {
      await page.click(`.rb-btn[data-cmd="${cmd}"]`);
      await waitDownload(ctx, FILE_NAME.replace(/pdf$/, ext), 60000);
    }
    // Back to the home screen and to the document (the tab title follows).
    await page.click('.tab-home');
    await page.click('.tab:not(.tab-home)');
    await page.waitForTimeout(800);

    // The stand-in tag did report: page views, heartbeats and clicks.
    const beacons = requests.filter((r) => r.url.startsWith('https://collect.tags.test/')).map((r) => Object.fromEntries(new URL(r.url).searchParams));
    assert.ok(beacons.filter((b) => b.t === 'page_view').length >= 1, 'page views were reported');
    assert.ok(beacons.filter((b) => b.t === 'engagement').length >= 5, 'heartbeats were reported');
    const clicks = beacons.filter((b) => b.t === 'click');
    assert.ok(clicks.length >= 6, `clicks were reported (${clicks.length})`);
    assert.ok(clicks.some((b) => /\/app\/#$/.test(b.link_url)), 'the click on the document link was seen, without its address');
    // Titles, addresses and referrers it saw.
    // (the page's own title while it loads, then the editor's, with a star while there are changes)
    const inEditor = beacons.filter((b) => b.dl.startsWith(`${server.url}/app/`));
    assert.deepEqual([...new Set(inEditor.map((b) => b.dt))].sort(), ['* PDF Edit', 'PDF Edit', 'PDF Edit – Trình chỉnh sửa PDF']);
    assert.ok(inEditor.length >= 15, `beacons from the editor (${inEditor.length})`);
    for (const b of beacons) {
      assert.ok([`${server.url}/`, `${server.url}/app/`, `${server.url}/app/#`].includes(b.dl), b.dl);
      assert.ok(b.dr === '' || b.dr === `${server.url}/`, b.dr);
      assert.equal(b.file_name || '', '', 'no download was seen with its file name');
      assert.ok(!/^blob:/.test(b.link_url || ''), b.link_url);
    }

    // Nothing sent to anyone carries a trace of the document.
    assert.ok(requests.length > 40, `requests were recorded (${requests.length})`);
    for (const r of requests) {
      let decoded = r.url;
      try {
        decoded = decodeURIComponent(r.url);
      } catch {
        /* keep the raw address */
      }
      const sent = [r.url, decoded, r.body, ...Object.values(r.headers)].join('\n');
      for (const needle of NEEDLES) assert.ok(!sent.includes(needle), `"${needle}" was sent to ${r.url.slice(0, 120)}`);
    }
    // Only the site itself and the three networks were contacted.
    const hosts = [...new Set(requests.map((r) => new URL(r.url).host))].filter((h) => h !== new URL(server.url).host).sort();
    assert.deepEqual(hosts, ['cdn.tags.test', 'collect.tags.test', 'pagead2.googlesyndication.com', 'www.googletagmanager.com']);
    // What the site's own server is told about an export: how many pages, which kind, an id.
    const charges = requests.filter((r) => r.url === `${server.url}/api/usage/consume`);
    assert.ok(charges.length >= 1);
    for (const c of charges) assert.deepEqual(Object.keys(JSON.parse(c.body)).sort(), ['action', 'opId', 'pages']);
    const posts = requests.filter((r) => r.method !== 'GET').map((r) => new URL(r.url).pathname);
    assert.deepEqual([...new Set(posts)], ['/api/usage/consume']);
    assert.deepEqual(appErrors(ctx.logs), []);
  } finally {
    await ctx.close();
    await server.close();
  }
});

test('without scripts of other parties the tab is named after the document and links keep their address', async () => {
  const ctx = await launchApp({});
  try {
    const { page } = ctx;
    await openByPicker(page, pdf);
    assert.equal(await page.title(), `${FILE_NAME} - PDF Edit`);
    assert.deepEqual(await page.$$eval(`${ACTIVE} .annotationLayer a`, (els) => els.map((a) => a.getAttribute('href'))), [LINK]);
    // A session without ads or analytics talks to the site only.
    const hosts = new Set();
    page.on('request', (r) => hosts.add(new URL(r.url()).host));
    await pressInDoc(page, 'Control+s');
    await waitDownload(ctx, FILE_NAME);
    assert.deepEqual([...hosts].filter((h) => h !== new URL(ctx.url).host && !/^blob:/.test(h)), []);
  } finally {
    await ctx.close();
  }
});
