// Service worker of the editor. It is served as /app/sw.js, so the only page
// it can ever control is the editor (/app/): never the pages of the site, the
// payment pages, the admin page or the API. (The free edition may live below
// the root of its host, https://user.github.io/name/: every path here starts
// from where the worker itself is, <site>app/sw.js.)
//
// What it does:
//   - at install it keeps what the editor needs to start (the page, the
//     bundles, the interface fonts, the pdf.js worker and its decoders), so
//     the installed app opens without a connection;
//   - the page itself comes from the network first (it carries the settings
//     of the site) and from the kept copy when the network fails, the server
//     is down or the answer takes too long;
//   - a file under assets/ never changes under its name: the kept copy is
//     used, and what is fetched later (document fonts, pdf.js data, the text
//     recogniser) is kept. The same goes for the scripts of the workers under
//     app/worker/; they are there, below the page, because a worker belongs to
//     the service worker its own address belongs to: only then what the
//     worker fetches comes through here;
//   - everything else is left to the browser. api/ is never answered from a
//     cache (pages are charged by the server, see src/web/billing.js) and
//     requests to other sites (ads, analytics, PayPal) are not touched.
//
// A new build is a new worker with caches of its own. It takes over when the
// windows of the old one are closed (no skipWaiting: an open editor keeps
// the files it started with); only then are the old caches deleted.
//
// The three constants below are written by scripts/build.mjs.

/* global __SW_BUILD__, __SW_PRECACHE__, __SW_APP_JS__ */
const BUILD = __SW_BUILD__;
const PRECACHE = __SW_PRECACHE__;
// The bundle the page of this build loads: tells a page of this build from one of another.
const APP_JS = __SW_APP_JS__;

// The path of the site: "/" on its own domain.
const SITE = new URL('../', self.location.href).pathname;
const PAGE = `${SITE}app/`;
const FILES = [`${SITE}assets/`, `${PAGE}worker/`];
const PREFIX = 'pdfedit-';
const SHELL = `${PREFIX}shell-${BUILD}`;
const ASSETS = `${PREFIX}assets-${BUILD}`;
// How long the page may take from the network before the kept copy is shown.
const PAGE_TIMEOUT = 5000;
// The Vary header of the server (Accept-Encoding) says nothing about a kept copy.
const ANY = { ignoreVary: true };

async function pageOfThisBuild(response) {
  try {
    return (await response.text()).includes(APP_JS);
  } catch {
    return false;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // All or nothing: a set with one file missing would not start offline.
      await cache.addAll(PRECACHE);
      const page = await fetch(PAGE, { cache: 'no-store', credentials: 'same-origin' });
      if (!page.ok || !(await pageOfThisBuild(page.clone()))) throw new Error('The editor page of this build is not available');
      await cache.put(PAGE, page);
    })(),
  );
});

/**
 * Whether a store holds files of this site. The sites of one GitHub account
 * share a host, and with it their stores: another edition of the editor next
 * to this one keeps its own. (An empty store says nothing: the other edition
 * may be filling it just now.)
 */
async function holdsThisSite(name) {
  const kept = await (await caches.open(name)).keys();
  return kept.some((request) => {
    const { pathname } = new URL(request.url);
    return pathname === PAGE || FILES.some((dir) => pathname.startsWith(dir));
  });
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(PREFIX) && name !== SHELL && name !== ASSETS && (await holdsThisSite(name))) await caches.delete(name);
      }
      // The page that registered the worker is served by it from now on.
      await self.clients.claim();
    })(),
  );
});

const keptPage = () => caches.open(SHELL).then((cache) => cache.match(PAGE, ANY));

/** Keeps a newer copy of the page, unless it belongs to another build (its files are not kept here). */
async function keepPage(response) {
  const copy = response.clone();
  if (await pageOfThisBuild(response)) await (await caches.open(SHELL)).put(PAGE, copy);
}

function editorPage(event) {
  // The server is asked every time. A host may let browsers use the page
  // without asking for a while (GitHub Pages: ten minutes); after an update
  // that copy is the page of the old build, and its files are gone. (By its
  // address: Chromium takes no options for the request of a navigation. A
  // redirect is the browser's to follow, as before.)
  const answer = fetch(event.request.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' }).then(
    async (response) => {
      // The server (or the proxy in front of it) is down: the kept editor is better than its error page.
      if (response.status >= 500) return (await keptPage()) || response;
      if (response.ok) event.waitUntil(keepPage(response.clone()).catch(() => {}));
      return response;
    },
    async (error) => {
      const kept = await keptPage();
      if (kept) return kept;
      throw error;
    },
  );
  const slow = new Promise((resolve) => setTimeout(resolve, PAGE_TIMEOUT)).then(keptPage).then((kept) => kept || answer);
  return Promise.race([answer, slow]);
}

async function asset(event) {
  const request = event.request;
  const kept = (await (await caches.open(SHELL)).match(request, ANY)) || (await (await caches.open(ASSETS)).match(request, ANY));
  if (kept) return kept;
  const response = await fetch(request);
  if (response.status === 200 && response.type === 'basic') {
    const copy = response.clone();
    event.waitUntil(
      caches
        .open(ASSETS)
        .then((cache) => cache.put(request, copy))
        .catch(() => {}),
    );
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // A part of a file is not the file.
  if (request.headers.has('range')) return;
  if (request.mode === 'navigate') {
    if (url.pathname === PAGE) event.respondWith(editorPage(event));
    return;
  }
  if (FILES.some((dir) => url.pathname.startsWith(dir))) event.respondWith(asset(event));
});
