// Client side of the usage model: the account (free pages + purchased
// pages), talking to the server API and metering of exports.
//
// One page of an exported document costs one page of the allowance. A page
// that was already paid for in this editing session is not charged again, so
// downloading a document a second time or in another format is free.
//
// The balance kept in the browser is only a display copy: a charge counts
// once the server has confirmed it, and no file that costs pages is handed
// over before that (offline, nothing that costs pages can be exported).
import { readConfig } from './config.js';

/* global __FREE_EDITION__ */
// The free edition: the editor on a host without a server (the static
// export, scripts/export-static.mjs). Nothing is counted or sold there, and
// the editor never asks a server for anything.
//
// `__FREE_EDITION__` is written by the build (scripts/build.mjs), not read
// from the page: for the edition a server runs it is `false`, and the
// minifier then leaves what is behind it out of the bundle. Nothing a
// visitor can change (the address, storage, the configuration in the page)
// turns it on. It is tested where it is used, in these very words: the
// minifier removes a branch only when it sees the constant in the condition
// itself, not when the value comes through a variable or another file
// (tests/e2e/30-static-export.test.mjs looks for what is left).

const CACHE_KEY = 'pdfedit.account';
// Charges queued by older versions while offline; no longer used.
const LEGACY_PENDING_KEY = 'pdfedit.pendingUsage';
const STALE_MS = 30 * 1000;

function loadJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v === null || v === undefined ? fallback : v;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export function newOpId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class ApiError extends Error {
  constructor(status, code, message, data = null) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

class BillingClient extends EventTarget {
  constructor() {
    super();
    this.config = readConfig();
    const limit = this.config.free.pages;
    this.account = { id: null, free: { limit, remaining: limit, resetsAt: null }, credits: 0, available: limit, adFree: false, restoreCode: null };
    const cached = loadJson(CACHE_KEY, null);
    if (cached && cached.free && typeof cached.credits === 'number') this.account = this.normalize(cached);
    // true once the server answered; false while working from the cache.
    this.online = false;
    this.loadedAt = 0;
    this.ready = null;
  }

  normalize(a) {
    const limit = Number.isFinite(a.free?.limit) ? a.free.limit : this.config.free.pages;
    const remaining = Math.max(0, Math.min(limit, Number(a.free?.remaining) || 0));
    const credits = Math.max(0, Math.round(Number(a.credits) || 0));
    return { id: a.id || null, free: { limit, remaining, resetsAt: a.free?.resetsAt || null }, credits, available: remaining + credits, adFree: credits > 0, restoreCode: a.restoreCode || null };
  }

  get available() {
    return this.account.free.remaining + this.account.credits;
  }

  /** Ads are hidden while the user holds purchased pages. */
  get adFree() {
    return this.config.ads.hideForPaid !== false && this.account.credits > 0;
  }

  setAccount(account, { silent = false } = {}) {
    const before = this.account;
    this.account = this.normalize(account);
    saveJson(CACHE_KEY, this.account);
    if (!silent) this.dispatchEvent(new CustomEvent('change', { detail: { account: this.account, before } }));
  }

  async request(path, { method = 'GET', body = null, timeout = 15000 } = {}) {
    // The free edition has no server: nothing is ever asked.
    if (typeof __FREE_EDITION__ === 'boolean' && __FREE_EDITION__) throw new ApiError(0, 'network', 'The free edition has no server');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    let res;
    try {
      res = await fetch(`${this.config.base}api/${path}`, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new ApiError(0, 'network', 'Network error');
    } finally {
      clearTimeout(timer);
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    // No JSON answer means there is no API here (static hosting) or it is down.
    if (!data && (res.status === 404 || res.status >= 500 || res.ok)) throw new ApiError(0, 'network', 'Service unavailable');
    if (!res.ok) throw new ApiError(res.status, (data && data.error) || 'error', (data && data.message) || `HTTP ${res.status}`, data);
    return data;
  }

  init() {
    // The free edition counts nothing: there is no account to load.
    if (typeof __FREE_EDITION__ === 'boolean' && __FREE_EDITION__) return Promise.resolve(this.account);
    if (!this.ready) {
      try {
        localStorage.removeItem(LEGACY_PENDING_KEY);
      } catch {
        /* storage unavailable */
      }
      this.ready = this.refresh();
      try {
        this.channel = new BroadcastChannel('pdfedit-billing');
        this.channel.onmessage = () => this.refresh();
      } catch {
        this.channel = null;
      }
      // Purchases may complete in another tab (PayPal) or by bank transfer.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.refreshIfStale();
      });
      window.addEventListener('online', () => this.refresh());
    }
    return this.ready;
  }

  async refresh() {
    try {
      const data = await this.request('me');
      this.online = true;
      this.loadedAt = Date.now();
      this.setAccount(data.account);
    } catch (e) {
      if (e.status === 0) this.online = false;
      this.dispatchEvent(new CustomEvent('change', { detail: { account: this.account, before: this.account } }));
    }
    return this.account;
  }

  /** Asks the server again when the balance is old or the last request failed. */
  refreshIfStale() {
    return !this.online || Date.now() - this.loadedAt > STALE_MS ? this.refresh() : Promise.resolve(this.account);
  }

  // ------------------------------------------------------------------ usage

  /**
   * Charges pages on the server. Resolves to { ok: true, charged },
   * { ok: false, missing } when the balance is too low, or
   * { ok: false, offline: true } when the server cannot be reached: nothing
   * is charged then, and the export must not go ahead.
   */
  async consume(pages, action, opId = newOpId()) {
    try {
      const data = await this.request('usage/consume', { method: 'POST', body: { pages, action, opId } });
      this.online = true;
      this.loadedAt = Date.now();
      this.setAccount(data.account);
      return { ok: true, charged: data.charged };
    } catch (e) {
      if (e.status === 402 && e.data) {
        this.online = true;
        if (e.data.account) {
          this.loadedAt = Date.now();
          this.setAccount(e.data.account);
        }
        return { ok: false, missing: e.data.missing || Math.max(1, pages - this.available) };
      }
      if (e.status !== 0) throw e;
      this.online = false;
      return { ok: false, offline: true };
    }
  }

  // ------------------------------------------------------------------ orders

  async createOrder(packId, provider) {
    const data = await this.request('orders', { method: 'POST', body: { packId, provider } });
    if (data.account) this.setAccount(data.account);
    return data;
  }

  async getOrder(id) {
    const data = await this.request(`orders/${id}`);
    if (data.account) this.setAccount(data.account);
    return data;
  }

  async cancelOrder(id) {
    try {
      await this.request(`orders/${id}/cancel`, { method: 'POST', body: {} });
    } catch {
      /* the order simply expires */
    }
  }

  async listOrders() {
    const data = await this.request('orders');
    return data.orders || [];
  }

  async completeTestOrder(orderId) {
    const data = await this.request('pay/test/complete', { method: 'POST', body: { orderId } });
    if (data.account) this.setAccount(data.account);
    return data;
  }

  async restore(code) {
    const data = await this.request('account/restore', { method: 'POST', body: { code } });
    this.setAccount(data.account);
    return data.account;
  }

  /** Tells other tabs of this site that the balance changed. */
  announce() {
    try {
      if (this.channel) this.channel.postMessage({ type: 'changed' });
    } catch {
      /* ignore */
    }
  }
}

export const billing = new BillingClient();

// ------------------------------------------------------------------ metering

/**
 * Identity of a page for charging. Every page of the document is charged
 * once: rotating, moving or editing it keeps its identity, while a copy
 * (duplicated, inserted again, replaced) is a page of its own.
 */
export function pageKey(entry) {
  return entry.uid;
}

export function paidKeys(session) {
  if (!session.paidKeys) session.paidKeys = new Set();
  return session.paidKeys;
}

/** Number of pages of `entries` that have not been paid for yet. */
export function billablePages(session, entries) {
  const paid = paidKeys(session);
  const keys = new Set();
  for (const e of entries) {
    const k = pageKey(e);
    if (!paid.has(k)) keys.add(k);
  }
  return keys.size;
}

let paywallOpener = null;
/** The paywall dialog is provided by the UI layer (see paywall.js). */
export function setPaywall(fn) {
  paywallOpener = fn;
}

let offlineNotice = null;
/** Tells the user that pages cannot be charged without the server. */
export function setOfflineNotice(fn) {
  offlineNotice = fn;
}

let exportGuard = null;
/**
 * Asked before an export that will charge pages starts; resolving to false
 * stops it (the built-in browser of another app would lose the file, see
 * paywall.js).
 */
export function setExportGuard(fn) {
  exportGuard = fn;
}

function blockedOffline(info) {
  billing.dispatchEvent(new CustomEvent('blocked', { detail: { reason: 'offline', ...info } }));
  if (offlineNotice) offlineNotice(info);
}

/**
 * Checks that the user can afford to export `entries` and returns a ticket;
 * `await ticket.commit()` charges right before the file is handed over and
 * resolves to false when nothing may be handed over (the paywall was closed
 * without buying, or the server could not be reached).
 * Resolves to null when the export cannot go ahead at all.
 *
 * The pages to charge are worked out again when the ticket is committed, and
 * the commits of one document run one after the other: two exports started
 * at the same time (a double click, a download during a conversion) never
 * charge the same page twice. A charge whose answer was lost (a dropped
 * connection) is sent again with the same operation id when the same pages
 * are exported again, so the server does not charge it twice.
 */
export async function authorize(session, entries, action) {
  const keys = [...new Set(entries.map(pageKey))];
  const paid = paidKeys(session);
  // In the free edition no page costs anything: the ticket is good at once
  // and committing it asks nobody.
  const unpaid = () => (typeof __FREE_EDITION__ === 'boolean' && __FREE_EDITION__ ? [] : keys.filter((k) => !paid.has(k)));
  const info = { total: keys.length, action, name: session.name };
  const ticket = {
    pages: unpaid().length,
    committed: false,
    commit() {
      if (ticket.committed) return Promise.resolve(true);
      const run = async () => {
        if (ticket.committed) return true;
        const total = unpaid().length;
        const charged = { free: 0, paid: 0 };
        const add = (c) => {
          charged.free += (c && c.free) || 0;
          charged.paid += (c && c.paid) || 0;
        };
        if (total) {
          if (!session.pendingOps) session.pendingOps = new Map();
          // A charge whose answer was lost may have gone through before the
          // document changed (pages added): it is sent again with its own id
          // first, so that its pages are not charged a second time. Larger
          // ones first; one whose pages are all settled by then is left.
          const lost = [...session.pendingOps.keys()].map((sig) => sig.split(',')).sort((a, b) => b.length - a.length);
          for (const uids of lost) {
            const now = unpaid();
            if (uids.length === now.length || !uids.every((k) => now.includes(k))) continue;
            const sig = uids.join(',');
            const r = await billing.consume(uids.length, action, session.pendingOps.get(sig));
            if (r.offline) {
              blockedOffline({ ...info, pages: now.length });
              return false;
            }
            session.pendingOps.delete(sig);
            if (!r.ok) continue;
            add(r.charged);
            for (const k of uids) paid.add(k);
          }
          const todo = unpaid();
          const sig = [...todo].sort().join(',');
          const opId = session.pendingOps.get(sig) || newOpId();
          if (todo.length) session.pendingOps.set(sig, opId);
          while (todo.length) {
            let r;
            try {
              r = await billing.consume(todo.length, action, opId);
            } catch (e) {
              session.pendingOps.delete(sig);
              throw e;
            }
            if (r.ok) {
              session.pendingOps.delete(sig);
              add(r.charged);
              break;
            }
            // The id is kept: the charge may have reached the server.
            if (r.offline) {
              blockedOffline({ ...info, pages: todo.length });
              return false;
            }
            if (!paywallOpener || !(await paywallOpener({ ...info, pages: todo.length, missing: r.missing }))) {
              session.pendingOps.delete(sig);
              return false;
            }
          }
        }
        for (const k of keys) paid.add(k);
        ticket.committed = true;
        ticket.pages = total;
        if (total) {
          ticket.charged = charged;
          billing.dispatchEvent(new CustomEvent('charged', { detail: { pages: total, charged, action, account: billing.account } }));
        }
        return true;
      };
      const result = (session.commitChain || Promise.resolve()).then(run, run);
      // The chain itself never rejects, so a failed commit does not block the next one.
      session.commitChain = result.catch(() => {});
      return result;
    },
  };
  if (!ticket.pages) return ticket;
  if (exportGuard && !(await exportGuard({ ...info, pages: ticket.pages }))) return null;
  await billing.refreshIfStale();
  // Without the server nothing can be charged: say so before any work is done.
  if (!billing.online) {
    blockedOffline({ ...info, pages: ticket.pages });
    return null;
  }
  if (billing.available < ticket.pages) {
    if (!paywallOpener || !(await paywallOpener({ ...info, pages: ticket.pages, missing: ticket.pages - billing.available }))) return null;
  }
  return ticket;
}
