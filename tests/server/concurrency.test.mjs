// Requests that arrive at the same time, and a server that is killed in the
// middle of them: every page is charged once and every payment credited once.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startApp, fakeDist, opId, consume, buyTest, me } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BANK = { BANK_CODE: 'MB', BANK_ACCOUNT: '1903456789012', SEPAY_API_KEY: 'sepay-key-1234567' };
const hook = (srv, body) => srv.client().post('/api/pay/sepay/webhook', body, { headers: { authorization: 'Apikey sepay-key-1234567' } });
const count = (list, status) => list.filter((r) => r.status === status).length;

describe('charges sent at the same time', () => {
  let srv;
  before(async () => {
    srv = await startApp({ PAYMENTS_TEST_MODE: '1', ...BANK });
  });
  after(() => srv.close());

  test('20 charges of one page on an account with 5 pages: exactly 5 go through', async () => {
    const c = srv.client();
    await me(c);
    const results = await Promise.all(Array.from({ length: 20 }, () => consume(c, 1)));
    assert.equal(count(results, 200), 5);
    assert.equal(count(results, 402), 15);
    const acc = await me(c);
    assert.equal(acc.available, 0);
    assert.equal(srv.app.db.get('SELECT COUNT(*) AS n, SUM(pages) AS pages FROM usage WHERE account_id = (SELECT id FROM accounts WHERE public_id = ?)', acc.id).pages, 5);
  });

  test('30 charges of 3 pages on 5 free and 20 purchased pages: 8 go through, the balance never goes below zero', async () => {
    const c = srv.client();
    await buyTest(c, 'p20');
    const results = await Promise.all(Array.from({ length: 30 }, () => consume(c, 3)));
    assert.equal(count(results, 200), 8);
    assert.equal(count(results, 402), 22);
    const acc = await me(c);
    assert.equal(acc.free.remaining + acc.credits, 1);
    const row = srv.app.db.get('SELECT * FROM accounts WHERE public_id = ?', acc.id);
    assert.equal(row.pages_total, 24);
    // The ledger adds up to the balance.
    assert.equal(srv.app.db.get('SELECT SUM(delta) AS s FROM ledger WHERE account_id = ?', row.id).s, row.credits);
  });

  test('one charge sent 10 times at once (retries of a lost answer) is charged once', async () => {
    const c = srv.client();
    await me(c);
    const id = opId();
    const results = await Promise.all(Array.from({ length: 10 }, () => consume(c, 2, id)));
    assert.equal(count(results, 200), 10);
    for (const r of results) assert.deepEqual(r.json.charged, { free: 2, paid: 0 });
    assert.equal((await me(c)).free.remaining, 3);
  });
});

describe('payments reported at the same time', () => {
  let srv;
  before(async () => {
    srv = await startApp({ PAYMENTS_TEST_MODE: '1', ...BANK });
  });
  after(() => srv.close());

  test('5 completions of one test order add the pages once', async () => {
    const c = srv.client();
    const created = await c.post('/api/orders', { packId: 'p20', provider: 'test' });
    const results = await Promise.all(Array.from({ length: 5 }, () => c.post('/api/pay/test/complete', { orderId: created.json.order.id })));
    assert.equal(count(results, 200), 5);
    assert.deepEqual(results.map((r) => r.json.status).sort(), ['duplicate', 'duplicate', 'duplicate', 'duplicate', 'paid']);
    assert.equal((await me(c)).credits, 20);
  });

  test('one bank notification delivered 5 times at once credits once', async () => {
    const c = srv.client();
    const { order } = (await c.post('/api/orders', { packId: 'p100', provider: 'bank' })).json;
    const tx = { id: 51001, transferType: 'in', transferAmount: 39000, content: `CK ${order.code}`, accountNumber: '1903456789012' };
    const results = await Promise.all(Array.from({ length: 5 }, () => hook(srv, tx)));
    assert.deepEqual(results.map((r) => r.json.status).sort(), ['duplicate', 'duplicate', 'duplicate', 'duplicate', 'paid']);
    assert.equal((await me(c)).credits, 100);
  });

  test('two transfers for one order at once: one pays it, the other is kept for the admin', async () => {
    const c = srv.client();
    const { order } = (await c.post('/api/orders', { packId: 'p20', provider: 'bank' })).json;
    const results = await Promise.all([52001, 52002].map((id) => hook(srv, { id, transferType: 'in', transferAmount: 10000, content: order.code, accountNumber: '1903456789012' })));
    assert.deepEqual(results.map((r) => r.json.status).sort(), ['already_paid', 'paid']);
    assert.equal((await me(c)).credits, 20);
    const kept = srv.app.db.all('SELECT status FROM payments WHERE order_id = ? ORDER BY status', order.id).map((p) => p.status);
    assert.deepEqual(kept, ['extra', 'matched']);
  });

  test('a transfer and the admin confirming the same order at once credit it once', async () => {
    const admin = await startApp({ ...BANK, ADMIN_TOKEN: 'admin-token-123456' });
    try {
      const c = admin.client();
      const { order } = (await c.post('/api/orders', { packId: 'p20', provider: 'bank' })).json;
      const [byHook, byAdmin] = await Promise.all([
        admin.client().post('/api/pay/sepay/webhook', { id: 53001, transferType: 'in', transferAmount: 10000, content: order.code, accountNumber: '1903456789012' }, { headers: { authorization: 'Apikey sepay-key-1234567' } }),
        admin.client().post('/api/admin/orders/confirm', { order: order.code }, { headers: { authorization: 'Bearer admin-token-123456' } }),
      ]);
      assert.equal(byHook.status, 200);
      assert.equal(byAdmin.status, 200);
      assert.deepEqual([byHook.json.status, byAdmin.json.status].sort(), ['already_paid', 'paid']);
      assert.equal((await me(c)).credits, 20);
    } finally {
      await admin.close();
    }
  });
});

describe('PayPal returns at the same time', () => {
  test('the return address opened 4 times at once (reloads) captures and credits once', async () => {
    const API = 'https://api-m.sandbox.paypal.com';
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    let unit = null;
    let captured = false;
    let captures = 0;
    const done = () => ({ id: 'PPORDER1', status: 'COMPLETED', purchase_units: [{ reference_id: unit.reference_id, payments: { captures: [{ id: 'CAP-1', status: 'COMPLETED', amount: unit.amount, custom_id: unit.custom_id }] } }] });
    const fetchImpl = async (url, init = {}) => {
      const u = String(url);
      // PayPal answers after a moment, so the four requests overlap.
      await new Promise((r) => setTimeout(r, 15));
      if (u === `${API}/v1/oauth2/token`) return json(200, { access_token: 't', expires_in: 3600 });
      if (u === `${API}/v2/checkout/orders` && init.method === 'POST') {
        unit = JSON.parse(init.body).purchase_units[0];
        return json(200, { id: 'PPORDER1', status: 'PAYER_ACTION_REQUIRED', links: [{ href: 'https://www.sandbox.paypal.com/checkoutnow?token=PPORDER1', rel: 'payer-action' }] });
      }
      if (u.endsWith('/v2/checkout/orders/PPORDER1/capture')) {
        captures++;
        if (captured) return json(422, { name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] });
        captured = true;
        return json(201, done());
      }
      if (u.endsWith('/v2/checkout/orders/PPORDER1')) return json(200, done());
      return json(404, {});
    };
    const srv = await startApp({ PAYPAL_CLIENT_ID: 'id', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_ENV: 'sandbox', SITE_URL: 'https://pdf.mysite.test' }, { fetchImpl });
    try {
      const c = srv.client();
      const created = await c.post('/api/orders', { packId: 'p100', provider: 'paypal' });
      assert.equal(created.status, 200, created.text);
      const results = await Promise.all(Array.from({ length: 4 }, () => c.get('/api/pay/paypal/return?token=PPORDER1')));
      for (const r of results) assert.match(r.headers.get('location'), /^\/pay\/done\/\?status=paid&order=/);
      assert.equal(captures, 4);
      assert.equal((await me(c)).credits, 100);
      assert.equal(srv.app.db.get("SELECT COUNT(*) AS n FROM payments WHERE provider = 'paypal'").n, 1);
    } finally {
      await srv.close();
    }
  });
});

describe('a server killed while charging and crediting', () => {
  test('after every kill -9 the clients repeat their requests: nothing is lost, nothing counted twice', { timeout: 60000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfedit-crash-'));
    const dist = fakeDist();
    // A port that stays the same over the restarts.
    const port = await new Promise((resolve) => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
    });
    const url = `http://127.0.0.1:${port}`;
    const env = { PATH: process.env.PATH, DATA_DIR: dir, DIST_DIR: dist, PORT: String(port), HOST: '127.0.0.1', FREE_PAGES: '5', FREE_IP_DAILY_PAGES: '0', ...BANK };
    let child = null;
    let errors = '';
    const start = () =>
      new Promise((resolve, reject) => {
        child = spawn(process.execPath, ['server/index.mjs'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', (d) => {
          out += d;
          if (/đang chạy tại/.test(out)) resolve();
        });
        child.stderr.on('data', (d) => (errors += d));
        child.once('exit', (code) => code !== null && code !== 0 && reject(new Error(`the server stopped with ${code}: ${errors}`)));
      });
    const kill = (signal) =>
      new Promise((resolve) => {
        child.once('exit', resolve);
        child.kill(signal);
      });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // Sends a request until it is answered (the server may be down or dying).
    const call = async (jar, p, body, headers = {}) => {
      for (let attempt = 0; ; attempt++) {
        // A request that never gets an answer is a failure, not a reason to hang.
        if (stop || attempt > 300) throw new Error(`no answer for ${p} after ${attempt} attempts`);
        try {
          const res = await fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(jar.cookie ? { cookie: jar.cookie } : {}), ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(3000) });
          const set = res.headers.getSetCookie();
          if (set.length) jar.cookie = set[0].split(';')[0];
          const data = await res.json();
          if (res.status < 500) return { status: res.status, json: data };
        } catch {
          /* dropped connection: the same request is sent again */
        }
        await sleep(10 + Math.random() * 20);
      }
    };
    let stop = false;
    const clients = Array.from({ length: 4 }, () => ({ jar: {}, confirmed: 0 }));
    let last = false;
    const run = async (client, i) => {
      for (let n = 1; !last; n++) {
        const pages = 1 + (n % 3);
        const r = await call(client.jar, '/api/usage/consume', { pages, opId: `crash-${i}-${String(n).padStart(6, '0')}`, action: 'test' });
        if (r.status === 200) client.confirmed += pages;
        else if (r.status === 429) await sleep(40);
        else {
          assert.equal(r.status, 402, JSON.stringify(r.json));
          // Out of pages: buy a pack; the bank reports the transfer twice.
          const order = await call(client.jar, '/api/orders', { packId: 'p20', provider: 'bank' });
          if (order.status !== 200) continue;
          const tx = { id: `${i}${n}`, transferType: 'in', transferAmount: 10000, content: order.json.order.code, accountNumber: '1903456789012' };
          for (let k = 0; k < 2; k++) await call({}, '/api/pay/sepay/webhook', tx, { Authorization: 'Apikey sepay-key-1234567' });
        }
        // About 100 charges a second in all: the kills land between and inside them.
        await sleep(5 + Math.random() * 10);
      }
    };
    try {
      await start();
      const running = clients.map(run);
      for (let k = 0; k < 6; k++) {
        await sleep(250 + Math.random() * 350);
        await kill('SIGKILL');
        await start();
      }
      await sleep(300);
      last = true;
      const settled = await Promise.allSettled(running.map((p) => Promise.race([p, sleep(8000).then(() => Promise.reject(new Error('a client did not finish')))])));
      for (const r of settled) if (r.status === 'rejected') throw r.reason;
      await kill('SIGTERM');

      const db = new DatabaseSync(path.join(dir, 'pdfedit.sqlite'));
      try {
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
        const accounts = db.prepare('SELECT * FROM accounts').all();
        assert.equal(accounts.length, clients.length);
        let charged = 0;
        for (const a of accounts) {
          const usage = db.prepare('SELECT COALESCE(SUM(pages), 0) AS pages, COALESCE(SUM(free_pages), 0) AS free, COALESCE(SUM(paid_pages), 0) AS paid FROM usage WHERE account_id = ?').get(a.id);
          const bought = db.prepare("SELECT COALESCE(SUM(pages), 0) AS pages, COUNT(*) AS n FROM orders WHERE account_id = ? AND status = 'paid'").get(a.id);
          const matched = db.prepare("SELECT COUNT(*) AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.account_id = ? AND p.status = 'matched'").get(a.id);
          const ledger = db.prepare('SELECT COALESCE(SUM(delta), 0) AS s FROM ledger WHERE account_id = ?').get(a.id);
          // Every paid order has one payment, and the balance is what was bought minus what was used.
          assert.equal(matched.n, bought.n);
          assert.equal(a.credits, bought.pages - usage.paid);
          assert.equal(ledger.s, a.credits);
          assert.equal(a.free_used, usage.free);
          assert.equal(a.pages_total, usage.pages);
          assert.ok(a.free_used <= 5 && a.credits >= 0);
          charged += usage.pages;
          // The server charged exactly what this client was told it was charged.
          const client = clients.find((c) => decodeURIComponent(c.jar.cookie.split('=')[1]).startsWith(`${a.id}.`));
          assert.equal(usage.pages, client.confirmed, `account ${a.public_id}`);
        }
        assert.ok(charged > 50, `the test charged pages (${charged})`);
        assert.ok(db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'paid'").get().n >= 4, 'packs were bought');
      } finally {
        db.close();
      }
    } finally {
      stop = true;
      if (child && child.exitCode === null && child.signalCode === null) await kill('SIGKILL');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(dist, { recursive: true, force: true });
    }
  });
});
