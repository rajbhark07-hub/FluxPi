import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Play,
  RotateCcw,
  Trophy,
  Sparkles,
  Volume2,
  VolumeX,
  Share2,
  Zap,
  ShieldCheck,
  X,
  Crown,
  User
} from 'lucide-react';
import { FluxEngine } from './game/engine.js';
import {
  initPiSdk,
  connectWithPi,
  fetchServerCatalog,
  purchasePiProduct,
  shareFluxScore,
  loadAppliedGrants,
  setGrantListener,
  isPiBrowserAvailable
} from './services/piSdk.js';
import {
  fetchLeaderboard,
  submitScore,
  getBestDistance
} from './services/leaderboard.js';

export default function App() {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const toastTimerRef = useRef(null);

  const [screen, setScreen] = useState('title'); // 'title' | 'playing' | 'gameover'
  const [modal, setModal] = useState(null); // null | 'leaderboard' | 'skins'
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState('');

  const [hud, setHud] = useState({
    orbs: 25,
    distance: 0,
    checkpointDistance: 0,
    streak: 0,
    streakProgress: 0,
    multishot: 1,
    sectorIndex: 0,
    sectorName: 'Sector 1: Midnight Grid',
    sectorShort: 'Midnight Grid',
    sectorBannerVisible: false
  });

  const [gameOverStats, setGameOverStats] = useState({
    distance: 0,
    checkpointDistance: 0,
    sectorName: 'Sector 1: Midnight Grid',
    crystalsHit: 0,
    barriersBroken: 0
  });
  const [bestDistance, setBestDistance] = useState(() => getBestDistance());

  // Pi Auth & Monetization State
  const [piUser, setPiUser] = useState(null);
  const [guestMode, setGuestMode] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [catalog, setCatalog] = useState({
    paymentsEnabled: false,
    paymentsConfigured: false,
    items: []
  });

  // Skins
  const [goldenUnlocked, setGoldenUnlocked] = useState(() => loadAppliedGrants().goldenSkinUnlocked);
  const [activeSkin, setActiveSkin] = useState(() => (loadAppliedGrants().goldenSkinUnlocked ? 'golden' : 'cyan'));

  // Leaderboard
  const [lbState, setLbState] = useState({ source: 'local', entries: [] });

  const showToast = useCallback((msg, duration = 2400) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), duration);
  }, []);

  const handleGrant = useCallback((grant) => {
    if (!grant) return;
    if (grant.grantType === 'golden_pi_orb') {
      setGoldenUnlocked(true);
      setActiveSkin('golden');
      if (engineRef.current) engineRef.current.setSkin('golden');
      showToast('Golden Pi Orb Skin unlocked!', 3200);
    } else if (grant.grantType === 'revive_checkpoint') {
      const bonus = Number(grant.charges) || 15;
      if (engineRef.current) {
        engineRef.current.reviveAtCheckpoint(bonus);
        setScreen('playing');
      }
      showToast(`Revived at Checkpoint (+${bonus} Orbs)!`, 3200);
    }
  }, [showToast]);

  // Boot Pi SDK, Catalog & Engine
  useEffect(() => {
    initPiSdk();
    setGrantListener(handleGrant);
    fetchServerCatalog().then((data) => setCatalog(data));

    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const engine = new FluxEngine(canvas, {
      onHudUpdate: (nextHud) => setHud(nextHud),
      onToast: (msg) => showToast(msg, 2200),
      onGameOver: (stats) => {
        setGameOverStats(stats);
        setScreen('gameover');
        const nextBest = Math.max(getBestDistance(), stats.distance);
        setBestDistance(nextBest);
        const userLabel = piUser && piUser.username ? `@${piUser.username}` : 'Guest Pilot';
        submitScore({
          username: userLabel,
          distance: stats.distance,
          sector: stats.sectorName.replace(/^Sector \d+:\s*/, '')
        });
      }
    });
    engine.setSkin(activeSkin);
    engine.setMuted(muted);
    engineRef.current = engine;

    return () => {
      engine.destroy();
      engineRef.current = null;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Keep engine synced with skin/mute/user changes
  useEffect(() => {
    if (engineRef.current) engineRef.current.setSkin(activeSkin);
  }, [activeSkin]);

  useEffect(() => {
    if (engineRef.current) engineRef.current.setMuted(muted);
  }, [muted]);

  // Update Game Over callback closure with latest piUser
  useEffect(() => {
    if (!engineRef.current) return;
    engineRef.current.callbacks.onGameOver = (stats) => {
      setGameOverStats(stats);
      setScreen('gameover');
      const nextBest = Math.max(getBestDistance(), stats.distance);
      setBestDistance(nextBest);
      const userLabel = piUser && piUser.username ? `@${piUser.username}` : 'Guest Pilot';
      submitScore({
        username: userLabel,
        distance: stats.distance,
        sector: stats.sectorName.replace(/^Sector \d+:\s*/, '')
      });
    };
  }, [piUser]);

  const handleCanvasPointerDown = (e) => {
    if (screen !== 'playing') return;
    e.preventDefault();
    if (engineRef.current) {
      engineRef.current.handleTap(e.clientX, e.clientY);
    }
  };

  const handleStartPlay = () => {
    setModal(null);
    setScreen('playing');
    if (engineRef.current) {
      engineRef.current.start();
    }
  };

  const handleRestart = () => {
    setScreen('playing');
    if (engineRef.current) {
      engineRef.current.restart();
    }
  };

  const handleConnectPi = async () => {
    setAuthBusy(true);
    const res = await connectWithPi(true);
    setAuthBusy(false);
    if (res.ok && res.user) {
      setPiUser(res.user);
      setGuestMode(false);
      if (typeof res.paymentsEnabled === 'boolean') {
        setCatalog((prev) => ({
          ...prev,
          paymentsEnabled: res.paymentsEnabled,
          paymentsConfigured: Boolean(res.paymentsConfigured)
        }));
      }
      showToast(`Connected as @${res.user.username}!`);
    } else if (res.fallbackGuest) {
      setGuestMode(true);
      showToast(res.message);
    } else {
      showToast(res.message || 'Pi Sign-In cancelled.');
    }
  };

  const handleBuyItem = async (productId) => {
    const item = catalog.items.find((it) => it.productId === productId) || {
      productId,
      title: productId === 'golden_pi_orb' ? 'Golden Pi Orb Skin' : 'Revive at Checkpoint (+15 Orbs)',
      amount: productId === 'golden_pi_orb' ? 0.5 : 0.1
    };
    setPayBusy(true);
    const res = await purchasePiProduct(item, catalog);
    setPayBusy(false);
    if (!res.ok) {
      showToast(res.message || 'Payment not completed.');
    } else if (res.alreadyFulfilled) {
      showToast('Already credited!');
    }
  };

  const openLeaderboard = async () => {
    const data = await fetchLeaderboard(10);
    setLbState(data);
    setModal('leaderboard');
  };

  const handleShare = async (dist = 0) => {
    const res = await shareFluxScore(dist, hud.sectorShort);
    if (res.method === 'clipboard') {
      showToast('Share link copied to clipboard!');
    }
  };

  const lowAmmo = hud.orbs <= 5;
  const reviveItem = catalog.items.find((i) => i.productId === 'revive_checkpoint') || { amount: 0.1 };
  const skinItem = catalog.items.find((i) => i.productId === 'golden_pi_orb') || { amount: 0.5 };

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden bg-[#050816] text-slate-100">
      {/* Fullscreen 60 FPS Hyperspace Tunnel Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        className="block w-full h-full touch-none cursor-crosshair"
        aria-label="Flux π Hyperspace Tunnel"
      />

      {/* Minimalist Gameplay HUD */}
      {screen === 'playing' && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-10 flex items-start justify-between gap-2 px-3 pt-3 max-w-xl mx-auto">
          {/* Top-Left: Energy Orbs (Health = Ammo) */}
          <div
            className={`hud-pill glass-panel rounded-2xl px-3 py-1.5 flex items-center gap-2 min-w-0 ${
              lowAmmo ? 'border-rose-500/80 shadow-[0_0_18px_rgba(244,63,94,0.5)] animate-pulse-fast' : 'animate-orb-pulse'
            }`}
          >
            <span
              className={`inline-block w-3 h-3 rounded-full shrink-0 ${
                activeSkin === 'golden'
                  ? 'bg-amber-300 shadow-[0_0_10px_#ffd166]'
                  : lowAmmo
                    ? 'bg-rose-400 shadow-[0_0_10px_#fb7185]'
                    : 'bg-cyan-300 shadow-[0_0_10px_#00f0ff]'
              }`}
            />
            <div className="leading-tight">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Orbs</div>
              <div className={`text-base font-black tabular-nums ${lowAmmo ? 'text-rose-400' : 'text-cyan-300'}`}>
                {hud.orbs}
              </div>
            </div>
          </div>

          {/* Top-Center: Distance (m) & Sector */}
          <div className="hud-pill glass-panel rounded-2xl px-3.5 py-1.5 text-center min-w-0 flex-1 max-w-[165px]">
            <div className="text-base font-black tracking-tight text-white tabular-nums truncate">
              {hud.distance}m
            </div>
            <div className="text-[10px] font-semibold text-cyan-300/90 truncate">
              {hud.sectorShort}
            </div>
          </div>

          {/* Top-Right: Streak Multiplier + Mute Toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hud-pill glass-panel rounded-2xl px-2.5 py-1.5 flex flex-col items-end">
              <div className="flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 text-fuchsia-400" />
                <span className="text-sm font-black text-fuchsia-300 tabular-nums">x{hud.multishot}</span>
              </div>
              <div className="w-11 h-1 rounded-full bg-slate-800 overflow-hidden mt-0.5">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-fuchsia-400 transition-all duration-150"
                  style={{ width: `${hud.multishot >= 5 ? 100 : (hud.streakProgress / 10) * 100}%` }}
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="pointer-events-auto glass-panel rounded-2xl p-2.5 text-cyan-200 active:scale-95 transition"
              aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {/* Sector Shift Banner */}
      {screen === 'playing' && hud.sectorBannerVisible && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-10 flex justify-center px-4">
          <div className="glass-panel rounded-full px-4 py-1.5 text-xs font-extrabold tracking-widest uppercase text-cyan-200 border-cyan-400/50">
            {hud.sectorName}
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
          <div className="glass-panel rounded-full px-4 py-2 text-xs font-bold text-amber-200 border-amber-400/50 max-w-[92%] truncate">
            {toast}
          </div>
        </div>
      )}

      {/* Title Screen */}
      {screen === 'title' && (
        <div className="fixed inset-0 z-20 flex flex-col items-center justify-between px-4 py-6 max-w-md mx-auto">
          {/* Top Bar */}
          <div className="w-full flex items-center justify-between gap-2">
            <div className="glass-panel rounded-full px-3 py-1.5 text-xs font-bold text-cyan-200 flex items-center gap-1.5 truncate max-w-[65%]">
              <User className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
              <span className="truncate">
                {piUser ? `@${piUser.username}` : guestMode ? 'Guest Pilot' : 'Pi Network'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleShare(bestDistance)}
                className="glass-panel rounded-full p-2 text-cyan-200 active:scale-95 transition"
                aria-label="Share Flux π"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="glass-panel rounded-full p-2 text-cyan-200 active:scale-95 transition"
                aria-label={muted ? 'Unmute' : 'Mute'}
              >
                {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Center Hero */}
          <div className="w-full flex flex-col items-center text-center my-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/30 text-[11px] font-bold tracking-widest uppercase text-cyan-300 mb-3">
              <Sparkles className="w-3.5 h-3.5" /> Synthwave Tunnel Runner
            </div>
            <h1 className="neon-title text-6xl font-black tracking-tight bg-gradient-to-r from-cyan-300 via-white to-fuchsia-400 bg-clip-text text-transparent">
              Flux π
            </h1>
            <p className="mt-2 text-xs text-slate-300 max-w-[280px] leading-relaxed">
              Tap anywhere to fire EMP Energy Orbs. Shatter holographic barriers, hit cyan crystals (+3 orbs), and chain 10-streaks up to 5× Multishot.
            </p>

            {bestDistance > 0 && (
              <div className="mt-3 glass-panel rounded-full px-3.5 py-1 text-xs font-bold text-amber-300 border-amber-400/35">
                Best Run: {bestDistance}m
              </div>
            )}

            <button
              type="button"
              onClick={handleStartPlay}
              className="mt-6 w-full max-w-[270px] py-3.5 px-6 rounded-2xl font-black text-base tracking-wide text-slate-950 bg-gradient-to-r from-cyan-300 via-cyan-400 to-fuchsia-400 shadow-[0_0_28px_rgba(0,240,255,0.45)] active:scale-95 transition flex items-center justify-center gap-2"
            >
              <Play className="w-5 h-5 fill-slate-950" /> PLAY NOW
            </button>

            <div className="mt-3 w-full max-w-[270px] flex flex-col gap-2">
              {!piUser && (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleConnectPi}
                  className="w-full py-2.5 px-4 rounded-xl font-bold text-xs text-amber-200 bg-gradient-to-r from-violet-600/45 to-amber-500/30 border border-amber-400/50 active:scale-95 transition flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {authBusy ? 'Connecting to Pi…' : isPiBrowserAvailable() ? 'Connect with Pi' : 'Connect with Pi / Play as Guest'}
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={openLeaderboard}
                  className="glass-panel py-2.5 px-3 rounded-xl font-bold text-xs text-cyan-100 active:scale-95 transition flex items-center justify-center gap-1.5"
                >
                  <Trophy className="w-4 h-4 text-amber-300" /> Leaderboard
                </button>
                <button
                  type="button"
                  onClick={() => setModal('skins')}
                  className="glass-panel py-2.5 px-3 rounded-xl font-bold text-xs text-cyan-100 active:scale-95 transition flex items-center justify-center gap-1.5"
                >
                  <Crown className="w-4 h-4 text-amber-300" /> Orb Skins
                </button>
              </div>
            </div>
          </div>

          <div className="text-[10px] text-slate-400 tracking-wide">
            25 Orbs • -1 Shot • +3 Crystal • -10 Crash • Sectors every 1,000m
          </div>
        </div>
      )}

      {/* Game Over Screen */}
      {screen === 'gameover' && (
        <div className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-sm rounded-3xl p-5 text-center border-fuchsia-500/40">
            <div className="text-xs font-extrabold uppercase tracking-widest text-rose-400">Energy Depleted</div>
            <h2 className="mt-1 text-3xl font-black text-white">RUN ENDED</h2>
            <div className="text-xs text-cyan-300 mt-0.5">{gameOverStats.sectorName}</div>

            <div className="grid grid-cols-2 gap-2.5 my-4">
              <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Distance</div>
                <div className="text-2xl font-black text-cyan-300 tabular-nums">{gameOverStats.distance}m</div>
              </div>
              <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Best</div>
                <div className="text-2xl font-black text-amber-300 tabular-nums">{bestDistance}m</div>
              </div>
            </div>

            <div className="flex justify-center gap-4 text-[11px] text-slate-300 mb-4">
              <span>Crystals: <strong className="text-cyan-300">{gameOverStats.crystalsHit}</strong></span>
              <span>Shattered: <strong className="text-fuchsia-300">{gameOverStats.barriersBroken}</strong></span>
            </div>

            <button
              type="button"
              onClick={handleRestart}
              className="w-full py-3 rounded-2xl font-black text-sm text-slate-950 bg-gradient-to-r from-cyan-300 to-fuchsia-400 active:scale-95 transition flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" /> INSTANT RESTART
            </button>

            <button
              type="button"
              disabled={payBusy || !catalog.paymentsConfigured}
              onClick={() => handleBuyItem('revive_checkpoint')}
              className="mt-2.5 w-full py-2.5 px-3 rounded-2xl font-extrabold text-xs text-amber-200 bg-amber-500/20 border border-amber-400/50 disabled:opacity-45 active:scale-95 transition flex items-center justify-center gap-1.5"
            >
              <Zap className="w-4 h-4 text-amber-300" />
              {catalog.paymentsConfigured
                ? `Revive at ${gameOverStats.checkpointDistance}m (+15 Orbs) • ${reviveItem.amount} π`
                : `Revive at Checkpoint (${reviveItem.amount} π • Mainnet Wallet Pending)`}
            </button>

            <div className="grid grid-cols-2 gap-2 mt-2.5">
              <button
                type="button"
                onClick={() => handleShare(gameOverStats.distance)}
                className="glass-panel py-2 rounded-xl text-xs font-bold text-cyan-200 active:scale-95 transition flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" /> Share
              </button>
              <button
                type="button"
                onClick={() => setScreen('title')}
                className="glass-panel py-2 rounded-xl text-xs font-bold text-slate-200 active:scale-95 transition"
              >
                Title Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leaderboard Modal */}
      {modal === 'leaderboard' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-sm rounded-3xl p-4 max-h-[82dvh] flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-black text-amber-300 flex items-center gap-1.5">
                <Trophy className="w-4 h-4" /> Hyperspace Leaderboard
              </h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-1.5 rounded-full bg-white/10 text-slate-200"
                aria-label="Close Leaderboard"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-[11px] text-slate-400 mb-2">
              Source: {lbState.source === 'supabase' ? 'Live Supabase Global Board' : 'Local Storage & Seeded Pilots'}
            </div>
            <div className="overflow-y-auto flex-1 space-y-1.5 pr-0.5">
              {lbState.entries.map((entry, idx) => (
                <div
                  key={entry.id || idx}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-black text-amber-300 w-5">#{idx + 1}</span>
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{entry.username}</div>
                      <div className="text-[10px] text-slate-400 truncate">{entry.sector}</div>
                    </div>
                  </div>
                  <span className="font-black text-cyan-300 tabular-nums shrink-0">{entry.distance}m</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Orb Skins Modal */}
      {modal === 'skins' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-sm rounded-3xl p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-black text-amber-300 flex items-center gap-1.5">
                <Crown className="w-4 h-4" /> EMP Orb Skins
              </h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                className="p-1.5 rounded-full bg-white/10 text-slate-200"
                aria-label="Close Skins"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-cyan-400/35">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-cyan-300 shadow-[0_0_16px_#00f0ff] shrink-0" />
                  <div>
                    <div className="text-xs font-extrabold text-white">Cyber Cyan EMP</div>
                    <div className="text-[10px] text-slate-400">Default synthwave plasma orb</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSkin('cyan')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                    activeSkin === 'cyan' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 text-slate-200'
                  }`}
                >
                  {activeSkin === 'cyan' ? 'Equipped' : 'Equip'}
                </button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-2xl bg-amber-500/10 border border-amber-400/45">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-full bg-gradient-to-br from-amber-200 to-amber-500 shadow-[0_0_16px_#ffd166] flex items-center justify-center text-slate-950 font-black text-xs shrink-0">
                    π
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-amber-200 truncate">Golden Pi Orb</div>
                    <div className="text-[10px] text-slate-300">Golden plasma trail &amp; shatter FX</div>
                  </div>
                </div>
                {goldenUnlocked ? (
                  <button
                    type="button"
                    onClick={() => setActiveSkin('golden')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 ${
                      activeSkin === 'golden' ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-amber-200'
                    }`}
                  >
                    {activeSkin === 'golden' ? 'Equipped' : 'Equip'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={payBusy || !catalog.paymentsConfigured}
                    onClick={() => handleBuyItem('golden_pi_orb')}
                    className="px-3 py-1.5 rounded-xl text-xs font-black bg-gradient-to-r from-amber-300 to-amber-500 text-slate-950 disabled:opacity-45 shrink-0"
                  >
                    {skinItem.amount} π
                  </button>
                )}
              </div>
            </div>

            {!catalog.paymentsConfigured && (
              <p className="mt-3 text-[11px] text-slate-400 leading-relaxed">
                Launch Mode active — Pi U2A purchases unlock automatically once your Mainnet App Wallet and server <code>PI_NETWORK_API_KEY</code> are configured in Vercel.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
