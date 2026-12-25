'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { createAppServer } = require('./lib/app-server');

const ROOT = __dirname;
const DIST_DIR = path.join(ROOT, 'dist');
const DIST_HTML = path.join(DIST_DIR, 'index.html');
const DIST_PRIVACY = path.join(DIST_DIR, 'privacy', 'index.html');
const DIST_TERMS = path.join(DIST_DIR, 'terms', 'index.html');

function isValidCssColor(val) {
  if (typeof val !== 'string') return true; // CanvasGradient / CanvasPattern
  const v = val.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v)) return true;
  if (/^rgba?\(\s*\d+(\.\d+)?\s*,\s*\d+(\.\d+)?\s*,\s*\d+(\.\d+)?(\s*,\s*(0|1|0?\.\d+|1\.0+))?\s*\)$/.test(v)) return true;
  if (/^hsla?\(\s*\d+(\.\d+)?\s*,\s*\d+(\.\d+)?%\s*,\s*\d+(\.\d+)?%(\s*,\s*(0|1|0?\.\d+|1\.0+))?\s*\)$/.test(v)) return true;
  if (/^(transparent|white|black)$/i.test(v)) return true;
  return false;
}

function listenOnRandomPort(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

// Suite 1: Production Bundle Verification
async function testSuite1Bundle() {
  assert(fs.existsSync(DIST_HTML), 'dist/index.html must exist after vite build');
  assert(fs.existsSync(DIST_PRIVACY), 'dist/privacy/index.html must exist');
  assert(fs.existsSync(DIST_TERMS), 'dist/terms/index.html must exist');

  const html = fs.readFileSync(DIST_HTML, 'utf8');
  assert(html.includes('https://sdk.minepi.com/pi-sdk.js'), 'Pi SDK v2 script tag must be preserved');

  const assetsDir = path.join(DIST_DIR, 'assets');
  assert(fs.existsSync(assetsDir), 'dist/assets directory must exist');
  const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
  assert(jsFiles.length >= 1, 'At least one minified JS bundle must exist in dist/assets');

  const combinedJs = jsFiles.map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8')).join('\n');
  assert(!combinedJs.includes('Safe CSS Color Helpers'), 'Comments must be stripped by Terser');
  assert(!combinedJs.includes('function detectSandboxMode('), 'Local function identifiers must be mangled by Terser');
  assert(!combinedJs.includes('function recordGrantOnce('), 'Local helper identifiers must be mangled by Terser');

  // Verify lightweight < 5 MB total dist/ size
  let totalBytes = 0;
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else totalBytes += fs.statSync(p).size;
    }
  })(DIST_DIR);
  assert(totalBytes < 5 * 1024 * 1024, `dist/ bundle must stay under 5 MB (got ${totalBytes} bytes)`);
  console.log(`PASS [1/8]: Production Vite/Terser bundle verified (${(totalBytes / 1024).toFixed(1)} KB total, Pi SDK tag & legal pages present).`);
}

// Suite 2: Headless 90-Frame Engine Simulation & CSS Color Validation
async function testSuite2HeadlessRuntime() {
  const { FluxEngine } = await import(pathToFileURL(path.join(ROOT, 'src', 'game', 'engine.js')).href);

  const invalidColors = [];
  function checkColor(val, api) {
    if (!isValidCssColor(val)) invalidColors.push(`${api}: ${String(val)}`);
  }

  function makeGradient() {
    return {
      addColorStop(_offset, color) {
        checkColor(color, 'addColorStop');
      }
    };
  }

  const canvasCtx = {
    _fillStyle: '#000',
    _strokeStyle: '#000',
    get fillStyle() { return this._fillStyle; },
    set fillStyle(v) { checkColor(v, 'fillStyle'); this._fillStyle = v; },
    get strokeStyle() { return this._strokeStyle; },
    set strokeStyle(v) { checkColor(v, 'strokeStyle'); this._strokeStyle = v; },
    lineWidth: 1,
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    setTransform() {},
    createLinearGradient: makeGradient,
    createRadialGradient: makeGradient,
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    stroke() {}
  };

  const mockCanvas = {
    width: 360,
    height: 640,
    getBoundingClientRect() { return { left: 0, top: 0, width: 360, height: 640 }; },
    getContext() { return canvasCtx; }
  };

  const engine = new FluxEngine(mockCanvas, {});
  engine.start();
  assert.strictEqual(engine.orbs, 25, 'Must start with 25 Energy Orbs');

  // Fire taps in both standard & golden skin across 90+ frames and trigger sector shifts
  engine.handleTap(180, 320);
  assert.strictEqual(engine.orbs, 24, 'Firing 1 orb must cost -1 ammo');
  engine.setSkin('golden');
  engine.handleTap(160, 300);

  for (let frame = 0; frame < 95; frame += 1) {
    if (frame === 45) engine.sectorIndex = 1; // Solar Flare
    if (frame === 75) engine.sectorIndex = 2; // Quantum Void
    engine.step(0.0167);
    engine.render();
  }
  engine.destroy();

  assert.strictEqual(invalidColors.length, 0, `Invalid CSS colors detected: ${invalidColors.slice(0, 5).join(', ')}`);
  console.log('PASS [2/8]: Headless 95-frame FluxEngine simulation (all 3 sectors, tap-to-shoot, golden skin & CSS color check) passed.');
}

function createMockPiPlatform() {
  const state = { payments: {}, ads: {}, approveCalls: 0, completeCalls: 0 };

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const auth = req.headers.authorization || '';

    if (req.method === 'GET' && urlPath === '/v2/me') {
      if (auth === 'Bearer valid_pioneer_token') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          uid: 'user_pioneer_001',
          username: 'krishnakr07',
          credentials: { scopes: ['username', 'payments'] }
        }));
        return;
      }
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }

    const payMatch = urlPath.match(/^\/v2\/payments\/([^/]+)(\/approve|\/complete)?$/);
    if (payMatch) {
      if (auth !== 'Key test_server_api_key') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_api_key' }));
        return;
      }
      const pid = decodeURIComponent(payMatch[1]);
      const action = payMatch[2] || '';
      const p = state.payments[pid];
      if (!p) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      if (req.method === 'GET' && !action) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(p));
        return;
      }
      if (req.method === 'POST' && action === '/approve') {
        state.approveCalls += 1;
        p.status.developer_approved = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(p));
        return;
      }
      if (req.method === 'POST' && action === '/complete') {
        state.completeCalls += 1;
        p.status.developer_completed = true;
        p.status.transaction_verified = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(p));
        return;
      }
    }

    const adMatch = urlPath.match(/^\/v2\/ads_network\/status\/([^/]+)$/);
    if (req.method === 'GET' && adMatch) {
      if (auth !== 'Key test_server_api_key') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_api_key' }));
        return;
      }
      const adId = decodeURIComponent(adMatch[1]);
      const ad = state.ads[adId];
      if (!ad) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(ad));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  });

  return { server, state };
}

async function runHttpSuites() {
  const mockPi = createMockPiPlatform();
  const mockAddr = await listenOnRandomPort(mockPi.server);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fluxpi-test-'));
  const ledgerA = path.join(tmpDir, 'ledger-a.json');
  const ledgerB = path.join(tmpDir, 'ledger-b.json');

  let paymentsEnabledFlag = false;
  const appServerA = createAppServer({
    piApiBase: `${mockAddr.baseUrl}/v2`,
    ledgerFile: ledgerA,
    getApiKey: () => 'test_server_api_key',
    getPaymentsEnabled: () => paymentsEnabledFlag
  });
  const appAddrA = await listenOnRandomPort(appServerA);

  const appServerB = createAppServer({
    piApiBase: `${mockAddr.baseUrl}/v2`,
    ledgerFile: ledgerB,
    getApiKey: () => 'test_server_api_key',
    getPaymentsEnabled: () => true
  });
  const appAddrB = await listenOnRandomPort(appServerB);

  try {
    // Suite 3: Pi Browser Headers
    const homeResp = await fetch(`${appAddrA.baseUrl}/`);
    assert.strictEqual(homeResp.status, 200);
    const csp = homeResp.headers.get('content-security-policy') || '';
    assert(csp.includes("frame-ancestors 'self' https://*.pinet.com https://*.minepi.com"));
    assert.strictEqual(homeResp.headers.get('x-frame-options'), null);
    console.log('PASS [3/8]: Pi Browser CSP headers verified (no X-Frame-Options).');

    // Suite 4: Wallet-Free Launch Mode
    const catResp = await fetch(`${appAddrA.baseUrl}/api/catalog`);
    const catJson = await catResp.json();
    assert.strictEqual(catJson.paymentsEnabled, false);
    assert.strictEqual(catJson.items.length, 2);

    const disabledApprove = await fetch(`${appAddrA.baseUrl}/api/payments/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ paymentId: 'pay_launch_01' })
    });
    const disabledBody = await disabledApprove.json();
    assert.strictEqual(disabledApprove.status, 503);
    assert.strictEqual(disabledBody.error, 'payments_disabled');
    console.log('PASS [4/8]: Wallet-free launch mode verified.');

    // Suite 5: Auth Verification
    const goodAuth = await fetch(`${appAddrA.baseUrl}/api/auth/verify`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid_pioneer_token' }
    });
    assert.strictEqual(goodAuth.status, 200);
    const badAuth = await fetch(`${appAddrA.baseUrl}/api/auth/verify`, {
      method: 'POST',
      headers: { Authorization: 'Bearer invalid_tok' }
    });
    assert.strictEqual(badAuth.status, 401);
    console.log('PASS [5/8]: Server-side /v2/me Pioneer auth verification passed.');

    // Suite 6: Tampered Payment Rejection
    paymentsEnabledFlag = true;
    mockPi.state.payments.pay_tamper_amt = {
      identifier: 'pay_tamper_amt',
      user_uid: 'user_pioneer_001',
      direction: 'user_to_app',
      amount: 0.01,
      metadata: { productId: 'golden_pi_orb' },
      status: { developer_approved: false, developer_completed: false, cancelled: false, user_cancelled: false }
    };
    mockPi.state.payments.pay_tamper_user = {
      identifier: 'pay_tamper_user',
      user_uid: 'attacker_999',
      direction: 'user_to_app',
      amount: 0.5,
      metadata: { productId: 'golden_pi_orb' },
      status: { developer_approved: false, developer_completed: false, cancelled: false, user_cancelled: false }
    };
    mockPi.state.payments.pay_tamper_dir = {
      identifier: 'pay_tamper_dir',
      user_uid: 'user_pioneer_001',
      direction: 'app_to_user',
      amount: 0.5,
      metadata: { productId: 'golden_pi_orb' },
      status: { developer_approved: false, developer_completed: false, cancelled: false, user_cancelled: false }
    };
    mockPi.state.payments.pay_tamper_cancel = {
      identifier: 'pay_tamper_cancel',
      user_uid: 'user_pioneer_001',
      direction: 'user_to_app',
      amount: 0.5,
      metadata: { productId: 'golden_pi_orb' },
      status: { developer_approved: false, developer_completed: false, cancelled: true, user_cancelled: false }
    };

    const rAmt = await fetch(`${appAddrA.baseUrl}/api/payments/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ paymentId: 'pay_tamper_amt' })
    });
    assert.strictEqual(rAmt.status, 400);

    const rUsr = await fetch(`${appAddrA.baseUrl}/api/payments/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ paymentId: 'pay_tamper_user' })
    });
    assert.strictEqual(rUsr.status, 403);

    const rDir = await fetch(`${appAddrA.baseUrl}/api/payments/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ paymentId: 'pay_tamper_dir' })
    });
    assert.strictEqual(rDir.status, 400);

    const rCan = await fetch(`${appAddrA.baseUrl}/api/payments/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ paymentId: 'pay_tamper_cancel' })
    });
    assert.strictEqual(rCan.status, 409);
    console.log('PASS [6/8]: Tampered payment rejection (amount, user_uid, direction, cancelled) passed.');

    // Suite 7: Exact-Once U2A Approve & Stateless Cold-Instance Complete Idempotency
    mockPi.state.payments.pay_revive_01 = {
      identifier: 'pay_revive_01',
      user_uid: 'user_pioneer_001',
      direction: 'user_to_app',
      amount: 0.1,
      metadata: { productId: 'revive_checkpoint' },
      transaction: { txid: 'tx_flux_001' },
      status: { developer_approved: false, developer_completed: false, transaction_verified: false, cancelled: false, user_cancelled: false }
    };

    const app1 = await fetch(`${appAddrA.baseUrl}/api/payments/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ paymentId: 'pay_revive_01' })
    });
    assert.strictEqual(app1.status, 200);

    const comp1 = await fetch(`${appAddrA.baseUrl}/api/payments/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ paymentId: 'pay_revive_01', txid: 'tx_flux_001' })
    });
    const comp1Json = await comp1.json();
    assert.strictEqual(comp1.status, 200);
    assert.strictEqual(comp1Json.alreadyFulfilled, false);
    assert.strictEqual(comp1Json.grant.charges, 15);

    const comp2Cold = await fetch(`${appAddrB.baseUrl}/api/payments/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ paymentId: 'pay_revive_01', txid: 'tx_flux_001' })
    });
    const comp2Json = await comp2Cold.json();
    assert.strictEqual(comp2Cold.status, 200);
    assert.strictEqual(comp2Json.alreadyFulfilled, true);
    assert.strictEqual(comp2Json.grant, null);
    assert.strictEqual(mockPi.state.completeCalls, 1);
    console.log('PASS [7/8]: Exact-once U2A approve & stateless cold-instance complete idempotency passed.');

    // Suite 8: Rewarded Ad Verification
    mockPi.state.ads.ad_flux_ok = { identifier: 'ad_flux_ok', mediator_ack_status: 'granted' };
    mockPi.state.ads.ad_flux_no = { identifier: 'ad_flux_no', mediator_ack_status: 'revoked' };

    const adDeny = await fetch(`${appAddrA.baseUrl}/api/ads/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ adId: 'ad_flux_no' })
    });
    assert.strictEqual(adDeny.status, 409);

    const adOk = await fetch(`${appAddrA.baseUrl}/api/ads/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ adId: 'ad_flux_ok' })
    });
    const adOkJson = await adOk.json();
    assert.strictEqual(adOk.status, 200);
    assert.strictEqual(adOkJson.rewarded, true);

    const adReplay = await fetch(`${appAddrA.baseUrl}/api/ads/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer valid_pioneer_token' },
      body: JSON.stringify({ adId: 'ad_flux_ok' })
    });
    const adReplayJson = await adReplay.json();
    assert.strictEqual(adReplay.status, 200);
    assert.strictEqual(adReplayJson.alreadyFulfilled, true);
    assert.strictEqual(adReplayJson.grant, null);
    console.log('PASS [8/8]: Rewarded ad mediator_ack_status verification and replay guard passed.');
  } finally {
    await closeServer(appServerA);
    await closeServer(appServerB);
    await closeServer(mockPi.server);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  await testSuite1Bundle();
  await testSuite2HeadlessRuntime();
  await runHttpSuites();
  console.log('\nALL 8 FLUX π TEST SUITES PASSED!');
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
