// The admin API after a year of busy trade: 30,000 orders, 12,000 accounts,
// 300,000 exports in the database.
//
// The lists stay short and say that there is more, an order of months ago
// can still be found (by its code, the one thing the buyer and the bank
// statement both have) and confirmed, and no request takes long: the server
// answers one request at a time, a slow one holds up every visitor.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, BANK_ENV, ADMIN_TOKEN, fillBusyShop, busyOrderCode, consume, me } from './helpers.mjs';

const auth = { authorization: `Bearer ${ADMIN_TOKEN}` };
// Order 25,001 of 30,000: ten months old, run out without payment.
const OLD = 25001;

describe('admin API with 30,000 orders', () => {
  let srv;
  let admin;
  before(async () => {
    srv = await startApp({ ...BANK_ENV, ADMIN_TOKEN, PAYMENTS_TEST_MODE: '1' });
    fillBusyShop(srv.billing);
    admin = srv.client(auth);
  });
  after(() => srv.close());

  const timed = async (fn) => {
    const t0 = performance.now();
    const result = await fn();
    return { ms: performance.now() - t0, result };
  };

  test('the lists show the newest 200 and say that there are more', async () => {
    for (const filter of ['', '?status=paid', '?status=expired', '?status=cancelled']) {
      const { orders, more } = (await admin.get(`/api/admin/orders${filter}`)).json;
      assert.equal(orders.length, 200, filter);
      assert.equal(more, true, filter);
      assert.ok(orders.every((o, i) => i === 0 || o.createdAt <= orders[i - 1].createdAt), `${filter}: newest first`);
    }
    const open = (await admin.get('/api/admin/orders?status=pending')).json;
    assert.equal(open.orders.length, 30);
    assert.equal(open.more, false);
    const payments = (await admin.get('/api/admin/payments?attention=1')).json;
    assert.equal(payments.payments.length, 200);
    assert.equal(payments.more, true);
    assert.equal((await admin.get('/api/admin/stats')).json.stats.payments.needAttention, 310);
  });

  test('an order of months ago is found by its code, however it is typed, and can be confirmed', async () => {
    const code = busyOrderCode(OLD);
    // Not among the 200 newest of any list.
    for (const filter of ['', '?status=expired']) assert.equal((await admin.get(`/api/admin/orders${filter}`)).json.orders.some((o) => o.code === code), false);
    for (const typed of [code, code.toLowerCase(), ` ${code.slice(0, 4)} ${code.slice(4)} `, code.slice(2), `NGUYEN VAN AN chuyen tien ${code} mua goi trang`]) {
      const r = await admin.get(`/api/admin/orders?code=${encodeURIComponent(typed)}`);
      assert.equal(r.status, 200, typed);
      assert.deepEqual(r.json.orders.map((o) => [o.code, o.status, o.account]), [[code, 'expired', `B${String(OLD % 12000).padStart(9, '0')}`]], typed);
      assert.equal(r.json.more, false);
    }
    for (const typed of ['PEZZZZZZZZ', 'ZZZZZZZZ', 'x', "' OR 1=1 --", '%']) assert.deepEqual((await admin.get(`/api/admin/orders?code=${encodeURIComponent(typed)}`)).json.orders, [], typed);
    // The same search without the token tells nothing.
    assert.equal((await srv.client().get(`/api/admin/orders?code=${code}`)).status, 401);
    const before = (await admin.get(`/api/admin/account?ref=${code}`)).json.account;
    const r = await admin.post('/api/admin/orders/confirm', { order: code, note: 'seen on the statement' });
    assert.equal(r.json.status, 'paid');
    assert.deepEqual((await admin.get(`/api/admin/orders?code=${code}`)).json.orders.map((o) => [o.code, o.status]), [[code, 'paid']]);
    assert.equal((await admin.get(`/api/admin/account?ref=${code}`)).json.account.credits, before.credits + 100);
  });

  test('the account of an order is found by the order code', async () => {
    const code = busyOrderCode(OLD + 1);
    const r = await admin.get(`/api/admin/account?ref=${code.toLowerCase()}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.account.id, `B${String((OLD + 1) % 12000).padStart(9, '0')}`);
    assert.equal((await admin.get('/api/admin/account?ref=PEZZZZZZZZ')).status, 404);
  });

  test('no request takes long', async () => {
    // Measured on a laptop: the dashboard figures 90 ms, everything else under 15 ms.
    const slow = [];
    const check = async (name, limit, fn) => {
      const best = Math.min((await timed(fn)).ms, (await timed(fn)).ms);
      if (best > limit) slow.push(`${name}: ${best.toFixed(0)} ms (limit ${limit} ms)`);
    };
    const ok = async (path) => assert.equal((await admin.get(path)).status, 200, path);
    await check('stats', 2000, () => ok('/api/admin/stats'));
    for (const filter of ['', '?status=paid', '?status=expired', '?status=pending', `?code=${busyOrderCode(OLD + 2)}`]) await check(`orders${filter}`, 500, () => ok(`/api/admin/orders${filter}`));
    await check('payments', 500, () => ok('/api/admin/payments?attention=1'));
    await check('account', 500, () => ok('/api/admin/account?ref=B000000123'));
    // What visitors do.
    const visitor = srv.client();
    await check('me', 300, () => me(visitor));
    await check('consume', 300, async () => assert.equal((await consume(visitor, 1)).status, 200));
    await check('order', 300, async () => assert.equal((await visitor.post('/api/orders', { packId: 'p20', provider: 'bank' })).status, 200));
    await check('webhook', 300, async () =>
      assert.equal((await srv.client().post('/api/pay/sepay/webhook', { id: Math.floor(Math.random() * 1e9), transferType: 'in', transferAmount: 49000, content: 'khong co ma don' }, { headers: { authorization: `Apikey ${BANK_ENV.SEPAY_API_KEY}` } })).status, 200),
    );
    // Housekeeping runs between requests.
    await check('cleanup', 1000, async () => srv.billing.cleanup());
    assert.deepEqual(slow, []);
  });

  test('a list is not longer than 200 rows whatever is asked for', async () => {
    for (const q of ['?limit=100000', '?status=paid&limit=-1', '?status[]=paid', '?status=paid&status=expired']) {
      const r = await admin.get(`/api/admin/orders${q}`);
      assert.equal(r.status, 200, q);
      assert.ok(r.json.orders.length <= 200, q);
      assert.ok(JSON.stringify(r.json).length < 120000, `${q}: ${JSON.stringify(r.json).length} bytes`);
    }
  });
});
