// Pi Network SDK v2 Wrapper + Server-Verified U2A Payments for Flux π

const GRANTS_STORAGE_KEY = 'flux_pi_grants_v1';
export const SHARE_URL = 'https://flux9675.pinet.com';

let initialized = false;
let currentUser = null;
let accessToken = '';
let grantedScopes = [];
let grantListener = null;

function detectSandboxMode() {
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_PI_SANDBOX !== undefined) {
    const raw = String(import.meta.env.VITE_PI_SANDBOX).trim().toLowerCase();
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
  }
  if (typeof location === 'undefined') return false;
  const host = location.hostname || '';
  if (host.endsWith('.pinet.com') || host.endsWith('.vercel.app')) return false;
  return host === 'localhost' || host === '127.0.0.1' || host.includes('sandbox.minepi.com');
}

export function isPiBrowserAvailable() {
  return typeof window !== 'undefined' && Boolean(window.Pi && typeof window.Pi.authenticate === 'function');
}

export function loadAppliedGrants() {
  try {
    const raw = localStorage.getItem(GRANTS_STORAGE_KEY);
    if (!raw) return { grantIds: [], goldenSkinUnlocked: false };
    const parsed = JSON.parse(raw);
    return {
      grantIds: Array.isArray(parsed.grantIds) ? parsed.grantIds : [],
      goldenSkinUnlocked: Boolean(parsed.goldenSkinUnlocked)
    };
  } catch (_) {
    return { grantIds: [], goldenSkinUnlocked: false };
  }
}

function recordGrantOnce(grant) {
  if (!grant || !grant.grantId) return false;
  const state = loadAppliedGrants();
  if (state.grantIds.includes(grant.grantId)) return false;
  state.grantIds.push(grant.grantId);
  if (grant.grantType === 'golden_pi_orb') {
    state.goldenSkinUnlocked = true;
  }
  try {
    localStorage.setItem(GRANTS_STORAGE_KEY, JSON.stringify(state));
  } catch (_) {}
  if (typeof grantListener === 'function') {
    grantListener(grant);
  }
  return true;
}

export function setGrantListener(fn) {
  grantListener = fn;
}

export function initPiSdk() {
  if (initialized) return { sandbox: detectSandboxMode() };
  const sandbox = detectSandboxMode();
  try {
    if (typeof window !== 'undefined' && window.Pi && typeof window.Pi.init === 'function') {
      window.Pi.init({ version: '2.0', sandbox });
      initialized = true;
    }
  } catch (_) {}
  return { sandbox };
}

export async function onIncompletePaymentFound(payment) {
  if (!payment || !payment.identifier) return null;
  const txid = payment.transaction && payment.transaction.txid ? payment.transaction.txid : '';
  if (!txid) return null;
  try {
    const res = await fetch('/api/payments/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
      },
      body: JSON.stringify({ paymentId: payment.identifier, txid })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data && data.ok && data.grant) {
      recordGrantOnce(data.grant);
      return data.grant;
    }
  } catch (_) {}
  return null;
}

export async function fetchServerCatalog() {
  try {
    const res = await fetch('/api/catalog');
    const data = await res.json();
    if (res.ok && data && data.ok) {
      return {
        paymentsEnabled: Boolean(data.paymentsEnabled),
        paymentsConfigured: Boolean(data.paymentsConfigured),
        items: Array.isArray(data.items) ? data.items : []
      };
    }
  } catch (_) {}
  return {
    paymentsEnabled: false,
    paymentsConfigured: false,
    items: [
      {
        productId: 'revive_checkpoint',
        title: 'Revive at Checkpoint (+15 Orbs)',
        description: 'Resume at your last 1,000m sector checkpoint with +15 Orbs.',
        amount: 0.1
      },
      {
        productId: 'golden_pi_orb',
        title: 'Golden Pi Orb Skin',
        description: 'Permanently unlocks the Golden π EMP Energy Orb skin.',
        amount: 0.5
      }
    ]
  };
}

export async function connectWithPi(requirePaymentsScope = true) {
  initPiSdk();
  if (!isPiBrowserAvailable()) {
    return { ok: false, fallbackGuest: true, message: 'Open Flux π in Pi Browser for Pi Sign-In. Playing in Guest Mode.' };
  }
  const scopes = requirePaymentsScope ? ['username', 'payments'] : ['username'];
  try {
    const auth = await window.Pi.authenticate(scopes, onIncompletePaymentFound);
    accessToken = auth && auth.accessToken ? auth.accessToken : '';
    const verifyRes = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      }
    });
    const data = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !data.ok || !data.user) {
      // Allow graceful local preview fallback if /api/auth/verify isn't running under pure `vite` dev
      if (auth && auth.user && auth.user.username && detectSandboxMode()) {
        currentUser = { uid: auth.user.uid || 'sandbox', username: auth.user.username };
        grantedScopes = scopes;
        return { ok: true, user: currentUser, verified: false };
      }
      currentUser = null;
      accessToken = '';
      grantedScopes = [];
      return { ok: false, message: (data && data.message) || 'Pi session verification failed.' };
    }
    currentUser = data.user;
    grantedScopes = Array.isArray(data.user.scopes) ? data.user.scopes : scopes;
    return {
      ok: true,
      user: currentUser,
      paymentsEnabled: Boolean(data.paymentsEnabled),
      paymentsConfigured: Boolean(data.paymentsConfigured)
    };
  } catch (err) {
    return { ok: false, message: (err && err.message) || 'Pi Sign-In cancelled.' };
  }
}

export async function purchasePiProduct(item, catalogStatus) {
  if (!catalogStatus || !catalogStatus.paymentsConfigured) {
    return { ok: false, message: 'Pi Payments activate once Mainnet App Wallet & PI_NETWORK_API_KEY are enabled.' };
  }
  if (!isPiBrowserAvailable() || typeof window.Pi.createPayment !== 'function') {
    return { ok: false, message: 'Open Flux π in Pi Browser to complete Pi Payments.' };
  }
  if (!currentUser || !grantedScopes.includes('payments')) {
    const authRes = await connectWithPi(true);
    if (!authRes.ok) return { ok: false, message: authRes.message || 'Pi authentication required.' };
  }

  return new Promise((resolve) => {
    try {
      window.Pi.createPayment(
        {
          amount: item.amount,
          memo: item.memo || `Flux π: ${item.title}`,
          metadata: { productId: item.productId }
        },
        {
          onReadyForServerApproval: async (paymentId) => {
            const res = await fetch('/api/payments/approve', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`
              },
              body: JSON.stringify({ paymentId })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) {
              resolve({ ok: false, message: (data && data.message) || 'Server rejected payment approval.' });
            }
          },
          onReadyForServerCompletion: async (paymentId, txid) => {
            const res = await fetch('/api/payments/complete', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`
              },
              body: JSON.stringify({ paymentId, txid })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.ok) {
              if (data.grant) {
                recordGrantOnce(data.grant);
                resolve({ ok: true, grant: data.grant });
              } else {
                resolve({ ok: true, alreadyFulfilled: true });
              }
            } else {
              resolve({ ok: false, message: (data && data.message) || 'Payment completion verification failed.' });
            }
          },
          onCancel: () => resolve({ ok: false, cancelled: true, message: 'Payment cancelled.' }),
          onError: (err) => resolve({ ok: false, message: (err && err.message) || 'Pi Payment error.' })
        }
      );
    } catch (err) {
      resolve({ ok: false, message: (err && err.message) || 'Unable to start Pi Payment.' });
    }
  });
}

export async function shareFluxScore(distance = 0, sectorShort = 'Midnight Grid') {
  const title = 'Flux π';
  const text = distance > 0
    ? `I shattered ${distance}m through ${sectorShort} in Flux π on Pi Network! Can you beat my hyperspace run? ${SHARE_URL}`
    : `Play Flux π — 60 FPS synthwave hyperspace orb-shatter arcade on Pi Network! ${SHARE_URL}`;

  try {
    if (typeof window !== 'undefined' && window.Pi && typeof window.Pi.openShareDialog === 'function') {
      window.Pi.openShareDialog(title, text);
      return { ok: true, method: 'pi' };
    }
  } catch (_) {}

  try {
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share({ title, text, url: SHARE_URL });
      return { ok: true, method: 'webshare' };
    }
  } catch (_) {}

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return { ok: true, method: 'clipboard' };
    }
  } catch (_) {}

  return { ok: false, text };
}

export function getPiUser() {
  return currentUser;
}
