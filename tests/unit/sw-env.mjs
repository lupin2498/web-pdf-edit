// A service worker environment small enough to read: the Cache API, fetch
// against a pretend server and the three events, for running a worker script
// in Node (tests/unit/sw.test.mjs, tests/server/pwa.test.mjs).
import vm from 'node:vm';

export const ORIGIN = 'https://pdf.test';

const urlOf = (req) => new URL(typeof req === 'string' ? req : req.url, ORIGIN).href;

class FakeCache {
  constructor(env) {
    this.env = env;
    this.items = new Map();
  }

  async match(req) {
    const hit = this.items.get(urlOf(req));
    return hit ? hit.clone() : undefined;
  }

  async put(req, response) {
    this.items.set(urlOf(req), response);
  }

  // Like the real one: nothing is stored unless every file arrived.
  async addAll(urls) {
    const got = await Promise.all(urls.map(async (u) => [u, await this.env.fetch(u)]));
    for (const [u, r] of got) if (!r.ok) throw new TypeError(`Request failed: ${u} (${r.status})`);
    for (const [u, r] of got) await this.put(u, r);
  }

  async keys() {
    return [...this.items.keys()].map((url) => ({ url }));
  }

  paths() {
    return [...this.items.keys()].map((u) => new URL(u).pathname).sort();
  }
}

/**
 * Runs `code` as a service worker of ORIGIN.
 *
 *   site     path -> body (string) or { status, body }: what the server has
 *   at       the address of the worker below ORIGIN
 *   state    { online, down }: no connection / the server answers 502
 *
 * Returns the caches, the list of fetched paths and functions that fire the
 * worker's events.
 */
export function runWorker(code, { site = {}, caches: existing = null, at = '/app/sw.js' } = {}) {
  const env = { online: true, down: false, site, fetched: [], claimed: 0, unregistered: 0, skippedWaiting: 0, timers: [] };
  const stores = existing || new Map();
  env.stores = stores;
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new FakeCache(env));
      return stores.get(name);
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
  };
  env.fetch = async (req, options = {}) => {
    const url = new URL(urlOf(req));
    env.fetched.push(url.pathname + url.search);
    env.options = options;
    if (!env.online) throw new TypeError('Failed to fetch');
    if (env.hang) await new Promise(() => {});
    if (env.down) return new Response('Bad gateway', { status: 502 });
    const entry = env.site[url.pathname];
    const { status = 200, body = '' } = typeof entry === 'string' ? { body: entry } : entry || { status: 404, body: 'Not found' };
    const response = new Response(body, { status });
    // Responses of the page's own site are "basic" in a browser.
    Object.defineProperty(response, 'type', { value: 'basic' });
    return response;
  };
  const handlers = {};
  const self = {
    addEventListener: (type, fn) => {
      handlers[type] = fn;
    },
    location: new URL(at, ORIGIN),
    clients: {
      claim: async () => {
        env.claimed++;
      },
    },
    registration: {
      unregister: async () => {
        env.unregistered++;
        return true;
      },
    },
    skipWaiting: async () => {
      env.skippedWaiting++;
    },
  };
  // Timers are fired by the test (env.tick()), never by the clock.
  const setTimeout = (fn) => {
    env.timers.push(fn);
    return env.timers.length;
  };
  env.tick = async () => {
    for (const fn of env.timers.splice(0)) fn();
    await new Promise((r) => setImmediate(r));
  };
  vm.runInNewContext(code, { self, caches, fetch: env.fetch, URL, Response, Promise, Error, TypeError, setTimeout, console });

  /** Fires `install` or `activate` and waits for what the worker asked to wait for. */
  env.lifecycle = async (type) => {
    const waits = [];
    if (handlers[type]) handlers[type]({ waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
  };
  /**
   * Fires `fetch`. Resolves to null when the worker leaves the request to the
   * browser, else to the response (or rejects like the browser's request would).
   */
  env.request = async (path, { method = 'GET', mode = 'same-origin', headers = {}, origin = ORIGIN } = {}) => {
    const request = { url: new URL(path, origin).href, method, mode, headers: new Headers(headers) };
    let answer = null;
    const waits = [];
    handlers.fetch({ request, respondWith: (p) => (answer = Promise.resolve(p)), waitUntil: (p) => waits.push(p) });
    if (!answer) return null;
    try {
      return await answer;
    } finally {
      await Promise.all(waits);
    }
  };
  env.cachePaths = () => Object.fromEntries([...stores].map(([name, cache]) => [name, cache.paths ? cache.paths() : []]));
  return env;
}
