'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------------------------------------------------------------------------
// Load .env (zero external dependencies)
// ---------------------------------------------------------------------------
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MPESA_ENV = (process.env.MPESA_ENV || 'sandbox').toLowerCase() === 'production'
  ? 'production'
  : 'sandbox';
const DARAJA_BASE_URL = MPESA_ENV === 'production'
  ? 'https://api.safaricom.co.ke'
  : 'https://sandbox.safaricom.co.ke';

const MPESA_CONSUMER_KEY = (process.env.MPESA_CONSUMER_KEY || '').trim();
const MPESA_CONSUMER_SECRET = (process.env.MPESA_CONSUMER_SECRET || '').trim();
const MPESA_SHORTCODE = (process.env.MPESA_SHORTCODE || '174379').trim();
const MPESA_PASSKEY = (process.env.MPESA_PASSKEY || '').trim();
const MPESA_CALLBACK_URL = (process.env.MPESA_CALLBACK_URL || '').trim();
const MPESA_TRANSACTION_TYPE = (process.env.MPESA_TRANSACTION_TYPE || 'CustomerPayBillOnline').trim();
const MPESA_ACCOUNT_PREFIX = (process.env.MPESA_ACCOUNT_PREFIX || 'CEDARMOND').trim();

const hasLiveCredentials = Boolean(
  MPESA_CONSUMER_KEY &&
  MPESA_CONSUMER_SECRET &&
  MPESA_SHORTCODE &&
  MPESA_PASSKEY &&
  /^https:\/\//i.test(MPESA_CALLBACK_URL) &&
  !MPESA_CALLBACK_URL.includes('your-public-domain.example')
);

const EXPLICIT_MOCK = String(process.env.MPESA_MOCK_MODE || '').toLowerCase() === 'true';
const IS_DEMO_MODE = EXPLICIT_MOCK || !hasLiveCredentials;

// Server-side authoritative plan catalog (never trust client-submitted prices)
const PLANS = [
  {
    id: 'basic',
    name: 'Cedarmond Basic',
    price: 499,
    period: 'month',
    badge: '',
    description: 'Essential entertainment for solo viewers.',
    features: ['Full HD 1080p streaming', '1 screen at a time', 'Live local TV & movies'],
  },
  {
    id: 'family',
    name: 'Cedarmond Family',
    price: 999,
    period: 'month',
    badge: 'Most Popular',
    description: 'Sports, kids, and cinema for the whole home.',
    features: ['4K Ultra HD where available', '3 simultaneous screens', 'Live sports, kids & catch-up TV'],
  },
  {
    id: 'vip',
    name: 'Cedarmond VIP Annual',
    price: 9990,
    period: 'year',
    badge: 'Save 17%',
    description: 'Best value with 12 months of uninterrupted access.',
    features: ['4K Ultra HD + Dolby Audio', '4 simultaneous screens', 'All channels + offline downloads'],
  },
];

const PLANS_BY_ID = new Map(PLANS.map((plan) => [plan.id, plan]));

// In-memory transaction store (swap for Redis/Postgres in production)
const transactions = new Map();
let cachedToken = { token: null, expiresAt: 0 };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function getNairobiTimestamp() {
  // Daraja expects YYYYMMDDHHmmss in EAT (UTC+3)
  const now = new Date();
  const eatMs = now.getTime() + 3 * 60 * 60 * 1000;
  const eat = new Date(eatMs);
  const pad = (n) => String(n).padStart(2, '0');
  return (
    eat.getUTCFullYear() +
    pad(eat.getUTCMonth() + 1) +
    pad(eat.getUTCDate()) +
    pad(eat.getUTCHours()) +
    pad(eat.getUTCMinutes()) +
    pad(eat.getUTCSeconds())
  );
}

function buildDarajaPassword(timestamp) {
  return Buffer.from(`${MPESA_SHORTCODE}${MPESA_PASSKEY}${timestamp}`).toString('base64');
}

function normalizeKenyanPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  let normalized = '';
  if (/^0(7|1)\d{8}$/.test(digits)) {
    normalized = `254${digits.slice(1)}`;
  } else if (/^254(7|1)\d{8}$/.test(digits)) {
    normalized = digits;
  } else if (/^(7|1)\d{8}$/.test(digits)) {
    normalized = `254${digits}`;
  } else {
    return null;
  }
  return /^254(7|1)\d{8}$/.test(normalized) ? normalized : null;
}

function sanitizeAccountRef(raw) {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  if (cleaned) return cleaned;
  return MPESA_ACCOUNT_PREFIX.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'CEDARMOND';
}

function generateMockReceipt() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SC';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function httpsJsonRequest(urlString, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const payload = body === null ? null : JSON.stringify(body);
    const reqHeaders = { ...headers };
    if (payload !== null) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = https.request(
      {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method,
        headers: reqHeaders,
        timeout: 20000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed = null;
          try {
            parsed = text ? JSON.parse(text) : {};
          } catch {
            parsed = { raw: text };
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const message =
              (parsed && (parsed.errorMessage || parsed.error_description || parsed.ResponseDescription)) ||
              `Daraja API returned HTTP ${res.statusCode}`;
            const err = new Error(message);
            err.statusCode = res.statusCode;
            err.details = parsed;
            reject(err);
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Daraja API request timed out'));
    });
    req.on('error', reject);

    if (payload !== null) req.write(payload);
    req.end();
  });
}

// ---------------------------------------------------------------------------
// Daraja API Operations
// ---------------------------------------------------------------------------
async function getDarajaAccessToken() {
  const now = Date.now();
  if (cachedToken.token && cachedToken.expiresAt > now) {
    return cachedToken.token;
  }

  const basicAuth = Buffer.from(`${MPESA_CONSUMER_KEY}:${MPESA_CONSUMER_SECRET}`).toString('base64');
  const data = await httpsJsonRequest(
    `${DARAJA_BASE_URL}/oauth/v1/generate?grant_type=client_credentials`,
    {
      method: 'GET',
      headers: { Authorization: `Basic ${basicAuth}` },
    }
  );

  if (!data.access_token) {
    throw new Error('Failed to obtain M-Pesa OAuth access token');
  }

  const expiresInSec = Math.max(60, Number(data.expires_in) || 3599);
  cachedToken = {
    token: data.access_token,
    expiresAt: now + (expiresInSec - 60) * 1000,
  };
  return cachedToken.token;
}

async function initiateStkPush({ phone, amount, accountRef, description }) {
  const token = await getDarajaAccessToken();
  const timestamp = getNairobiTimestamp();
  const password = buildDarajaPassword(timestamp);

  const payload = {
    BusinessShortCode: MPESA_SHORTCODE,
    Password: password,
    Timestamp: timestamp,
    TransactionType: MPESA_TRANSACTION_TYPE,
    Amount: Math.round(amount),
    PartyA: phone,
    PartyB: MPESA_SHORTCODE,
    PhoneNumber: phone,
    CallBackURL: MPESA_CALLBACK_URL,
    AccountReference: accountRef,
    TransactionDesc: description.slice(0, 13),
  };

  return httpsJsonRequest(`${DARAJA_BASE_URL}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: payload,
  });
}

async function queryStkPushStatus(checkoutRequestId) {
  const token = await getDarajaAccessToken();
  const timestamp = getNairobiTimestamp();
  const password = buildDarajaPassword(timestamp);

  return httpsJsonRequest(`${DARAJA_BASE_URL}/mpesa/stkpushquery/v1/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: {
      BusinessShortCode: MPESA_SHORTCODE,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    },
  });
}

function applyCallbackResult(tx, { resultCode, resultDesc, receiptNumber, amountPaid, transactionDate }) {
  const code = Number(resultCode);
  tx.resultCode = code;
  tx.resultDesc = resultDesc || (code === 0 ? 'Payment successful' : 'Payment failed');
  tx.updatedAt = Date.now();

  if (code === 0) {
    if (amountPaid !== undefined && amountPaid !== null && Number(amountPaid) !== tx.amount) {
      tx.status = 'failed';
      tx.resultDesc = `Amount mismatch: expected KES ${tx.amount}, received KES ${amountPaid}`;
      return;
    }
    tx.status = 'paid';
    tx.receiptNumber = receiptNumber || tx.receiptNumber || null;
    tx.transactionDate = transactionDate || getNairobiTimestamp();
  } else if (code === 1032) {
    tx.status = 'cancelled';
  } else {
    tx.status = 'failed';
  }
}

// ---------------------------------------------------------------------------
// Static File Server
// ---------------------------------------------------------------------------
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function serveStaticFile(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

// ---------------------------------------------------------------------------
// HTTP Request Router
// ---------------------------------------------------------------------------
function toPublicTransaction(tx) {
  return {
    checkoutRequestId: tx.checkoutRequestId,
    merchantRequestId: tx.merchantRequestId,
    status: tx.status,
    mode: tx.mode,
    planId: tx.planId,
    planName: tx.planName,
    period: tx.period,
    amount: tx.amount,
    phone: tx.phone,
    accountRef: tx.accountRef,
    customerMessage: tx.customerMessage,
    resultCode: tx.resultCode,
    resultDesc: tx.resultDesc,
    receiptNumber: tx.receiptNumber,
    transactionDate: tx.transactionDate,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt,
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    // Health check
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, mode: IS_DEMO_MODE ? 'demo' : 'live', env: MPESA_ENV });
    }

    // Public configuration & plans
    if (req.method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, {
        brand: 'Cedarmond TV',
        mode: IS_DEMO_MODE ? 'demo' : 'live',
        env: MPESA_ENV,
        shortcode: MPESA_SHORTCODE,
        transactionType: MPESA_TRANSACTION_TYPE,
        plans: PLANS,
      });
    }

    // Initiate M-Pesa STK Push
    if (req.method === 'POST' && pathname === '/api/mpesa/stkpush') {
      const body = await readJsonBody(req);
      const plan = PLANS_BY_ID.get(String(body.planId || '').trim());
      if (!plan) {
        return sendJson(res, 400, { error: 'Please select a valid Cedarmond TV plan.' });
      }

      const phone = normalizeKenyanPhone(body.phone);
      if (!phone) {
        return sendJson(res, 400, {
          error: 'Enter a valid Kenyan M-Pesa number (e.g. 0712 345 678 or 254712345678).',
        });
      }

      const accountRef = sanitizeAccountRef(body.accountRef);
      const now = Date.now();

      if (IS_DEMO_MODE) {
        const checkoutRequestId = `ws_CO_DEMO_${crypto.randomBytes(6).toString('hex')}`;
        const merchantRequestId = `DEMO-${crypto.randomBytes(4).toString('hex')}`;
        const tx = {
          checkoutRequestId,
          merchantRequestId,
          status: 'pending',
          mode: 'demo',
          planId: plan.id,
          planName: plan.name,
          period: plan.period,
          amount: plan.price,
          phone,
          accountRef,
          customerMessage: 'Demo STK Push sent. Check your phone (auto-confirms in ~4 seconds).',
          resultCode: null,
          resultDesc: null,
          receiptNumber: null,
          transactionDate: null,
          createdAt: now,
          updatedAt: now,
          lastQueryAt: now,
        };
        transactions.set(checkoutRequestId, tx);

        // Simulate user entering PIN (numbers ending in 0000 simulate cancel)
        setTimeout(() => {
          const current = transactions.get(checkoutRequestId);
          if (!current || current.status !== 'pending') return;
          if (phone.endsWith('0000')) {
            applyCallbackResult(current, {
              resultCode: 1032,
              resultDesc: 'Request cancelled by user (demo simulation).',
            });
          } else {
            applyCallbackResult(current, {
              resultCode: 0,
              resultDesc: 'The service request is processed successfully (demo).',
              receiptNumber: generateMockReceipt(),
              amountPaid: plan.price,
              transactionDate: getNairobiTimestamp(),
            });
          }
        }, 4000);

        return sendJson(res, 200, toPublicTransaction(tx));
      }

      // Live Daraja STK Push
      const darajaRes = await initiateStkPush({
        phone,
        amount: plan.price,
        accountRef,
        description: 'CedarmondTV',
      });

      if (String(darajaRes.ResponseCode) !== '0' || !darajaRes.CheckoutRequestID) {
        return sendJson(res, 502, {
          error: darajaRes.ResponseDescription || 'Safaricom rejected the STK Push request.',
        });
      }

      const tx = {
        checkoutRequestId: darajaRes.CheckoutRequestID,
        merchantRequestId: darajaRes.MerchantRequestID || null,
        status: 'pending',
        mode: 'live',
        planId: plan.id,
        planName: plan.name,
        period: plan.period,
        amount: plan.price,
        phone,
        accountRef,
        customerMessage: darajaRes.CustomerMessage || 'Enter your M-Pesa PIN on your phone to complete payment.',
        resultCode: null,
        resultDesc: null,
        receiptNumber: null,
        transactionDate: null,
        createdAt: now,
        updatedAt: now,
        lastQueryAt: now,
      };
      transactions.set(tx.checkoutRequestId, tx);

      return sendJson(res, 200, toPublicTransaction(tx));
    }

    // Check transaction status (polling endpoint)
    if (req.method === 'GET' && pathname.startsWith('/api/mpesa/status/')) {
      const checkoutRequestId = decodeURIComponent(pathname.slice('/api/mpesa/status/'.length));
      const tx = transactions.get(checkoutRequestId);
      if (!tx) {
        return sendJson(res, 404, { error: 'Transaction not found.' });
      }

      // Live fallback: query Daraja STK Query API if callback hasn't arrived yet
      if (tx.mode === 'live' && tx.status === 'pending' && Date.now() - tx.lastQueryAt > 6000) {
        tx.lastQueryAt = Date.now();
        try {
          const queryRes = await queryStkPushStatus(checkoutRequestId);
          if (queryRes.ResultCode !== undefined && queryRes.ResultCode !== null) {
            applyCallbackResult(tx, {
              resultCode: queryRes.ResultCode,
              resultDesc: queryRes.ResultDesc,
            });
          }
        } catch (err) {
          // Ignore transient "still processing" query errors while waiting for callback
          console.warn('[STK Query]', err.message);
        }
      }

      return sendJson(res, 200, toPublicTransaction(tx));
    }

    // Safaricom Daraja STK callback endpoint
    if (req.method === 'POST' && pathname === '/api/mpesa/callback') {
      const body = await readJsonBody(req);
      const callback = body && body.Body && body.Body.stkCallback;
      if (callback && callback.CheckoutRequestID) {
        const tx = transactions.get(callback.CheckoutRequestID);
        if (tx) {
          const items = (callback.CallbackMetadata && callback.CallbackMetadata.Item) || [];
          const findMeta = (name) => {
            const found = items.find((item) => item && item.Name === name);
            return found ? found.Value : undefined;
          };
          applyCallbackResult(tx, {
            resultCode: callback.ResultCode,
            resultDesc: callback.ResultDesc,
            receiptNumber: findMeta('MpesaReceiptNumber'),
            amountPaid: findMeta('Amount'),
            transactionDate: findMeta('TransactionDate') ? String(findMeta('TransactionDate')) : null,
          });
        } else {
          console.log('[Callback] Unmatched CheckoutRequestID:', callback.CheckoutRequestID);
        }
      }
      // Daraja expects ResultCode 0 to acknowledge receipt
      return sendJson(res, 200, { ResultCode: 0, ResultDesc: 'Accepted' });
    }

    // Static assets
    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStaticFile(pathname, res);
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('[Server Error]', err);
    sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, HOST, () => {
  const modeLabel = IS_DEMO_MODE
    ? 'DEMO MODE (no live Daraja credentials configured)'
    : `LIVE (${MPESA_ENV.toUpperCase()} -> ${DARAJA_BASE_URL})`;
  console.log(`Cedarmond TV Payment Server listening on http://${HOST}:${PORT}`);
  console.log(`M-Pesa Mode: ${modeLabel}`);
});
