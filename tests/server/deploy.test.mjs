// The documented way of running the server must work to the letter: the
// input of these tests is README's deployment section, .env.example and the
// runtime stage of the Dockerfile, started the way systemd starts the service
// (a clean environment, the unit's Environment= lines, stopped by SIGTERM).
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeDist } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const README = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const EXAMPLE = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
const DOCKERFILE = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');

/** The fenced block that follows the marker `<!-- name -->` in README. */
function readmeBlock(name) {
  const m = new RegExp(`<!-- ${name} -->\\s*\`\`\`[a-z]*\\n([\\s\\S]*?)\`\`\``).exec(README);
  assert.ok(m, `README.md has no code block marked <!-- ${name} -->`);
  return m[1];
}

/** KEY=VALUE lines of a block; `<placeholders>` are filled in from `values`. */
function settings(block, values = {}) {
  const out = [];
  for (const line of block.split('\n')) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (!m) continue;
    let value = m[2];
    if (/^<.*>$/.test(value)) {
      assert.ok(m[1] in values, `the test has no value for the placeholder of ${m[1]}`);
      value = values[m[1]];
    }
    out.push([m[1], value]);
  }
  assert.ok(out.length, 'the block has settings');
  return out;
}

/** Edits .env the way a person does: the line that sets the key is replaced. */
function editEnv(text, edits) {
  const lines = text.split('\n');
  for (const [key, value] of edits) {
    const hits = lines.map((l, i) => (l.startsWith(`${key}=`) ? i : -1)).filter((i) => i >= 0);
    assert.equal(hits.length, 1, `.env.example must have exactly one uncommented "${key}=" line for README's "sửa các dòng sau" (found ${hits.length})`);
    lines[hits[0]] = `${key}=${value}`;
  }
  return lines.join('\n');
}

const ADMIN = 'f3a9c1d27b5e48a6c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5';
const MINIMAL = settings(readmeBlock('deploy:env'), { ADMIN_TOKEN: ADMIN });
const BANK = settings(readmeBlock('deploy:bank'), { BANK_ACCOUNT: '1903456789012', BANK_ACCOUNT_NAME: 'TRAN THI B', SEPAY_API_KEY: 'sepay-key-from-dashboard' });

// The unit file of README: its environment and its command.
const UNIT = readmeBlock('deploy:unit');
const UNIT_ENV = Object.fromEntries([...UNIT.matchAll(/^Environment=([A-Z_]+)=(.*)$/gm)].map((m) => [m[1], m[2]]));
const UNIT_ARGS = /^ExecStart=\S*node\s+(.+)$/m.exec(UNIT)[1].trim().split(/\s+/);

// Children run as an unprivileged user when the tests run as root, so that
// file permissions mean what they mean for the service user.
const ROOT_USER = typeof process.getuid === 'function' && process.getuid() === 0;
const CHILD_ID = ROOT_USER ? { uid: 65534, gid: 65534 } : {};

const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

/**
 * An application directory as the runtime image has it: what the Dockerfile
 * copies from the build stage (with a small stand-in for dist/), plus .env.
 */
function appDir(envText) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfedit-deploy-'));
  tmpDirs.push(dir);
  const runtime = DOCKERFILE.slice(DOCKERFILE.indexOf('# ---- runtime'));
  const copies = [...runtime.matchAll(/^COPY --from=build (.+)$/gm)].map((m) => m[1].trim().split(/\s+/));
  assert.ok(copies.length >= 3, 'the runtime stage copies the server from the build stage');
  for (const parts of copies) {
    const dest = parts.pop();
    for (const src of parts) {
      const rel = src.replace(/^\/app\//, '');
      if (rel === 'dist') continue;
      const to = dest.endsWith('/') ? path.join(dir, dest, path.basename(rel)) : path.join(dir, dest);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.cpSync(path.join(ROOT, rel), to, { recursive: true });
    }
  }
  const dist = fakeDist();
  fs.cpSync(dist, path.join(dir, 'dist'), { recursive: true });
  fs.rmSync(dist, { recursive: true, force: true });
  if (envText !== null) fs.writeFileSync(path.join(dir, '.env'), envText);
  if (ROOT_USER) {
    fs.chmodSync(dir, 0o755);
    fs.chownSync(dir, CHILD_ID.uid, CHILD_ID.gid);
  }
  return dir;
}

/** Starts `node server/index.mjs` in `dir` the way the unit file does. */
function startServer(dir, env = {}) {
  // Port 0 = any free port (the environment wins over .env, as with systemd).
  const child = spawn(process.execPath, UNIT_ARGS, { cwd: dir, env: { PATH: process.env.PATH, ...UNIT_ENV, PORT: '0', ...env }, stdio: ['ignore', 'pipe', 'pipe'], ...CHILD_ID });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  // "close" comes after the last output was read ("exit" may come before it).
  const exited = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));
  return {
    child,
    exited,
    get out() {
      return out;
    },
    get err() {
      return err;
    },
    /**
     * Resolves to the address the server says it listens on, once everything
     * it prints at start-up has arrived here. The address is the first line
     * of the summary; the rest and the warnings (on the other stream) follow
     * in the same breath, and reading them before they arrived made a test
     * fail about once in twenty runs.
     */
    async url() {
      for (let i = 0; i < 400; i++) {
        const m = /đang chạy tại (http:\/\/\S+)/.exec(out);
        if (m) {
          // The server answers only after it printed all of it...
          await fetch(`${m[1]}/healthz`).catch(() => {});
          // ...and both pipes have been read when nothing more comes in.
          for (let seen = -1; seen !== out.length + err.length; ) {
            seen = out.length + err.length;
            await new Promise((r) => setTimeout(r, 30));
          }
          return m[1];
        }
        if (child.exitCode !== null) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`the server did not start (exit code ${child.exitCode})\nstdout:\n${out}\nstderr:\n${err}`);
    },
    /** What `systemctl stop` does. */
    async stop() {
      child.kill('SIGTERM');
      return exited;
    },
  };
}

async function withServer(envText, fn, env = {}) {
  const srv = startServer(appDir(envText), env);
  try {
    return await fn(await srv.url(), srv);
  } finally {
    if (srv.child.exitCode === null) await srv.stop();
  }
}

const adminStats = async (url, token = ADMIN) => {
  const r = await fetch(`${url}/api/admin/stats`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: r.status, body: r.status === 200 ? await r.json() : null };
};

const pageConfig = async (url) => JSON.parse(/<script type="application\/json" id="pe-config">([\s\S]*?)<\/script>/.exec(await (await fetch(`${url}/`)).text())[1]);

describe('the deployment steps of README', () => {
  test('every line README says to edit is an uncommented line of .env.example', () => {
    for (const [key] of [...MINIMAL, ...BANK]) assert.equal(EXAMPLE.split('\n').filter((l) => l.startsWith(`${key}=`)).length, 1, key);
    // The unit file runs the server as a production server.
    assert.equal(UNIT_ENV.NODE_ENV, 'production');
    assert.deepEqual(UNIT_ARGS, ['server/index.mjs']);
    // A configuration error must not be retried for ever (see server/index.mjs).
    assert.match(UNIT, /^RestartPreventExitStatus=78$/m);
  });

  test('.env.example with the minimal edits of README runs in production', async () => {
    await withServer(editEnv(EXAMPLE, MINIMAL), async (url, srv) => {
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/, 'HOST=127.0.0.1: only the reverse proxy on the same machine gets in');
      assert.deepEqual(await (await fetch(`${url}/healthz`)).json(), { ok: true });
      const home = await fetch(`${url}/`);
      assert.equal(home.status, 200);
      const me = await fetch(`${url}/api/me`);
      assert.equal(me.status, 200);
      assert.equal((await me.json()).account.free.remaining, 5);
      // SITE_URL is https: cookies are Secure and browsers are told to stay on HTTPS.
      assert.match(me.headers.getSetCookie()[0], /; Secure/);
      assert.equal(me.headers.get('strict-transport-security'), 'max-age=15552000');
      const config = await pageConfig(url);
      assert.equal(config.siteUrl, 'https://tenmien.com');
      assert.equal(config.contactEmail, 'hotro@tenmien.com');
      // The admin page works with the token; nothing is left to fix but the
      // payment details of the next step.
      const stats = await adminStats(url);
      assert.equal(stats.status, 200);
      assert.deepEqual(stats.body.config.warnings, []);
      assert.deepEqual(stats.body.config.providers, []);
      assert.equal((await adminStats(url, 'wrong-token-000000')).status, 401);
      assert.doesNotMatch(srv.out + srv.err, /CẢNH BÁO|LỖI/);
      // `systemctl stop` / `restart` ends it cleanly.
      assert.deepEqual(await srv.stop(), { code: 0, signal: null });
    });
  });

  test('with the bank details of README filled in, transfers go to that account', async () => {
    await withServer(editEnv(EXAMPLE, [...MINIMAL, ...BANK]), async (url, srv) => {
      const config = await pageConfig(url);
      assert.deepEqual(config.providers, ['bank']);
      assert.deepEqual(config.bank, { bankName: 'MB Bank', bankCode: 'MB', account: '1903456789012', accountName: 'TRAN THI B' });
      const stats = await adminStats(url);
      assert.deepEqual(stats.body.config.warnings, []);
      assert.equal(stats.body.config.sepay, true);
      assert.doesNotMatch(srv.out + srv.err, /CẢNH BÁO|LỖI/);
    });
  });

  test('.env.example copied without any edit starts too and says what is left to fill in', async () => {
    await withServer(EXAMPLE, async (url, srv) => {
      assert.equal((await fetch(`${url}/api/me`)).status, 200);
      const config = await pageConfig(url);
      assert.deepEqual(config.providers, []);
      assert.equal(config.bank, null);
      assert.equal(config.siteUrl, '');
      assert.match(srv.err, /CẢNH BÁO: SITE_URL còn là địa chỉ mẫu \(pdf\.example\.com\)/);
      assert.match(srv.err, /CẢNH BÁO: CONTACT_EMAIL còn là địa chỉ mẫu/);
      assert.match(srv.out, /trang quản trị đang tắt \(đặt ADMIN_TOKEN/);
      assert.doesNotMatch(srv.err, /LỖI/);
    });
  });

  test('an .env made from the earlier template (sample bank account) starts with bank transfers off', async () => {
    // The lines the template had before: following the guide to the letter
    // left them in place, and the production server refused to start.
    const old = editEnv(EXAMPLE, [...MINIMAL, ['BANK_CODE', 'MB'], ['BANK_ACCOUNT', '0123456789'], ['BANK_ACCOUNT_NAME', 'NGUYEN VAN A']]);
    await withServer(old, async (url, srv) => {
      assert.match(srv.err, /CẢNH BÁO: BANK_ACCOUNT còn là số tài khoản mẫu \(0123456789\): thanh toán chuyển khoản đang TẮT\. Điền BANK_CODE, BANK_ACCOUNT, BANK_ACCOUNT_NAME/);
      const html = await (await fetch(`${url}/`)).text();
      assert.equal(html.includes('0123456789'), false, 'no page shows the sample account');
      assert.deepEqual((await pageConfig(url)).providers, []);
      // No transfer order can be made, so nobody is shown the sample account.
      const order = await fetch(`${url}/api/orders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ packId: 'p20', provider: 'bank' }) });
      assert.equal(order.status, 400);
      assert.equal((await order.json()).error, 'provider_unavailable');
      // The admin page shows the same reminder.
      const stats = await adminStats(url);
      assert.equal(stats.body.config.warnings.length, 1);
      assert.match(stats.body.config.warnings[0], /^BANK_ACCOUNT còn là số tài khoản mẫu/);
    });
  });

  test('an env file copied from .env.example does not undo what the Docker image sets', () => {
    // `docker run --env-file .env` overrides the ENV lines of the image:
    // DATA_DIR=data would move the database off the /data volume.
    const image = Object.fromEntries([...DOCKERFILE.matchAll(/^\s*(?:ENV\s+)?([A-Z_]+)=(\S+?)\s*\\?$/gm)].map((m) => [m[1], m[2]]));
    assert.equal(image.DATA_DIR, '/data');
    assert.equal(image.NODE_ENV, 'production');
    const example = Object.fromEntries(EXAMPLE.split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    for (const [key, value] of Object.entries(image)) {
      if (key in example) assert.equal(example[key], value, `${key} of .env.example differs from the image`);
    }
    // Docker passes values as they are written: no quotes, no trailing comments.
    for (const [key, value] of Object.entries(example)) assert.doesNotMatch(value, /^["']|\s#/, key);
  });
});

describe('start-up problems are explained to the person running the site', () => {
  // Resolves when the server has stopped; a server that keeps running where
  // it should refuse is stopped after a moment (its exit code is then null).
  const stopped = async (srv) => {
    const timer = setTimeout(() => srv.child.kill('SIGKILL'), 8000);
    const { code } = await srv.exited;
    clearTimeout(timer);
    return code;
  };
  const failing = async (envText, env = {}) => {
    const srv = startServer(appDir(envText), env);
    return { code: await stopped(srv), out: srv.out, err: srv.err };
  };

  test('a setting the server cannot use: exit code 78, the variable and the file to fix', async () => {
    for (const [edit, re] of [
      [['ADSENSE_CLIENT', 'pub-1234567890123456'], /^ {2}ADSENSE_CLIENT phải có dạng ca-pub-1234567890123456 \(đang là "pub-1234567890123456"\)$/m],
      [['ADMIN_TOKEN', 'short'], /^ {2}ADMIN_TOKEN phải dài ít nhất 12 ký tự \(đang có 5\)/m],
      [['TRUST_PROXY', 'caddy'], /^ {2}TRUST_PROXY phải là 0, số reverse proxy/m],
      [['BANK_CODE', 'MBBANKK'], /^ {2}BANK_CODE "MBBANKK" không có trong danh sách ngân hàng/m],
    ]) {
      const r = await failing(editEnv(editEnv(EXAMPLE, MINIMAL), [edit]));
      assert.equal(r.code, 78, `${edit[0]}: ${r.err}`);
      assert.match(r.err, /^LỖI: máy chủ không khởi động được\.$/m);
      assert.match(r.err, re);
      assert.match(r.err, /^ {2}Sửa trong tệp \S+\.env rồi khởi động lại máy chủ\.$/m);
      // Short lines without a stack trace: `systemctl status` shows them whole.
      assert.doesNotMatch(r.err, /\n\s+at |node:internal/);
      assert.equal(r.err.trim().split('\n').length, 3);
      assert.equal(r.out, '');
    }
  });

  test('test payments in production: refused with what to remove', async () => {
    const r = await failing(`${editEnv(EXAMPLE, MINIMAL)}\nPAYMENTS_TEST_MODE=1\n`);
    assert.equal(r.code, 78);
    assert.match(r.err, /PAYMENTS_TEST_MODE đang bật.*Xóa dòng PAYMENTS_TEST_MODE trong \.env/);
  });

  test('no build yet: says to build, and may be retried', async () => {
    const dir = appDir(editEnv(EXAMPLE, MINIMAL));
    fs.rmSync(path.join(dir, 'dist'), { recursive: true });
    const srv = startServer(dir);
    assert.equal(await stopped(srv), 1);
    assert.match(srv.err, /LỖI: máy chủ không khởi động được\.\n {2}Chưa có bản build trong .*dist\.\n {2}Chạy "npm ci" rồi "npm run build"/);
  });

  test('the port is taken: says so instead of a stack trace', async () => {
    const blocker = net.createServer();
    await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
    try {
      const r = await failing(editEnv(EXAMPLE, MINIMAL), { PORT: String(blocker.address().port) });
      assert.equal(r.code, 1);
      assert.match(r.err, new RegExp(`LỖI: máy chủ không khởi động được\\.\\n {2}Cổng 127\\.0\\.0\\.1:${blocker.address().port} đang có chương trình khác dùng`));
      assert.doesNotMatch(r.err, /\n\s+at |node:internal/);
    } finally {
      await new Promise((r) => blocker.close(r));
    }
  });

  test('a database the service user cannot write (restored by root): refuses to start and gives the command', async () => {
    const dir = appDir(editEnv(EXAMPLE, MINIMAL));
    // The first run creates data/pdfedit.sqlite.
    const first = startServer(dir);
    const url = await first.url();
    assert.equal((await fetch(`${url}/healthz`)).status, 200);
    await first.stop();
    const file = path.join(dir, 'data', 'pdfedit.sqlite');
    assert.ok(fs.existsSync(file));
    // Readable but not writable for the service user, like a file copied in
    // by root. The directory stays writable: SQLite then opens the file
    // read-only, pages load and only the first charge would fail.
    fs.chmodSync(file, 0o444);
    const second = startServer(dir);
    assert.equal(await stopped(second), 1, second.out + second.err);
    assert.match(second.err, /LỖI: máy chủ không khởi động được\.\n {2}Không mở được cơ sở dữ liệu \S+pdfedit\.sqlite: .*readonly/);
    assert.match(second.err, /cần quyền ghi vào thư mục \S+data \(DATA_DIR\)/);
    assert.match(second.err, /chown -R \S+ \S+data$/m);
    assert.doesNotMatch(second.err, /\n\s+at |node:internal/);
    // Fixed as the message says, for the whole directory (SQLite gave the
    // -wal and -shm files it made meanwhile the permissions of the database
    // file): the next start works (systemd retries by itself).
    for (const name of fs.readdirSync(path.dirname(file))) fs.chmodSync(path.join(path.dirname(file), name), 0o644);
    const third = startServer(dir);
    assert.equal((await fetch(`${await third.url()}/healthz`)).status, 200);
    await third.stop();
  });
});
