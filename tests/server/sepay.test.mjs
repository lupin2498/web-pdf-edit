// Bank transfers reported by the SePay webhook.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startApp, fakeClock, BANK_ENV, ADMIN_TOKEN, me, MINUTE, HOUR } from './helpers.mjs';

let txSeq = 1000;
function tx({ id = ++txSeq, content, amount, type = 'in', account = '1903456789012', subAccount = null, code = null } = {}) {
  return {
    id,
    gateway: 'MBBank',
    transactionDate: '2026-11-12 10:00:00',
    accountNumber: account,
    subAccount,
    code,
    content,
    transferType: type,
    transferAmount: amount,
    accumulated: 1000000,
    referenceCode: `FT${id}`,
    description: `BankAPINotify ${content || ''}`,
  };
}

const hook = (srv, body, headers = {}) =>
  srv.client().request('POST', '/api/pay/sepay/webhook', {
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json', authorization: 'Apikey sepay-key-1234567', ...headers },
  });

async function bankOrder(srv, packId = 'p100') {
  const c = srv.client();
  const r = await c.post('/api/orders', { packId, provider: 'bank' });
  assert.equal(r.status, 200);
  return { c, order: r.json.order };
}

describe('SePay webhook with an API key', () => {
  let srv;
  let clock;
  before(async () => {
    clock = fakeClock();
    srv = await startApp({ ...BANK_ENV, ORDER_TTL_MINUTES: '30' }, { clock });
  });
  after(() => srv.close());

  test('requests without the right key are refused', async () => {
    const body = tx({ content: 'x', amount: 1000 });
    for (const authorization of [undefined, '', 'Apikey wrong', 'sepay-key-1234', 'Basic sepay-key-1234567']) {
      const headers = authorization === undefined ? { authorization: '' } : { authorization };
      const r = await hook(srv, body, headers);
      assert.equal(r.status, 401, String(authorization));
      assert.deepEqual(r.json, { success: false, error: 'unauthorized' });
    }
  });

  test('the key is accepted with the documented prefixes', async () => {
    for (const authorization of ['Apikey sepay-key-1234567', 'apikey sepay-key-1234567', 'Bearer Apikey sepay-key-1234567', 'Bearer sepay-key-1234567']) {
      const r = await hook(srv, tx({ content: 'no code', amount: 1000 }), { authorization });
      assert.equal(r.status, 200, authorization);
      assert.equal(r.json.success, true);
    }
  });

  test('a transfer with the order code in a noisy description pays the order', async () => {
    const { c, order } = await bankOrder(srv);
    const code = order.code.toLowerCase();
    const content = `MBVCB.12345678.${code.slice(0, 5)}-${code.slice(5)} thanh toan`;
    const r = await hook(srv, tx({ content, amount: 39000 }));
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { success: true, status: 'paid' });
    const a = await me(c);
    assert.equal(a.credits, 100);
    const o = (await c.get(`/api/orders/${order.id}`)).json.order;
    assert.equal(o.status, 'paid');
    assert.equal(o.paidAt, clock());
  });

  test('the webhook address also works with a trailing slash', async () => {
    const { c, order } = await bankOrder(srv);
    const r = await srv.client().request('POST', '/api/pay/sepay/webhook/', {
      body: JSON.stringify(tx({ content: order.code, amount: 39000 })),
      headers: { 'content-type': 'application/json', authorization: 'Apikey sepay-key-1234567' },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { success: true, status: 'paid' });
    assert.equal((await me(c)).credits, 100);
  });

  test('the same notification twice credits once', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    const body = tx({ content: order.code, amount: 10000 });
    assert.equal((await hook(srv, body)).json.status, 'paid');
    assert.equal((await hook(srv, body)).json.status, 'duplicate');
    assert.equal((await me(c)).credits, 20);
  });

  test('a notification without an id is still recognised when repeated', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    const body = { ...tx({ content: order.code, amount: 10000 }), id: undefined };
    assert.equal((await hook(srv, body)).json.status, 'paid');
    assert.equal((await hook(srv, body)).json.status, 'duplicate');
    assert.equal((await me(c)).credits, 20);
  });

  test('an underpaid order stays open and is flagged; the rest can follow', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    const r = await hook(srv, tx({ content: order.code, amount: 9000 }));
    assert.equal(r.json.status, 'underpaid');
    assert.equal((await c.get(`/api/orders/${order.id}`)).json.order.status, 'pending');
    assert.equal((await me(c)).credits, 0);
    const flagged = srv.billing.adminPayments({ attention: true });
    assert.ok(flagged.some((p) => p.orderId === order.id && p.status === 'underpaid'));
    // A full payment later settles it.
    assert.equal((await hook(srv, tx({ content: order.code, amount: 10000 }))).json.status, 'paid');
    assert.equal((await me(c)).credits, 20);
  });

  test('an overpaid order is paid, and the admin is shown the payment with the price next to it', async () => {
    const before = srv.billing.stats().payments.needAttention;
    const { c, order } = await bankOrder(srv, 'p20');
    assert.equal((await hook(srv, tx({ id: 4242, content: order.code, amount: 20000 }))).json.status, 'paid');
    assert.equal((await me(c)).credits, 20);
    // The buyer sent twice the price: listed for the admin (to refund the difference), counted on the dashboard.
    const flagged = srv.billing.adminPayments({ attention: true }).find((p) => p.orderId === order.id);
    assert.deepEqual({ id: flagged.id, status: flagged.status, amount: flagged.amount, orderCode: flagged.orderCode, orderAmount: flagged.orderAmount }, { id: 'bank:sepay-4242', status: 'overpaid', amount: 20000, orderCode: order.code, orderAmount: 10000 });
    assert.equal(srv.billing.stats().payments.needAttention, before + 1);
    // A transfer of exactly the price is not.
    const exact = await bankOrder(srv, 'p20');
    assert.equal((await hook(srv, tx({ content: exact.order.code, amount: 10000 }))).json.status, 'paid');
    assert.equal(srv.billing.adminPayments({ attention: true }).some((p) => p.orderId === exact.order.id), false);
    assert.equal(srv.billing.adminPayments({}).find((p) => p.orderId === exact.order.id).status, 'matched');
    assert.equal(srv.billing.stats().payments.needAttention, before + 1);
  });

  test('outgoing transfers are ignored and not recorded', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    const body = tx({ content: order.code, amount: 10000, type: 'out' });
    const r = await hook(srv, body);
    assert.deepEqual(r.json, { success: true, status: 'ignored' });
    assert.equal((await me(c)).credits, 0);
    assert.equal(srv.billing.db.get('SELECT COUNT(*) AS n FROM payments WHERE id = ?', `bank:sepay-${body.id}`).n, 0);
  });

  test('a transfer to another account is kept as unmatched', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    const body = tx({ content: order.code, amount: 10000, account: '999999999' });
    assert.equal((await hook(srv, body)).json.status, 'not_found');
    assert.equal((await me(c)).credits, 0);
    assert.equal(srv.billing.db.get('SELECT status FROM payments WHERE id = ?', `bank:sepay-${body.id}`).status, 'unmatched');
  });

  test('a transfer without a known code is kept as unmatched', async () => {
    const body = tx({ content: 'CHUYEN TIEN PEZZZZZZZZ', amount: 10000 });
    assert.equal((await hook(srv, body)).json.status, 'not_found');
    const row = srv.billing.db.get('SELECT * FROM payments WHERE id = ?', `bank:sepay-${body.id}`);
    assert.equal(row.status, 'unmatched');
    assert.equal(row.order_id, null);
    assert.match(row.content, /CHUYEN TIEN/);
  });

  test('a second payment for a paid order is flagged as extra', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    await hook(srv, tx({ content: order.code, amount: 10000 }));
    const second = tx({ content: order.code, amount: 10000 });
    assert.equal((await hook(srv, second)).json.status, 'already_paid');
    assert.equal((await me(c)).credits, 20);
    assert.equal(srv.billing.db.get('SELECT status FROM payments WHERE id = ?', `bank:sepay-${second.id}`).status, 'extra');
  });

  test('the code may come in the code field alone', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    assert.equal((await hook(srv, tx({ content: 'IBFT chuyen tien', code: order.code, amount: 10000 }))).json.status, 'paid');
    assert.equal((await me(c)).credits, 20);
  });

  test('the prefix may appear elsewhere in the description', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    const content = `OPEN PE PEOPLE SPEED PE${order.code.slice(2, 6)} ${order.code} PE`;
    assert.equal((await hook(srv, tx({ content, amount: 10000 }))).json.status, 'paid');
    assert.equal((await me(c)).credits, 20);
  });

  test('a late payment for an expired order is still credited', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    clock.advance(45 * MINUTE);
    assert.equal((await c.get(`/api/orders/${order.id}`)).json.order.status, 'expired');
    assert.equal((await hook(srv, tx({ content: order.code, amount: 10000 }))).json.status, 'paid');
    assert.equal((await me(c)).credits, 20);
  });

  test('a body that is not JSON is refused', async () => {
    const r = await hook(srv, '{not json');
    assert.equal(r.status, 400);
    assert.equal(r.json.success, false);
  });

  test('a webhook set up with another content type is refused and the admin is told why', async () => {
    // What SePay sends when "x-www-form-urlencoded" was chosen in its webhook form.
    const form = 'id=93001&gateway=MBBank&transferType=in&transferAmount=10000&content=PEABCDEFGH&accountNumber=1903456789012';
    const before = srv.billing.stats().payments.needAttention;
    for (let i = 0; i < 3; i++) {
      // SePay repeats a delivery that was not accepted.
      const r = await hook(srv, form, { 'content-type': 'application/x-www-form-urlencoded' });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'bad_json');
    }
    const flagged = srv.billing.adminPayments({ attention: true }).filter((p) => /không đọc được.*id=93001/.test(p.content || ''));
    assert.equal(flagged.length, 1, 'one entry, however often the same delivery is repeated');
    assert.match(flagged[0].content, /chọn kiểu dữ liệu gửi đi là application\/json.*transferAmount=10000/);
    assert.equal(flagged[0].status, 'unmatched');
    assert.equal(srv.billing.stats().payments.needAttention, before + 1);
    // Without the key nothing is recorded.
    await hook(srv, form, { authorization: 'Apikey wrong', 'content-type': 'application/x-www-form-urlencoded' });
    assert.equal(srv.billing.stats().payments.needAttention, before + 1);
  });
});

describe('SePay webhook with a virtual account', () => {
  let srv;
  before(async () => {
    srv = await startApp({ ...BANK_ENV, BANK_ACCOUNT: 'VQRQ123456' });
  });
  after(() => srv.close());

  test('the virtual account number is reported as subAccount', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    const r = await hook(srv, tx({ content: order.code, amount: 10000, account: '1903456789012', subAccount: 'VQRQ123456' }));
    assert.equal(r.json.status, 'paid');
    assert.equal((await me(c)).credits, 20);
  });
});

describe('SePay webhook with an HMAC signature', () => {
  let srv;
  let clock;
  const secret = 'whsec_test_secret';
  before(async () => {
    clock = fakeClock();
    srv = await startApp({ ...BANK_ENV, SEPAY_API_KEY: '', SEPAY_WEBHOOK_SECRET: secret }, { clock });
  });
  after(() => srv.close());

  const sign = (raw, ts) => `sha256=${crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex')}`;
  const signed = (raw, ts = String(Math.floor(clock() / 1000)), sig = sign(raw, ts)) =>
    srv.client().request('POST', '/api/pay/sepay/webhook', { body: raw, headers: { 'content-type': 'application/json', 'x-sepay-signature': sig, 'x-sepay-timestamp': ts } });

  test('a correctly signed notification is accepted', async () => {
    const { c, order } = await bankOrder(srv, 'p20');
    const raw = JSON.stringify(tx({ content: order.code, amount: 10000 }));
    const r = await signed(raw);
    assert.equal(r.status, 200);
    assert.equal(r.json.status, 'paid');
    assert.equal((await me(c)).credits, 20);
  });

  test('timestamps in milliseconds are accepted too', async () => {
    const raw = JSON.stringify(tx({ content: 'nothing', amount: 1000 }));
    assert.equal((await signed(raw, String(clock()))).status, 200);
  });

  test('a changed body, an old timestamp or the API key are refused', async () => {
    const raw = JSON.stringify(tx({ content: 'x', amount: 1000 }));
    const ts = String(Math.floor(clock() / 1000));
    assert.equal((await signed(raw.replace('1000', '9000'), ts, sign(raw, ts))).status, 401);
    const old = String(Math.floor(clock() / 1000) - 6 * 60);
    assert.equal((await signed(raw, old)).status, 401);
    const future = String(Math.floor(clock() / 1000) + 6 * 60);
    assert.equal((await signed(raw, future)).status, 401);
    assert.equal((await signed(raw, 'abc', sign(raw, 'abc'))).status, 401);
    const withKey = await hook(srv, raw, { authorization: 'Apikey sepay-key-1234567' });
    assert.equal(withKey.status, 401);
  });
});

describe('SePay webhook without configuration', () => {
  test('is not available without a bank account or without a key', async () => {
    for (const env of [{}, { ...BANK_ENV, SEPAY_API_KEY: '' }]) {
      const srv = await startApp(env);
      try {
        const r = await hook(srv, tx({ content: 'x', amount: 1 }));
        assert.equal(r.status, 404);
      } finally {
        await srv.close();
      }
    }
  });

  test('behind a proxy on the same machine without TRUST_PROXY, a stranger cannot lock SePay or the admin out, and /admin/ says what to set', async () => {
    // Caddy on the same machine, TRUST_PROXY forgotten: every request comes
    // from 127.0.0.1. Wrong keys of one visitor must not stop the payments
    // of SePay, nor wrong admin tokens lock out the owner.
    const srv = await startApp({ ...BANK_ENV, ADMIN_TOKEN });
    try {
      const from = (ip, key) => hook(srv, tx({ content: 'x', amount: 1 }), { authorization: `Apikey ${key}`, 'x-forwarded-for': ip });
      for (let i = 0; i < 61; i++) await from('203.0.113.9', `guess-${i}`);
      assert.equal((await from('203.0.113.9', BANK_ENV.SEPAY_API_KEY)).status, 429);
      // A visitor writing its own header gains nothing: the proxy appends the real address.
      assert.equal((await from('198.51.100.7, 203.0.113.9', BANK_ENV.SEPAY_API_KEY)).status, 429);
      assert.equal((await from('198.51.100.7', BANK_ENV.SEPAY_API_KEY)).status, 200);
      const admin = (ip, token) => srv.client().get('/api/admin/stats', { headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': ip } });
      for (let i = 0; i < 21; i++) await admin('203.0.113.9', `guess-number-${i}-0000`);
      assert.equal((await admin('203.0.113.9', ADMIN_TOKEN)).status, 429);
      const stats = await admin('192.0.2.44', ADMIN_TOKEN);
      assert.equal(stats.status, 200);
      const warning = stats.json.config.warnings.find((w) => w.includes('TRUST_PROXY'));
      assert.match(warning || '', /TRUST_PROXY=1/);
      assert.match(warning, /reverse proxy/);
      assert.ok(srv.logs.some(([level, text]) => level === 'warn' && text === warning), 'the same sentence is in the log');
    } finally {
      await srv.close();
    }
  });

  test('after 60 wrong keys from an address nothing more is tried for an hour, not even the right key', async () => {
    const clock = fakeClock();
    const srv = await startApp({ ...BANK_ENV, TRUST_PROXY: '1' }, { clock });
    try {
      const from = (ip, key) => hook(srv, tx({ content: 'x', amount: 1 }), { authorization: `Apikey ${key}`, 'x-forwarded-for': ip });
      for (let i = 0; i < 60; i++) assert.equal((await from('203.0.113.9', `guess-${i}`)).status, 401);
      const refused = await from('203.0.113.9', 'guess-61');
      assert.equal(refused.status, 429);
      assert.ok(Number(refused.headers.get('retry-after')) > 0);
      // Guessing cannot go on behind the limit.
      assert.equal((await from('203.0.113.9', BANK_ENV.SEPAY_API_KEY)).status, 429);
      // SePay itself, from its own address, is not affected, however often it calls.
      for (let i = 0; i < 70; i++) assert.equal((await from('198.51.100.7', BANK_ENV.SEPAY_API_KEY)).status, 200);
      clock.advance(HOUR + 1000);
      assert.equal((await from('203.0.113.9', BANK_ENV.SEPAY_API_KEY)).status, 200);
    } finally {
      await srv.close();
    }
  });
});
