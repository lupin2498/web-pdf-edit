// The metering of the free edition: src/web/billing.js with the name the
// build writes (__FREE_EDITION__) set to true, as in the static export.
// Nothing is counted, nobody is asked, and every export may go ahead.
//
// Here the name is a global that the code reads when it runs. In a build it
// is replaced for good and the other branch is not in the file at all
// (tests/e2e/30-static-export.test.mjs looks at the built files).
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ---- the browser APIs billing.js uses
const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};
const listeners = [];
globalThis.document = { getElementById: () => null, addEventListener: (type) => listeners.push(`document ${type}`), visibilityState: 'visible' };
globalThis.window = { addEventListener: (type) => listeners.push(`window ${type}`) };
// ---- no server anywhere: a request would fail, and is noted
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  throw new TypeError('Failed to fetch');
};

globalThis.__FREE_EDITION__ = true;
const free = await import('../../src/web/billing.js');

let n = 0;
const pages = (count) => Array.from({ length: count }, () => ({ uid: `p${++n}`, rotate: 0, objects: [] }));

test('every export goes ahead at once: no charge, no question, no request', async () => {
  const seen = { paywall: 0, offline: 0, guard: 0, charged: 0 };
  free.setPaywall(async () => {
    seen.paywall++;
    return false;
  });
  free.setOfflineNotice(() => seen.offline++);
  free.setExportGuard(async () => {
    seen.guard++;
    return false;
  });
  free.billing.addEventListener('charged', () => seen.charged++);
  const session = { name: 'a.pdf' };
  const entries = pages(250);
  for (const action of ['download', 'print', 'to-image']) {
    const ticket = await free.authorize(session, entries, action);
    assert.ok(ticket, `${action}: authorized`);
    assert.equal(ticket.pages, 0, `${action}: nothing to pay`);
    assert.equal(await ticket.commit(), true, `${action}: the file may be handed over`);
    assert.equal(ticket.committed, true);
  }
  assert.deepEqual(seen, { paywall: 0, offline: 0, guard: 0, charged: 0 });
  assert.deepEqual(asked, [], 'no server was asked');
});

test('there is no account to load and nothing to send', async () => {
  const before = JSON.stringify(free.billing.account);
  await free.billing.init();
  await free.billing.refresh();
  assert.deepEqual(await free.billing.consume(3, 'download'), { ok: false, offline: true });
  await assert.rejects(free.billing.createOrder('p20', 'paypal'), (e) => e.status === 0);
  assert.deepEqual(asked, [], 'no server was asked');
  assert.deepEqual(listeners, [], 'nothing waits for a connection to come back');
  assert.equal(JSON.stringify(free.billing.account), before);
});

test('the same code as the build of the server sees it asks the server, and refuses when it is gone', async () => {
  const notices = [];
  free.setOfflineNotice((info) => notices.push(info.pages));
  free.setExportGuard(null);
  globalThis.__FREE_EDITION__ = false;
  try {
    const ticket = await free.authorize({ name: 'b.pdf' }, pages(3), 'download');
    assert.equal(ticket, null, 'no ticket without the server');
    assert.deepEqual(notices, [3]);
    assert.ok(asked.length > 0 && asked.every((u) => /\/api\//.test(u)), `the server was asked: ${asked.join(', ')}`);
  } finally {
    globalThis.__FREE_EDITION__ = true;
  }
});
