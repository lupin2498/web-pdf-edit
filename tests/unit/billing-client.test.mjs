// The metering in the browser (src/web/billing.js), run against a fake
// server: what is charged, when a file may be handed over, and what happens
// when the server cannot be reached.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ---- the browser APIs billing.js uses
const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};
globalThis.document = { getElementById: () => null, addEventListener() {}, visibilityState: 'visible' };
globalThis.window = { addEventListener() {} };

// ---- a server with one account
const server = {
  down: false,
  free: 5,
  credits: 0,
  ops: new Map(),
  calls: [],
  account() {
    return { id: 'ACC', free: { limit: 5, remaining: this.free, resetsAt: null }, credits: this.credits, available: this.free + this.credits, restoreCode: null };
  },
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, opts = {}) => {
  const path = String(url).replace(/^.*\/api\//, '');
  const body = opts.body ? JSON.parse(opts.body) : null;
  server.calls.push({ path, body });
  if (server.down) throw new TypeError('Failed to fetch');
  if (path === 'me') return json(200, { account: server.account() });
  if (path === 'usage/consume') {
    if (server.ops.has(body.opId)) return json(200, { ok: true, charged: server.ops.get(body.opId), account: server.account() });
    const fromFree = Math.min(body.pages, server.free);
    const fromPaid = body.pages - fromFree;
    if (fromPaid > server.credits) return json(402, { error: 'insufficient', missing: fromPaid - server.credits, account: server.account() });
    server.free -= fromFree;
    server.credits -= fromPaid;
    server.ops.set(body.opId, { free: fromFree, paid: fromPaid });
    return json(200, { ok: true, charged: { free: fromFree, paid: fromPaid }, account: server.account() });
  }
  return json(404, { error: 'not_found' });
};

const { billing, authorize, pageKey, setPaywall, setOfflineNotice } = await import('../../src/web/billing.js');

const notices = [];
setOfflineNotice((info) => notices.push(info));
let paywallCalls = 0;
setPaywall(async () => {
  paywallCalls++;
  return false;
});

let n = 0;
const page = (src = { doc: 's1', index: 0 }) => ({ uid: `p${++n}`, src, rotate: 0, objects: [] });
const consumeCalls = () => server.calls.filter((c) => c.path === 'usage/consume');

beforeEach(async () => {
  server.down = false;
  server.free = 5;
  server.credits = 0;
  server.ops.clear();
  server.calls = [];
  notices.length = 0;
  paywallCalls = 0;
  await billing.refresh();
  server.calls = [];
});

test('offline: nothing is charged and the export is refused', async () => {
  server.down = true;
  const r = await billing.consume(3, 'download');
  assert.deepEqual(r, { ok: false, offline: true });
  // The balance shown in the browser is not touched and nothing is queued.
  assert.equal(billing.available, 5);
  assert.equal(storage.get('pdfedit.pendingUsage'), undefined);
  assert.equal(server.free, 5);
});

test('offline: authorize stops before any work is done and says why', async () => {
  const session = { name: 'a.pdf' };
  billing.loadedAt = 0;
  server.down = true;
  const ticket = await authorize(session, [page(), page({ doc: 's1', index: 1 })], 'download');
  assert.equal(ticket, null);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].pages, 2);
  assert.equal(paywallCalls, 0);
  assert.equal(consumeCalls().length, 0);
});

test('a balance raised in the browser does not let a download through', async () => {
  // The cached account says 999 pages; the server knows better.
  billing.setAccount({ ...billing.account, credits: 999 });
  server.free = 0;
  const session = { name: 'a.pdf' };
  const ticket = await authorize(session, [page(), page({ doc: 's1', index: 1 })], 'download');
  assert.ok(ticket, 'the local check passes');
  assert.equal(await ticket.commit(), false);
  assert.equal(paywallCalls, 1);
  assert.equal(billing.account.credits, 0, 'the server answer replaces the cached balance');
});

test('the connection drops while charging: no file, the same charge is retried once', async () => {
  const session = { name: 'a.pdf' };
  const pages = [page(), page({ doc: 's1', index: 1 })];
  const ticket = await authorize(session, pages, 'download');
  server.down = true;
  assert.equal(await ticket.commit(), false);
  assert.equal(notices.length, 1);
  assert.equal(server.free, 5);
  // The request reached the server but the answer was lost.
  const lost = consumeCalls()[0].body;
  server.down = false;
  server.ops.set(lost.opId, { free: 2, paid: 0 });
  server.free = 3;
  const again = await authorize(session, pages, 'download');
  assert.equal(await again.commit(), true);
  assert.equal(consumeCalls().at(-1).body.opId, lost.opId);
  assert.equal(server.free, 3, 'charged once');
  assert.equal(again.pages, 2);
});

test('the answer was lost and a page was added before trying again: the lost charge is not made twice', async () => {
  for (const reached of [true, false]) {
    server.free = 5;
    server.ops.clear();
    server.calls = [];
    const session = { name: 'a.pdf' };
    const pages = [page(), page({ doc: 's1', index: 1 })];
    const ticket = await authorize(session, pages, 'download');
    server.down = true;
    assert.equal(await ticket.commit(), false);
    const lost = consumeCalls()[0].body;
    server.down = false;
    if (reached) {
      // The request reached the server, only the answer was lost.
      server.ops.set(lost.opId, { free: 2, paid: 0 });
      server.free = 3;
    }
    const more = [...pages, page({ doc: 's1', index: 2 })];
    const again = await authorize(session, more, 'download');
    assert.equal(await again.commit(), true);
    assert.equal(server.free, 2, `three pages in all (reached: ${reached})`);
    assert.equal(again.pages, 3);
    assert.deepEqual(again.charged, { free: 3, paid: 0 });
    // The lost charge again with its own id, then the added page alone.
    assert.deepEqual(consumeCalls().slice(-2).map((c) => [c.body.opId === lost.opId, c.body.pages]), [[true, 2], [false, 1]]);
  }
});

test('pages already paid for are exported offline at no cost', async () => {
  const session = { name: 'a.pdf' };
  const pages = [page(), page({ doc: 's1', index: 1 })];
  assert.equal(await (await authorize(session, pages, 'download')).commit(), true);
  assert.equal(server.free, 3);
  server.down = true;
  billing.loadedAt = 0;
  const ticket = await authorize(session, pages, 'to-text');
  assert.equal(ticket.pages, 0);
  assert.equal(await ticket.commit(), true);
  assert.equal(notices.length, 0);
});

test('every copy of a page is a page of its own; rotating or moving is free', async () => {
  const session = { name: 'a.pdf' };
  const original = page({ doc: 's1', index: 0 });
  assert.equal(await (await authorize(session, [original], 'download')).commit(), true);
  assert.equal(server.free, 4);
  // Duplicated twice: same source page, new page entries.
  const copies = [{ ...structuredClone(original), uid: 'copy1' }, { ...structuredClone(original), uid: 'copy2' }];
  assert.notEqual(pageKey(copies[0]), pageKey(original));
  const ticket = await authorize(session, [original, ...copies], 'download');
  assert.equal(ticket.pages, 2);
  assert.equal(await ticket.commit(), true);
  assert.equal(server.free, 2);
  // Rotated and reordered: nothing new.
  const rotated = [{ ...copies[1], rotate: 90 }, { ...original, rotate: 180 }, copies[0]];
  const again = await authorize(session, rotated, 'download');
  assert.equal(again.pages, 0);
  assert.equal(await again.commit(), true);
  assert.equal(server.free, 2);
  // The same page listed twice in one export (overlapping split ranges) is one page.
  const third = page({ doc: 's1', index: 2 });
  const twice = await authorize(session, [third, third], 'split');
  assert.equal(twice.pages, 1);
});

test('the paywall closed without buying: nothing is handed over or marked paid', async () => {
  server.free = 0;
  billing.setAccount(server.account());
  const session = { name: 'a.pdf' };
  const p = page();
  assert.equal(await authorize(session, [p], 'download'), null);
  assert.equal(paywallCalls, 1);
  assert.equal(session.paidKeys.has(pageKey(p)), false);
});
