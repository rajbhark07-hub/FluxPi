// Supabase-ready Leaderboard Service with seamless localStorage fallback

const LOCAL_LB_KEY = 'flux_pi_leaderboard_v1';
const LOCAL_BEST_KEY = 'flux_pi_best_v1';

const SEED_ENTRIES = [
  { id: 'seed-1', username: '@neondrifter', distance: 2640, sector: 'Quantum Void' },
  { id: 'seed-2', username: '@pioneer_nova', distance: 1890, sector: 'Solar Flare' },
  { id: 'seed-3', username: '@cyber_prism', distance: 1420, sector: 'Solar Flare' },
  { id: 'seed-4', username: '@flux_runner', distance: 980, sector: 'Midnight Grid' },
  { id: 'seed-5', username: '@synth_orb', distance: 640, sector: 'Midnight Grid' }
];

function getSupabaseConfig() {
  const url = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_SUPABASE_URL) || '';
  const key = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_SUPABASE_ANON_KEY) || '';
  return { url: String(url).replace(/\/+$/, ''), key: String(key).trim() };
}

export function getBestDistance() {
  try {
    const val = Number(localStorage.getItem(LOCAL_BEST_KEY) || 0);
    return Number.isFinite(val) ? val : 0;
  } catch (_) {
    return 0;
  }
}

export function saveBestDistance(distance) {
  const best = Math.max(getBestDistance(), Math.floor(distance || 0));
  try {
    localStorage.setItem(LOCAL_BEST_KEY, String(best));
  } catch (_) {}
  return best;
}

function readLocalBoard() {
  try {
    const raw = localStorage.getItem(LOCAL_LB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (_) {}
  return [...SEED_ENTRIES];
}

export async function fetchLeaderboard(limit = 10) {
  const { url, key } = getSupabaseConfig();
  if (url && key) {
    try {
      const res = await fetch(
        `${url}/rest/v1/flux_leaderboard?select=id,username,distance,sector&order=distance.desc&limit=${limit}`,
        {
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`
          }
        }
      );
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows)) return { source: 'supabase', entries: rows };
      }
    } catch (_) {}
  }

  const local = readLocalBoard()
    .sort((a, b) => b.distance - a.distance)
    .slice(0, limit);
  return { source: 'local', entries: local };
}

export async function submitScore({ username, distance, sector }) {
  const cleanDist = Math.max(0, Math.floor(distance || 0));
  saveBestDistance(cleanDist);
  if (cleanDist <= 0) return { ok: true };

  const cleanUser = username || 'Guest Pilot';
  const cleanSector = sector || 'Midnight Grid';

  // Always update local board immediately
  const board = readLocalBoard();
  board.push({
    id: `run-${Date.now()}`,
    username: cleanUser,
    distance: cleanDist,
    sector: cleanSector
  });
  const trimmed = board.sort((a, b) => b.distance - a.distance).slice(0, 20);
  try {
    localStorage.setItem(LOCAL_LB_KEY, JSON.stringify(trimmed));
  } catch (_) {}

  const { url, key } = getSupabaseConfig();
  if (url && key) {
    try {
      await fetch(`${url}/rest/v1/flux_leaderboard`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: key,
          Authorization: `Bearer ${key}`,
          Prefer: 'return=minimal'
        },
        body: JSON.stringify({
          username: cleanUser,
          distance: cleanDist,
          sector: cleanSector
        })
      });
      return { ok: true, source: 'supabase' };
    } catch (_) {}
  }

  return { ok: true, source: 'local' };
}
