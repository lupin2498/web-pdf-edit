// Runtime configuration, read from environment variables (see .env.example).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANKS, findBank } from './payments/banks.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_PACKS = [
  { id: 'p20', pages: 20, vnd: 10000, usd: 1.49 },
  { id: 'p100', pages: 100, vnd: 39000, usd: 3.99, popular: true },
  { id: 'p500', pages: 500, vnd: 149000, usd: 11.99 },
];

export const AD_PLACEMENTS = ['landing_top', 'landing_mid', 'landing_bottom', 'app_home', 'app_side'];

// Sample values shown in .env.example. They are never used as they are:
// buyers would transfer money to the sample account, or PayPal would send
// them back to example.com. The server starts without them and says so.
const EXAMPLE_BANK_ACCOUNT = '0123456789';
const EXAMPLE_BANK_ACCOUNT_NAME = 'NGUYEN VAN A';
const exampleHost = (u) => /(^|\.)example\.(com|org|net)$/i.test(new URL(u).hostname);

/**
 * A setting the server cannot work with. The messages are written for the
 * person who runs the site (in Vietnamese, like README and .env.example):
 * the variable first, then what to put there.
 */
export class ConfigError extends Error {}

function bool(v, def = false) {
  if (v === undefined || v === null || v === '') return def;
  return /^(1|true|yes|on)$/i.test(String(v).trim());
}

function int(v, def, min = -Infinity, max = Infinity) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

// TRUST_PROXY: 0/false = no proxy, true/1..9 = that many reverse proxies in
// front of the server, "cloudflare" = trust the CF-Connecting-IP header.
function parseTrustProxy(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s || /^(0|false|no|off)$/.test(s)) return 0;
  if (s === 'cloudflare') return 'cloudflare';
  if (/^(true|yes|on)$/.test(s)) return 1;
  if (/^[1-9]$/.test(s)) return Number(s);
  throw new ConfigError(`TRUST_PROXY phải là 0, số reverse proxy đứng trước máy chủ (1-9) hoặc "cloudflare" (đang là "${String(v).trim()}")`);
}

function parseSiteUrl(v) {
  let s = String(v || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  let url;
  try {
    url = new URL(s);
  } catch {
    throw new ConfigError(`SITE_URL không phải địa chỉ hợp lệ: "${v}". Ví dụ đúng: https://tenmien.com`);
  }
  // The site is served from the root of its domain.
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new ConfigError(`SITE_URL chỉ gồm giao thức và tên miền, ví dụ https://tenmien.com (đang là "${v}")`);
  return url.origin;
}

function parsePacks(raw) {
  if (!raw) return DEFAULT_PACKS;
  let list;
  try {
    list = JSON.parse(raw);
  } catch (e) {
    throw new ConfigError(`PACKS không phải JSON hợp lệ (${e.message}). Xem mẫu trong .env.example`);
  }
  if (!Array.isArray(list) || !list.length) throw new ConfigError('PACKS phải là một mảng JSON có ít nhất một gói. Xem mẫu trong .env.example');
  const seen = new Set();
  return list.map((p, i) => {
    if (!p || typeof p !== 'object') throw new ConfigError(`PACKS, gói thứ ${i + 1}: phải có dạng {"id":"p20","pages":20,"vnd":10000,"usd":1.49}`);
    const id = String(p.id || `p${p.pages}`);
    const pages = int(p.pages, 0);
    const vnd = int(p.vnd, 0);
    const usd = Number(p.usd) || 0;
    if (!/^[a-z0-9_-]{1,24}$/i.test(id) || seen.has(id)) throw new ConfigError(`PACKS, gói thứ ${i + 1}: "id" không hợp lệ hoặc bị trùng (chỉ gồm chữ, số, "-" và "_", tối đa 24 ký tự)`);
    if (pages <= 0) throw new ConfigError(`PACKS, gói thứ ${i + 1}: "pages" phải là số nguyên dương`);
    if (vnd <= 0 && usd <= 0) throw new ConfigError(`PACKS, gói thứ ${i + 1}: cần có giá ("vnd" và/hoặc "usd")`);
    seen.add(id);
    return { id, pages, vnd, usd: Math.round(usd * 100) / 100, popular: !!p.popular };
  });
}

/**
 * Builds the configuration object. `env` defaults to process.env; tests pass
 * their own values.
 */
export function loadConfig(env = process.env) {
  // ":memory:" keeps everything in RAM (used by tests).
  const dataDir = env.DATA_DIR === ':memory:' ? ':memory:' : path.resolve(ROOT, env.DATA_DIR || 'data');
  const production = String(env.NODE_ENV || '').trim() === 'production';
  // What the operator should know: printed at start-up and shown in /admin.
  const warnings = [];
  let siteUrl = parseSiteUrl(env.SITE_URL);
  if (siteUrl && exampleHost(siteUrl)) {
    warnings.push(`SITE_URL còn là địa chỉ mẫu (${new URL(siteUrl).hostname}) nên bị bỏ qua. Đặt SITE_URL=https://<tên miền của bạn> trong .env rồi khởi động lại máy chủ.`);
    siteUrl = '';
  } else if (!siteUrl && production) {
    // Without it the pages only have relative addresses (canonical, sharing
    // previews), and behind a proxy that does not pass the Host header PayPal
    // sends buyers back to the proxy's internal address.
    warnings.push('Chưa đặt SITE_URL: liên kết chuẩn, sitemap và ảnh xem trước khi chia sẻ chỉ có địa chỉ tương đối, PayPal đưa người mua về địa chỉ mà yêu cầu đi tới. Đặt SITE_URL=https://<tên miền của bạn> trong .env.');
  }

  const freePages = int(env.FREE_PAGES, 5, 0, 100000);
  const packs = parsePacks(env.PACKS);

  // ---- bank transfer (VietQR, confirmed by a SePay webhook or by the admin)
  const bankInput = String(env.BANK_BIN || env.BANK_CODE || '').trim();
  const bank = bankInput ? findBank(bankInput) : null;
  if (bankInput && !bank) throw new ConfigError(`BANK_CODE "${bankInput}" không có trong danh sách ngân hàng. Dùng mã BIN 6 số (BANK_BIN) hoặc một trong các mã: ${BANKS.map((b) => b.code).join(', ')}`);
  const bankAccount = String(env.BANK_ACCOUNT || '').replace(/\s+/g, '');
  // NAPAS (VietQR) account numbers have at most 19 characters.
  if (bankAccount && !/^[A-Za-z0-9]{4,19}$/.test(bankAccount)) throw new ConfigError('BANK_ACCOUNT phải là số tài khoản gồm 4-19 chữ số hoặc chữ cái (không có dấu chấm hay gạch nối)');
  let orderPrefix = String(env.ORDER_PREFIX || 'PE').toUpperCase().replace(/[^A-Z]/g, '');
  if (orderPrefix.length < 2 || orderPrefix.length > 6) orderPrefix = 'PE';
  let bankEnabled = !!(bank && bankAccount);
  // The sample account is never a payment method: no buyer may be shown it.
  const sampleAccount = bankAccount === EXAMPLE_BANK_ACCOUNT;
  if (sampleAccount) {
    bankEnabled = false;
    warnings.push(`BANK_ACCOUNT còn là số tài khoản mẫu (${EXAMPLE_BANK_ACCOUNT}): thanh toán chuyển khoản đang TẮT. Điền BANK_CODE, BANK_ACCOUNT, BANK_ACCOUNT_NAME của bạn trong .env rồi khởi động lại máy chủ.`);
  } else if (bankAccount && !bank) {
    warnings.push('Đã có BANK_ACCOUNT nhưng chưa có BANK_CODE (mã ngân hàng, ví dụ MB, VCB) hoặc BANK_BIN: thanh toán chuyển khoản đang TẮT. Điền nốt trong .env rồi khởi động lại máy chủ.');
  } else if (bank && !bankAccount) {
    warnings.push('Đã có BANK_CODE nhưng chưa có BANK_ACCOUNT (số tài khoản nhận tiền): thanh toán chuyển khoản đang TẮT. Điền nốt trong .env rồi khởi động lại máy chủ.');
  }

  // ---- PayPal
  const paypalEnv = /^(sandbox|test)$/i.test(env.PAYPAL_ENV || '') ? 'sandbox' : 'live';
  const paypalEnabled = !!(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET);
  // Whoever guesses the key can report transfers that never happened.
  const sepayKey = String(env.SEPAY_API_KEY || '').trim();
  if (sepayKey && sepayKey.length < 16) warnings.push(`SEPAY_API_KEY chỉ có ${sepayKey.length} ký tự nên dễ bị dò ra (ai biết khóa này đều báo được "đã nhận tiền"). Đặt một chuỗi ngẫu nhiên từ 16 ký tự, ví dụ tạo bằng "openssl rand -hex 24", ở cả SePay và .env.`);
  if (!paypalEnabled && (env.PAYPAL_CLIENT_ID || env.PAYPAL_CLIENT_SECRET)) warnings.push('PayPal cần cả PAYPAL_CLIENT_ID và PAYPAL_CLIENT_SECRET: mới có một trong hai nên PayPal đang TẮT.');

  // ---- ads
  const adsenseClient = String(env.ADSENSE_CLIENT || '').trim();
  if (adsenseClient && !/^ca-pub-\d{10,20}$/.test(adsenseClient)) throw new ConfigError(`ADSENSE_CLIENT phải có dạng ca-pub-1234567890123456 (đang là "${adsenseClient}")`);
  const slots = {};
  const customSlots = {};
  for (const p of AD_PLACEMENTS) {
    const id = String(env[`ADSENSE_SLOT_${p.toUpperCase()}`] || '').trim();
    if (id) {
      if (!/^\d{6,20}$/.test(id)) throw new ConfigError(`ADSENSE_SLOT_${p.toUpperCase()} phải là mã số của đơn vị quảng cáo (chỉ gồm chữ số, đang là "${id}")`);
      slots[p] = id;
    }
    const html = String(env[`ADS_HTML_${p.toUpperCase()}`] || '').trim();
    if (html) customSlots[p] = html;
  }

  const config = {
    port: int(env.PORT, 3000, 0, 65535),
    host: env.HOST || '0.0.0.0',
    siteUrl,
    siteName: String(env.SITE_NAME || 'PDF Edit').trim() || 'PDF Edit',
    contactEmail: String(env.CONTACT_EMAIL || '').trim(),
    dataDir,
    distDir: path.resolve(ROOT, env.DIST_DIR || 'dist'),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    sessionSecret: String(env.SESSION_SECRET || ''),
    adminToken: String(env.ADMIN_TOKEN || ''),
    free: {
      pages: freePages,
      // 0 = the free pages never come back; N = they are restored every N days.
      resetDays: int(env.FREE_RESET_DAYS, 0, 0, 3650),
      // Cap on free pages handed out to one IP address per day (all accounts).
      // Generous by default: mobile networks put many people behind one
      // address, and a newcomer must still see their free pages.
      ipDailyPages: int(env.FREE_IP_DAILY_PAGES, freePages * 20, 0, 1000000),
    },
    packs,
    orderTtlMinutes: int(env.ORDER_TTL_MINUTES, 60, 5, 7 * 24 * 60),
    payments: {
      bank: {
        enabled: bankEnabled,
        bin: bank ? bank.bin : '',
        bankCode: bank ? bank.code : '',
        bankName: bank ? bank.name : '',
        account: sampleAccount ? '' : bankAccount,
        accountName: String(env.BANK_ACCOUNT_NAME || '').trim().toUpperCase(),
        orderPrefix,
        sepayApiKey: String(env.SEPAY_API_KEY || '').trim(),
        sepayWebhookSecret: String(env.SEPAY_WEBHOOK_SECRET || '').trim(),
      },
      paypal: {
        enabled: paypalEnabled,
        clientId: String(env.PAYPAL_CLIENT_ID || '').trim(),
        secret: String(env.PAYPAL_CLIENT_SECRET || '').trim(),
        env: paypalEnv,
        apiBase: String(env.PAYPAL_API_BASE || (paypalEnv === 'sandbox' ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com')).replace(/\/+$/, ''),
      },
      // Lets anyone complete an order without paying. For tests and demos only.
      test: { enabled: bool(env.PAYMENTS_TEST_MODE, false) },
    },
    ads: {
      adsenseClient,
      slots,
      customHead: String(env.ADS_CUSTOM_HEAD || '').trim(),
      customSlots,
      house: bool(env.ADS_HOUSE, true),
      hideForPaid: bool(env.ADS_HIDE_FOR_PAID, true),
      adsTxt: String(env.ADS_TXT || '').trim(),
    },
    analytics: { gaId: /^G-[A-Z0-9]{4,20}$/.test(String(env.GA_MEASUREMENT_ID || '').trim()) ? String(env.GA_MEASUREMENT_ID).trim() : '' },
    // The editor keeps its own files in the browser (service worker) and
    // starts without a connection. 0 takes that out of every browser again.
    offlineApp: bool(env.OFFLINE_APP, true),
    logRequests: bool(env.LOG_REQUESTS, false),
  };

  // Test payments give pages away: a production server refuses to start
  // with them (NODE_ENV=production, as in the Docker image).
  if (config.payments.test.enabled && production) {
    throw new ConfigError('PAYMENTS_TEST_MODE đang bật: ai cũng hoàn tất được đơn mà không trả tiền, nên máy chủ không chạy với NODE_ENV=production. Xóa dòng PAYMENTS_TEST_MODE trong .env (hoặc đặt PAYMENTS_TEST_MODE=0).');
  }
  if (/@example\.(com|org|net)$/i.test(config.contactEmail)) warnings.push(`CONTACT_EMAIL còn là địa chỉ mẫu (${config.contactEmail}): người dùng thấy địa chỉ này ở chân trang và trong chính sách bảo mật. Đặt email hỗ trợ của bạn trong .env.`);
  if (bankEnabled && config.payments.bank.accountName === EXAMPLE_BANK_ACCOUNT_NAME) warnings.push(`BANK_ACCOUNT_NAME còn là tên mẫu (${EXAMPLE_BANK_ACCOUNT_NAME}): người mua thấy tên này khi chuyển khoản. Đặt tên chủ tài khoản của bạn (viết hoa, không dấu) trong .env.`);
  config.warnings = warnings;

  // Packs that can actually be bought with the enabled payment methods.
  config.providers = [];
  if (config.payments.bank.enabled && packs.some((p) => p.vnd > 0)) config.providers.push('bank');
  if (config.payments.paypal.enabled && packs.some((p) => p.usd > 0)) config.providers.push('paypal');
  if (config.payments.test.enabled) config.providers.push('test');
  return config;
}

/** Loads KEY=VALUE pairs from a .env file into process.env (existing values win). */
export function loadEnvFile(file = path.join(ROOT, '.env')) {
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    let value = m[2].trim();
    const quoted = /^(['"])([\s\S]*)\1$/.exec(value);
    if (quoted) value = quoted[1] === '"' ? quoted[2].replace(/\\n/g, '\n').replace(/\\"/g, '"') : quoted[2];
    else value = value.replace(/\s+#.*$/, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
  return true;
}

/** The part of the configuration that pages and the editor may see. */
export function publicConfig(config) {
  const bank = config.payments.bank;
  return {
    siteName: config.siteName,
    siteUrl: config.siteUrl,
    contactEmail: config.contactEmail,
    free: { pages: config.free.pages, resetDays: config.free.resetDays },
    packs: config.packs,
    providers: config.providers,
    bank: bank.enabled ? { bankName: bank.bankName, bankCode: bank.bankCode, account: bank.account, accountName: bank.accountName } : null,
    paypal: config.payments.paypal.enabled ? { env: config.payments.paypal.env } : null,
    testMode: config.payments.test.enabled,
    ads: {
      adsenseClient: config.ads.adsenseClient,
      slots: config.ads.slots,
      customSlots: config.ads.customSlots,
      house: config.ads.house,
      hideForPaid: config.ads.hideForPaid,
    },
    analytics: config.analytics,
    offlineApp: config.offlineApp,
  };
}
