'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Load local .env into process.env without logging or exposing secret values
function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined && val !== '') {
      process.env[key] = val;
    }
  }
}

const ROOT_DIR = path.resolve(__dirname, '..');
loadDotEnv(path.join(ROOT_DIR, '.env'));

const APP_NAME = 'Flux π';
const APP_SLUG = 'fluxpi';
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const APP_FILE = path.join(ROOT_DIR, 'index.html');
const DIST_APP_FILE = path.join(DIST_DIR, 'index.html');
const VALIDATION_FILE = path.join(ROOT_DIR, 'validation-key.txt');
const DEFAULT_LEDGER_FILE = path.join(ROOT_DIR, 'data', 'payments.json');
const UPSTREAM_TIMEOUT_MS = 10000;

// Authoritative server-owned U2A catalog (never trust client amounts)
const CATALOG = Object.freeze({
  revive_checkpoint: {
    productId: 'revive_checkpoint',
    title: 'Revive at Checkpoint (+15 Orbs)',
    description: 'Resume your hyperspace run from the last sector checkpoint with +15 EMP Energy Orbs.',
    amount: 0.1,
    memo: 'Flux π: Revive at Checkpoint (+15 Orbs)',
    grantType: 'revive_checkpoint',
    charges: 15,
    adRewardEligible: true
  },
  golden_pi_orb: {
    productId: 'golden_pi_orb',
    title: 'Golden Pi Orb Skin',
    description: 'Permanently unlocks the radiant Golden π EMP Energy Orb trail and shatter FX.',
    amount: 0.5,
    memo: 'Flux π: Golden Pi Orb Skin',
    grantType: 'golden_pi_orb',
    charges: 1,
    adRewardEligible: false
  }
});

// CSP required by Pi Sandbox & Pi Browser (never send X-Frame-Options)
const PI_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://sdk.minepi.com https://app-cdn.minepi.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://socialchain.app https://api.minepi.com https://sandbox.minepi.com https://app-cdn.minepi.com https://rpc.testnet.minepi.com https://*.supabase.co",
  "frame-src 'self' https://sandbox.minepi.com https://app-cdn.minepi.com",
  "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com"
].join('; ');

async function fetchWithTimeout(url, init = {}, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function readLedger(ledgerFile) {
  try {
    if (!fs.existsSync(ledgerFile)) return { payments: {}, ads: {} };
    const parsed = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    return {
      payments: (parsed && typeof parsed.payments === 'object' && parsed.payments) ? parsed.payments : {},
      ads: (parsed && typeof parsed.ads === 'object' && parsed.ads) ? parsed.ads : {}
    };
  } catch (_) {
    return { payments: {}, ads: {} };
  }
}

function writeLedger(ledgerFile, ledger) {
  const dir = path.dirname(ledgerFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpFile = `${ledgerFile}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(ledger, null, 2), 'utf8');
  fs.renameSync(tmpFile, ledgerFile);
}

function readJsonBody(req, maxBytes = 32768) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return Promise.resolve(req.body);
    }
    const str = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
    if (!str.trim()) return Promise.resolve({});
    try {
      return Promise.resolve(JSON.parse(str));
    } catch (_) {
      return Promise.reject(new Error('Invalid JSON payload'));
    }
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function extractBearerToken(req) {
  const auth = req.headers.authorization || '';
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function isValidPlatformId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(id);
}

function createAppHandler(options = {}) {
  const piApiBase = (options.piApiBase || 'https://api.minepi.com/v2').replace(/\/+$/, '');
  const ledgerFile = options.ledgerFile || DEFAULT_LEDGER_FILE;
  const catalog = options.catalog || CATALOG;
  const getApiKey = options.getApiKey || (() => (process.env.PI_NETWORK_API_KEY || '').trim());
  const getPaymentsEnabled = options.getPaymentsEnabled || (() => {
    const raw = (process.env.PI_PAYMENTS_ENABLED || 'false').trim().toLowerCase();
    return raw === 'true' || raw === '1' || raw === 'yes';
  });

  const locks = new Map();
  async function withLock(lockKey, fn) {
    const prev = locks.get(lockKey) || Promise.resolve();
    const next = prev.then(fn, fn);
    locks.set(lockKey, next.finally(() => {
      if (locks.get(lockKey) === next) locks.delete(lockKey);
    }));
    return next;
  }

  async function verifyAccessToken(accessToken) {
    if (!accessToken) return null;
    const resp = await fetchWithTimeout(`${piApiBase}/me`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!resp.ok) return null;
    const user = await resp.json();
    if (!user || typeof user.uid !== 'string') return null;
    return {
      uid: user.uid,
      username: user.username || null,
      scopes: (user.credentials && Array.isArray(user.credentials.scopes)) ? user.credentials.scopes : []
    };
  }

  async function fetchPlatformPayment(paymentId, apiKey) {
    const resp = await fetchWithTimeout(`${piApiBase}/payments/${encodeURIComponent(paymentId)}`, {
      method: 'GET',
      headers: { Authorization: `Key ${apiKey}` }
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      const err = new Error(`Failed to retrieve payment from Pi Platform (${resp.status})`);
      err.statusCode = resp.status === 404 ? 404 : 502;
      err.details = text.slice(0, 200);
      throw err;
    }
    return resp.json();
  }

  function validatePaymentAgainstCatalog(payment, expectedUserUid) {
    if (!payment || typeof payment !== 'object') {
      return { ok: false, status: 400, error: 'invalid_payment_payload', message: 'Invalid payment payload from platform.' };
    }
    if (payment.direction !== 'user_to_app') {
      return { ok: false, status: 400, error: 'invalid_direction', message: 'Only user_to_app payments are accepted.' };
    }
    if (payment.status && (payment.status.cancelled || payment.status.user_cancelled)) {
      return { ok: false, status: 409, error: 'payment_cancelled', message: 'Payment was cancelled.' };
    }
    if (expectedUserUid && payment.user_uid !== expectedUserUid) {
      return { ok: false, status: 403, error: 'user_mismatch', message: 'Authenticated user does not match payment owner.' };
    }
    const productId = payment.metadata && payment.metadata.productId;
    const product = productId && Object.prototype.hasOwnProperty.call(catalog, productId)
      ? catalog[productId]
      : null;
    if (!product) {
      return { ok: false, status: 400, error: 'unknown_product', message: 'Unrecognized product metadata on payment.' };
    }
    const paidAmount = Number(payment.amount);
    if (!Number.isFinite(paidAmount) || Math.abs(paidAmount - product.amount) > 1e-6) {
      return { ok: false, status: 400, error: 'amount_mismatch', message: 'Payment amount does not match server catalog price.' };
    }
    return { ok: true, product };
  }

  return async function handleAppRequest(req, res) {
    const urlPath = (req.url || '/').split('?')[0];

    if (typeof res.removeHeader === 'function') res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', PI_CSP);

    try {
      // 1. Domain ownership verification
      if (req.method === 'GET' && urlPath === '/validation-key.txt') {
        if (process.env.PI_VALIDATION_KEY && process.env.PI_VALIDATION_KEY.trim()) {
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(process.env.PI_VALIDATION_KEY.trim());
          return;
        }
        if (fs.existsSync(VALIDATION_FILE)) {
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(fs.readFileSync(VALIDATION_FILE, 'utf8').trim());
          return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('validation-key.txt not configured yet');
        return;
      }

      // 2. Product catalog & server payment readiness
      if (req.method === 'GET' && urlPath === '/api/catalog') {
        const paymentsEnabled = Boolean(getPaymentsEnabled());
        sendJson(res, 200, {
          ok: true,
          paymentsEnabled,
          paymentsConfigured: paymentsEnabled && Boolean(getApiKey()),
          items: Object.values(catalog)
        });
        return;
      }

      // 3. Server-side Pioneer token verification (/v2/me)
      if (req.method === 'POST' && urlPath === '/api/auth/verify') {
        const token = extractBearerToken(req);
        if (!token) {
          sendJson(res, 401, { ok: false, error: 'missing_token', message: 'Missing Bearer access token.' });
          return;
        }
        const user = await verifyAccessToken(token);
        if (!user) {
          sendJson(res, 401, { ok: false, error: 'invalid_token', message: 'Pi Platform rejected access token.' });
          return;
        }
        const paymentsEnabled = Boolean(getPaymentsEnabled());
        sendJson(res, 200, {
          ok: true,
          user,
          paymentsEnabled,
          paymentsConfigured: paymentsEnabled && Boolean(getApiKey())
        });
        return;
      }

      // 4. U2A Payment Approval (/v2/payments/:id/approve)
      if (req.method === 'POST' && urlPath === '/api/payments/approve') {
        if (!getPaymentsEnabled()) {
          sendJson(res, 503, {
            ok: false,
            error: 'payments_disabled',
            message: 'Pi payments are currently disabled in launch mode (set PI_PAYMENTS_ENABLED=true after linking App Wallet).'
          });
          return;
        }
        const apiKey = getApiKey();
        if (!apiKey) {
          sendJson(res, 503, {
            ok: false,
            error: 'server_api_key_missing',
            message: 'Server PI_NETWORK_API_KEY is not configured yet.'
          });
          return;
        }
        const token = extractBearerToken(req);
        const verifiedUser = await verifyAccessToken(token);
        if (!verifiedUser) {
          sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Valid Pioneer session required to approve payment.' });
          return;
        }
        const body = await readJsonBody(req);
        const paymentId = body && body.paymentId;
        if (!isValidPlatformId(paymentId)) {
          sendJson(res, 400, { ok: false, error: 'invalid_payment_id', message: 'Invalid paymentId.' });
          return;
        }

        await withLock(`pay_${paymentId}`, async () => {
          const payment = await fetchPlatformPayment(paymentId, apiKey);
          const check = validatePaymentAgainstCatalog(payment, verifiedUser.uid);
          if (!check.ok) {
            sendJson(res, check.status, { ok: false, error: check.error, message: check.message });
            return;
          }

          const ledger = readLedger(ledgerFile);
          const existing = ledger.payments[paymentId] || {};

          if (payment.status && payment.status.developer_approved) {
            ledger.payments[paymentId] = {
              ...existing,
              paymentId,
              userUid: payment.user_uid,
              productId: check.product.productId,
              amount: check.product.amount,
              direction: payment.direction,
              state: existing.fulfilled ? 'completed' : 'approved',
              updatedAt: new Date().toISOString()
            };
            writeLedger(ledgerFile, ledger);
            sendJson(res, 200, { ok: true, alreadyApproved: true, productId: check.product.productId });
            return;
          }

          ledger.payments[paymentId] = {
            ...existing,
            paymentId,
            userUid: payment.user_uid,
            productId: check.product.productId,
            amount: check.product.amount,
            direction: payment.direction,
            state: 'approving',
            fulfilled: Boolean(existing.fulfilled),
            createdAt: existing.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          writeLedger(ledgerFile, ledger);

          const approveResp = await fetchWithTimeout(`${piApiBase}/payments/${encodeURIComponent(paymentId)}/approve`, {
            method: 'POST',
            headers: { Authorization: `Key ${apiKey}` }
          });
          const approveData = await approveResp.json().catch(() => ({}));
          if (!approveResp.ok) {
            sendJson(res, approveResp.status, {
              ok: false,
              error: 'platform_approve_failed',
              message: (approveData && approveData.error_message) || 'Pi Platform rejected payment approval.'
            });
            return;
          }

          const updatedLedger = readLedger(ledgerFile);
          updatedLedger.payments[paymentId] = {
            ...updatedLedger.payments[paymentId],
            state: 'approved',
            updatedAt: new Date().toISOString()
          };
          writeLedger(ledgerFile, updatedLedger);

          sendJson(res, 200, { ok: true, alreadyApproved: false, productId: check.product.productId });
        });
        return;
      }

      // 5. U2A Payment Completion (/v2/payments/:id/complete) with stateless cross-instance idempotency
      if (req.method === 'POST' && urlPath === '/api/payments/complete') {
        const apiKey = getApiKey();
        if (!apiKey) {
          sendJson(res, 503, { ok: false, error: 'server_api_key_missing', message: 'Server PI_NETWORK_API_KEY is not configured yet.' });
          return;
        }
        const token = extractBearerToken(req);
        const verifiedUser = token ? await verifyAccessToken(token) : null;
        if (token && !verifiedUser) {
          sendJson(res, 401, { ok: false, error: 'invalid_token', message: 'Invalid Bearer access token.' });
          return;
        }
        const body = await readJsonBody(req);
        const paymentId = body && body.paymentId;
        const clientTxid = typeof (body && body.txid) === 'string' ? body.txid.trim() : '';
        if (!isValidPlatformId(paymentId)) {
          sendJson(res, 400, { ok: false, error: 'invalid_payment_id', message: 'Invalid paymentId.' });
          return;
        }

        await withLock(`pay_${paymentId}`, async () => {
          const payment = await fetchPlatformPayment(paymentId, apiKey);
          const check = validatePaymentAgainstCatalog(payment, verifiedUser ? verifiedUser.uid : null);
          if (!check.ok) {
            sendJson(res, check.status, { ok: false, error: check.error, message: check.message });
            return;
          }

          const platformTxid = payment.transaction && typeof payment.transaction.txid === 'string'
            ? payment.transaction.txid.trim()
            : '';
          if (clientTxid && platformTxid && clientTxid !== platformTxid) {
            sendJson(res, 400, { ok: false, error: 'txid_mismatch', message: 'Provided txid does not match Pi blockchain transaction.' });
            return;
          }
          const resolvedTxid = platformTxid || clientTxid;
          if (!resolvedTxid) {
            sendJson(res, 400, { ok: false, error: 'missing_txid', message: 'No blockchain txid present on payment yet.' });
            return;
          }

          const ledger = readLedger(ledgerFile);
          const existing = ledger.payments[paymentId];

          // Check BOTH local ledger AND Pi Platform's developer_completed flag (stateless Vercel idempotency)
          if ((existing && existing.fulfilled) || (payment.status && payment.status.developer_completed)) {
            if (!existing || !existing.fulfilled) {
              ledger.payments[paymentId] = {
                ...(existing || {}),
                paymentId,
                userUid: payment.user_uid,
                productId: check.product.productId,
                amount: check.product.amount,
                direction: payment.direction,
                txid: resolvedTxid,
                state: 'completed',
                fulfilled: true,
                updatedAt: new Date().toISOString()
              };
              writeLedger(ledgerFile, ledger);
            }
            sendJson(res, 200, {
              ok: true,
              alreadyFulfilled: true,
              grant: null,
              paymentId,
              txid: (existing && existing.txid) || resolvedTxid
            });
            return;
          }

          ledger.payments[paymentId] = {
            ...(existing || {}),
            paymentId,
            userUid: payment.user_uid,
            productId: check.product.productId,
            amount: check.product.amount,
            direction: payment.direction,
            txid: resolvedTxid,
            state: 'completing',
            fulfilled: false,
            createdAt: (existing && existing.createdAt) || new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          writeLedger(ledgerFile, ledger);

          const completeResp = await fetchWithTimeout(`${piApiBase}/payments/${encodeURIComponent(paymentId)}/complete`, {
            method: 'POST',
            headers: {
              Authorization: `Key ${apiKey}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({ txid: resolvedTxid })
          });
          const completeData = await completeResp.json().catch(() => ({}));
          if (!completeResp.ok) {
            sendJson(res, completeResp.status, {
              ok: false,
              error: 'platform_complete_failed',
              message: (completeData && completeData.error_message) || 'Pi Platform rejected payment completion.'
            });
            return;
          }

          const verifiedComplete = Boolean(
            completeData &&
            completeData.status &&
            completeData.status.developer_completed &&
            completeData.status.transaction_verified
          );
          if (!verifiedComplete) {
            sendJson(res, 409, {
              ok: false,
              error: 'transaction_not_verified',
              message: 'Payment transaction is not yet verified as completed by Pi Platform.'
            });
            return;
          }

          const grant = {
            grantId: `grant_${paymentId}`,
            paymentId,
            txid: resolvedTxid,
            productId: check.product.productId,
            grantType: check.product.grantType,
            charges: check.product.charges,
            title: check.product.title
          };

          const updatedLedger = readLedger(ledgerFile);
          updatedLedger.payments[paymentId] = {
            ...(updatedLedger.payments[paymentId] || {}),
            paymentId,
            userUid: payment.user_uid,
            productId: check.product.productId,
            amount: check.product.amount,
            direction: payment.direction,
            txid: resolvedTxid,
            state: 'completed',
            fulfilled: true,
            grantId: grant.grantId,
            fulfilledAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          writeLedger(ledgerFile, updatedLedger);

          sendJson(res, 200, { ok: true, alreadyFulfilled: false, grant });
        });
        return;
      }

      // 6. Rewarded Ad verification (/v2/ads_network/status/:adId)
      if (req.method === 'POST' && urlPath === '/api/ads/verify') {
        const apiKey = getApiKey();
        if (!apiKey) {
          sendJson(res, 503, { ok: false, error: 'server_api_key_missing', message: 'Server PI_NETWORK_API_KEY is not configured yet.' });
          return;
        }
        const token = extractBearerToken(req);
        const verifiedUser = await verifyAccessToken(token);
        if (!verifiedUser) {
          sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Valid Pioneer session required to verify rewarded ad.' });
          return;
        }
        const body = await readJsonBody(req);
        const adId = typeof (body && body.adId) === 'string' ? body.adId.trim() : '';
        const requestedProductId = typeof (body && body.productId) === 'string' ? body.productId.trim() : '';
        if (!isValidPlatformId(adId)) {
          sendJson(res, 400, { ok: false, error: 'invalid_ad_id', message: 'Valid adId from Pi.Ads.showAd("rewarded") is required.' });
          return;
        }

        const rewardProduct = (requestedProductId && catalog[requestedProductId] && catalog[requestedProductId].adRewardEligible)
          ? catalog[requestedProductId]
          : Object.values(catalog).find((item) => item.adRewardEligible) || Object.values(catalog)[0];

        await withLock(`ad_${adId}`, async () => {
          const ledger = readLedger(ledgerFile);
          if (ledger.ads[adId] && ledger.ads[adId].fulfilled) {
            sendJson(res, 200, { ok: true, rewarded: false, alreadyFulfilled: true, grant: null });
            return;
          }

          const adResp = await fetchWithTimeout(`${piApiBase}/ads_network/status/${encodeURIComponent(adId)}`, {
            method: 'GET',
            headers: { Authorization: `Key ${apiKey}` }
          });
          const adData = await adResp.json().catch(() => ({}));
          if (!adResp.ok) {
            sendJson(res, adResp.status === 404 ? 404 : 502, {
              ok: false,
              error: 'platform_ad_verify_failed',
              message: (adData && adData.error_message) || 'Failed to verify rewarded ad with Pi Platform.'
            });
            return;
          }

          if (!adData || adData.mediator_ack_status !== 'granted') {
            sendJson(res, 409, {
              ok: false,
              rewarded: false,
              error: 'ad_not_granted',
              mediatorAckStatus: (adData && adData.mediator_ack_status) || null,
              message: 'Rewarded ad was not granted by Pi Ad Network.'
            });
            return;
          }

          const grant = {
            grantId: crypto.randomUUID(),
            adId,
            productId: rewardProduct.productId,
            grantType: rewardProduct.grantType,
            charges: 1,
            title: `${rewardProduct.title} (Rewarded Ad)`
          };

          const updatedLedger = readLedger(ledgerFile);
          updatedLedger.ads[adId] = {
            adId,
            userUid: verifiedUser.uid,
            mediatorAckStatus: adData.mediator_ack_status,
            fulfilled: true,
            grantId: grant.grantId,
            fulfilledAt: new Date().toISOString()
          };
          writeLedger(ledgerFile, updatedLedger);

          sendJson(res, 200, { ok: true, rewarded: true, alreadyFulfilled: false, grant });
        });
        return;
      }

      // 7. Legal pages required for Pi Ecosystem Directory listing
      if (req.method === 'GET' && urlPath === '/privacy') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${APP_NAME} — Privacy Policy</title><style>body{background:#070b14;color:#e8f7ff;font-family:system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 20px;line-height:1.6}h1,h2{color:#00f0ff}a{color:#00f0ff}</style></head><body><h1>${APP_NAME} Privacy Policy</h1><p>Last updated: 2026</p><h2>1. Data We Access</h2><p>When you sign in with Pi Network inside ${APP_NAME}, we receive your public Pi username and app-scoped Pioneer identifier (<code>uid</code>) solely to display your handle and associate your personal progress and in-app unlocks.</p><h2>2. Local Storage</h2><p>App state, preferences, and unlocked grants are stored locally in your browser's <code>localStorage</code>. We do not sell, rent, or share personal information with third parties.</p><h2>3. Contact</h2><p>Questions regarding ${APP_NAME} privacy may be directed to the developer via the Pi Ecosystem listing page. <a href="/">Return to ${APP_NAME}</a>.</p></body></html>`);
        return;
      }

      if (req.method === 'GET' && urlPath === '/terms') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${APP_NAME} — Terms of Service</title><style>body{background:#070b14;color:#e8f7ff;font-family:system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 20px;line-height:1.6}h1,h2{color:#00f0ff}a{color:#00f0ff}</style></head><body><h1>${APP_NAME} Terms of Service</h1><p>Last updated: 2026</p><h2>1. Use of the App</h2><p>${APP_NAME} is provided "as is" for utility and entertainment within the Pi Network ecosystem.</p><h2>2. Fair Use & In-App Items</h2><p>Scores, unlocks, and optional digital items have no cash redemption value outside ${APP_NAME}. Abuse, tampering, or automated exploitation of endpoints is prohibited.</p><h2>3. Updates</h2><p>Features and optional Pi integrations may be updated over time. <a href="/">Return to ${APP_NAME}</a>.</p></body></html>`);
        return;
      }

      // 8. Serve built Vite assets and index.html
      if (req.method === 'GET' && (urlPath === '/' || urlPath === '/index.html' || urlPath === `/${APP_SLUG}.html`)) {
        const htmlTarget = fs.existsSync(DIST_APP_FILE) ? DIST_APP_FILE : APP_FILE;
        fs.readFile(htmlTarget, (err, data) => {
          if (err) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Error loading Flux π index.html');
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache'
          });
          res.end(data);
        });
        return;
      }

      if (req.method === 'GET' && (urlPath.startsWith('/assets/') || urlPath === '/logo.jpg')) {
        const safeRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
        const fullPath = path.resolve(DIST_DIR, safeRel);
        if (fullPath.startsWith(DIST_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          const ext = path.extname(fullPath).toLowerCase();
          const mime = ext === '.js' ? 'application/javascript; charset=utf-8'
            : ext === '.css' ? 'text/css; charset=utf-8'
            : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
            : ext === '.png' ? 'image/png'
            : ext === '.svg' ? 'image/svg+xml'
            : 'application/octet-stream';
          res.writeHead(200, {
            'Content-Type': mime,
            'Cache-Control': urlPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
          });
          fs.createReadStream(fullPath).pipe(res);
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: 'not_found', message: 'Not Found' });
    } catch (err) {
      const status = err && err.statusCode ? err.statusCode : 500;
      sendJson(res, status, {
        ok: false,
        error: 'server_error',
        message: (err && err.message) || 'Internal server error'
      });
    }
  };
}

function createAppServer(options = {}) {
  return http.createServer(createAppHandler(options));
}

module.exports = { createAppHandler, createAppServer, CATALOG, PI_CSP };
