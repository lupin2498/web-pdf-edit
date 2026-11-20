// Input made to break the server: SQL in every string, JSON that parsers
// choke on, keys that reach into object prototypes, addresses that try to
// leave the site directory or to redirect elsewhere. Nothing may answer with
// a server error, change what it should not, or hand out a file of the server.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp, BANK_ENV, ADMIN_TOKEN, opId, buyTest, me } from './helpers.mjs';

const auth = { authorization: `Bearer ${ADMIN_TOKEN}` };
const SQL = ["' OR '1'='1", "'; DROP TABLE accounts;--", '" OR ""="', "1; DELETE FROM orders WHERE '1'='1", "x' UNION SELECT restore_code, restore_code FROM accounts--", '%', '_', "\\'; --", 'NULL', "' OR 1=1 LIMIT 1 OFFSET 1--"];

describe('SQL in every string the server takes', () => {
  let srv;
  let buyer;
  let account;
  before(async () => {
    srv = await startApp({ ...BANK_ENV, PAYMENTS_TEST_MODE: '1', ADMIN_TOKEN });
    buyer = srv.client();
    await buyTest(buyer, 'p100');
    account = await me(buyer);
  });
  after(() => srv.close());

  const counts = () => srv.app.db.get('SELECT (SELECT COUNT(*) FROM accounts) AS accounts, (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COALESCE(SUM(credits), 0) FROM accounts) AS credits');

  test('the restore code and the admin lookup find nothing and change nothing', async () => {
    const before = counts();
    for (const s of SQL) {
      const restore = await srv.client().post('/api/account/restore', { code: s });
      assert.equal(restore.status, 404, s);
      const lookup = await srv.client().get(`/api/admin/account?ref=${encodeURIComponent(s)}`, { headers: auth });
      assert.equal(lookup.status, 404, s);
      const confirm = await srv.client().post('/api/admin/orders/confirm', { order: s, note: s }, { headers: auth });
      assert.equal(confirm.status, 404, s);
      const grant = await srv.client().post('/api/admin/grant', { account: s, pages: 5, note: s }, { headers: auth });
      assert.equal(grant.status, 404, s);
      const list = await srv.client().get(`/api/admin/orders?status=${encodeURIComponent(s)}`, { headers: auth });
      assert.equal(list.status, 200, s);
    }
    assert.deepEqual(counts(), before);
    // The real code still works and the tables are still there.
    assert.equal((await srv.client().post('/api/account/restore', { code: account.restoreCode })).status, 200);
  });

  test('orders, charges and bank notifications', async () => {
    const c = srv.client();
    await me(c);
    for (const s of SQL) {
      assert.equal((await c.post('/api/orders', { packId: s, provider: 'bank' })).status, 400, s);
      assert.equal((await c.post('/api/orders', { packId: 'p20', provider: s })).status, 400, s);
      assert.equal((await c.post('/api/usage/consume', { pages: 1, opId: s, action: s })).status, 400, s);
      // As a note of the action (free text, stored as given).
      assert.equal((await c.post('/api/usage/consume', { pages: 1, opId: opId(), action: s })).status < 500, true, s);
      assert.equal((await c.post('/api/usage/consume', { pages: s, opId: opId(), action: 'x' })).status, 400, s);
      const hook = await srv.client().post('/api/pay/sepay/webhook', { id: s, transferType: 'in', transferAmount: 10000, content: s, code: s, description: s, accountNumber: '1903456789012', referenceCode: s, transactionDate: s }, { headers: { authorization: `Apikey ${BANK_ENV.SEPAY_API_KEY}` } });
      assert.equal(hook.status, 200, s);
      assert.match(hook.json.status, /^(not_found|duplicate)$/, s);
    }
    // The account that bought pages is untouched, every table answers.
    assert.equal((await me(buyer)).credits, 100);
    assert.equal(srv.app.db.get("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('accounts', 'orders', 'payments', 'usage', 'ledger', 'meta', 'ip_usage')").n, 7);
    // Stored as text, not run.
    assert.ok(srv.app.db.get("SELECT COUNT(*) AS n FROM usage WHERE action LIKE '%DROP TABLE%'").n >= 1);
  });
});

describe('JSON that is hard to digest', () => {
  let srv;
  before(async () => {
    srv = await startApp({ ...BANK_ENV, PAYMENTS_TEST_MODE: '1', ADMIN_TOKEN });
  });
  after(() => srv.close());

  // The body exactly as given (a client library would refuse to build some of these).
  const raw = (pathname, body, headers = {}) => srv.raw({ method: 'POST', path: pathname, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers }, body });

  test('half emoji, deep nesting, huge numbers and odd types never give a server error', async () => {
    const deep = `${'{"a":'.repeat(3000)}1${'}'.repeat(3000)}`;
    const deepArray = `${'['.repeat(20000)}${']'.repeat(20000)}`;
    const bodies = [
      '{"pages":1,"opId":"half-emoji-000001","action":"\\ud83d"}',
      '{"pages":1,"opId":"\\ud83d\\ud83d\\ud83d\\ud83d","action":"x"}',
      `{"pages":1,"opId":"deep-nesting-0001","action":${deep}}`,
      deep,
      deepArray,
      '{"pages":12345678901234567890123,"opId":"huge-number-00001"}',
      '{"pages":1e400,"opId":"huge-number-00002"}',
      '{"pages":-0,"opId":"minus-zero-000001"}',
      '{"pages":0.1,"opId":"fraction-0000001"}',
      '{"pages":[1],"opId":"array-pages-00001"}',
      '{"pages":{"valueOf":1},"opId":"object-pages-0001"}',
      '{"pages":true,"opId":"bool-pages-000001"}',
      '{"pages":null,"opId":null,"action":null}',
      '{"pages":"1","opId":["a"],"action":{}}',
      'null',
      '[]',
      '"text"',
      '{"pages":1,"opId":"dup-key-000000001","pages":999999}',
      '{',
      '',
      '﻿{"pages":1,"opId":"bom-first-0000001"}',
      `{"pages":1,"opId":"long-action-00001","action":"${'x'.repeat(50000)}"}`,
    ];
    for (const pathname of ['/api/usage/consume', '/api/orders', '/api/account/restore', '/api/pay/test/complete']) {
      for (const body of bodies) {
        const r = await raw(pathname, body);
        assert.ok(r.status >= 200 && r.status < 500, `${pathname} answered ${r.status} for ${body.slice(0, 60)}`);
      }
    }
    for (const body of bodies) {
      const admin = await raw('/api/admin/grant', body, auth);
      assert.ok(admin.status < 500, `grant answered ${admin.status} for ${body.slice(0, 60)}`);
      const hook = await raw('/api/pay/sepay/webhook', body, { authorization: `Apikey ${BANK_ENV.SEPAY_API_KEY}` });
      assert.ok(hook.status < 500, `webhook answered ${hook.status} for ${body.slice(0, 60)}`);
    }
    // Still healthy, and nothing was logged as a failed request.
    assert.equal((await srv.client().get('/healthz')).status, 200);
    assert.deepEqual(srv.logs.filter(([level, text]) => level === 'error' && /request failed/.test(text)), []);
  });

  test('a bank notification with numbers no account holds', async () => {
    const c = srv.client();
    const { order } = (await c.post('/api/orders', { packId: 'p20', provider: 'bank' })).json;
    for (const [i, amount] of ['99999999999999999999999', '1e400', '-10000', '"10000abc"', 'null', '[10000]', '{"a":1}', 'true', '0.4', '9999.5'].entries()) {
      const r = await raw('/api/pay/sepay/webhook', `{"id":"odd-${i}","transferType":"in","transferAmount":${amount},"content":"${order.code}","accountNumber":"1903456789012"}`, { authorization: `Apikey ${BANK_ENV.SEPAY_API_KEY}` });
      assert.ok(r.status < 500, `amount ${amount}: ${r.status}`);
    }
    // Too little never pays the order; an absurdly large amount does (it is more than the price) and is kept for the admin to see.
    const paid = srv.billing.getOrder(order.id);
    assert.equal(paid.status, 'paid');
    assert.equal((await me(c)).credits, 20);
    assert.equal(srv.app.db.get("SELECT COUNT(*) AS n FROM payments WHERE order_id = ? AND status = 'matched'", order.id).n, 1);
  });

  test('keys that reach into object prototypes change nothing', async () => {
    const c = srv.client();
    const body = `{"__proto__":{"polluted":"yes","credits":999},"constructor":{"prototype":{"polluted":"yes"}},"prototype":{"polluted":"yes"},"pages":1,"opId":"${opId()}","action":"x","toString":"x","hasOwnProperty":"x"}`;
    for (const pathname of ['/api/usage/consume', '/api/orders', '/api/account/restore']) assert.ok((await raw(pathname, body, { cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ') })).status < 500, pathname);
    await raw('/api/admin/grant', body, auth);
    await raw('/api/pay/sepay/webhook', body, { authorization: `Apikey ${BANK_ENV.SEPAY_API_KEY}` });
    assert.equal({}.polluted, undefined);
    assert.equal(Object.prototype.polluted, undefined);
    assert.equal([].polluted, undefined);
    // A cookie named like a prototype property is not a session.
    const odd = await srv.raw({ path: '/api/me', headers: { cookie: '__proto__=x; constructor=y; pe_sid=__proto__.x; hasOwnProperty=1' } });
    assert.equal(odd.status, 200);
    assert.equal(JSON.parse(odd.body.toString()).account.credits, 0);
  });
});

describe('addresses that try to leave the site', () => {
  let srv;
  let dataDir;
  before(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfedit-paths-'));
    srv = await startApp({ ...BANK_ENV, ADMIN_TOKEN, DATA_DIR: dataDir, SESSION_SECRET: 'session-secret-not-to-be-served' });
  });
  after(async () => {
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('no address serves a file from outside the built site', async () => {
    const tries = [];
    const targets = ['etc/passwd', 'server/config.mjs', 'server/index.mjs', 'package.json', '.env', '.env.example', '.git/config', `${path.basename(dataDir)}/pdfedit.sqlite`, 'data/pdfedit.sqlite', 'build.json'];
    for (const t of targets) {
      for (const up of ['../', '..%2f', '..%2F', '%2e%2e/', '%2e%2e%2f', '..%5c', '..\\', '....//', '%252e%252e%252f', '..%c0%af', '..;/']) {
        for (const depth of [1, 2, 3, 6]) {
          tries.push(`/${up.repeat(depth)}${t}`);
          tries.push(`/assets/${up.repeat(depth)}${t}`);
          tries.push(`/app/${up.repeat(depth)}${t}`);
        }
      }
      tries.push(`/${t}`, `//${t}`, `/assets/app-ABCD2345.js/../../${t}`, `/assets/%00/${t}`, `/${t}%00.html`, `/app/index.html/../../${t}`);
    }
    let served = 0;
    for (const p of tries) {
      const r = await srv.raw({ path: p });
      const body = r.body.toString('latin1');
      assert.ok([200, 301, 400, 404].includes(r.status), `${p} answered ${r.status}`);
      assert.equal(/SQLite format 3|root:x:0:0|session-secret-not-to-be-served|"devDependencies"|loadEnvFile|ADMIN_TOKEN=/.test(body), false, `${p} served a file of the server`);
      if (r.status === 200) served++;
    }
    assert.ok(tries.length > 1000, `${tries.length} addresses tried`);
    // Addresses that normalise to a page of the site are answered with that page, nothing else.
    assert.ok(served < tries.length / 2);
  });

  test('redirects stay on the site and take no header from the address', async () => {
    for (const p of [
      '/app',
      '/app?next=https://evil.example/',
      '//evil.example/app',
      '///evil.example/app',
      '/\\evil.example/app',
      '/%5Cevil.example/app',
      '/app%0d%0aSet-Cookie:%20evil=1',
      '/app?x=%0d%0aSet-Cookie:%20evil=1',
      '/app?x=éè',
      '/app/%2e%2e/app',
      '/t%C3%A0i-li%E1%BB%87u',
      '/api/pay/paypal/return?token=..%2F..%2Fevil&next=https://evil.example/',
      '/api/pay/paypal/cancel?token=https://evil.example/',
      '/api/pay/paypal/cancel?token=%0d%0aSet-Cookie:%20evil=1',
    ]) {
      const r = await srv.raw({ path: p });
      assert.ok(r.status < 500, `${p} answered ${r.status}`);
      assert.equal(String(r.headers['set-cookie'] || '').includes('evil'), false, p);
      const location = r.headers.location;
      if (location !== undefined) {
        assert.match(location, /^\/(?![/\\])/, `${p} redirects to ${location}`);
        assert.equal(/evil\.example|[\r\n]/.test(location.split('?')[0]), false, `${p} redirects to ${location}`);
      }
    }
  });

  test('the Host header is not trusted for links when SITE_URL is set', async () => {
    const fixed = await startApp({ SITE_URL: 'https://pdf.mysite.test' });
    try {
      for (const p of ['/robots.txt', '/sitemap.xml', '/']) {
        const r = await fixed.raw({ path: p, headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example' } });
        assert.equal(r.body.toString().includes('evil.example'), false, p);
      }
    } finally {
      await fixed.close();
    }
  });
});
