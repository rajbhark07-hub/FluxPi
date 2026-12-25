import { fluxAudio } from './audio.js';

// Safe CSS Color Helpers (never append hex alpha strings onto hsl/rgb)
export function hexToRgba(hex, alpha) {
  const clean = String(hex || '#ffffff').replace('#', '');
  const full = clean.length === 3
    ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
    : clean.slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  const a = Math.max(0, Math.min(1, Number(alpha)));
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

export function hsla(h, s, l, a) {
  const alpha = Math.max(0, Math.min(1, Number(a)));
  return `hsla(${Math.round(h)},${Math.round(s)}%,${Math.round(l)}%,${alpha.toFixed(3)})`;
}

export const SECTORS = [
  {
    index: 0,
    name: 'Sector 1: Midnight Grid',
    shortName: 'Midnight Grid',
    bgTop: '#050816',
    bgBottom: '#110c2e',
    grid: '#00f0ff',
    accent: '#ff2bd6',
    barrier: '#ff2bd6',
    barrierEdge: '#ff9ae9',
    crystal: '#00f6ff',
    crystalCore: '#e0ffff',
    horizon: '#351b75'
  },
  {
    index: 1,
    name: 'Sector 2: Solar Flare',
    shortName: 'Solar Flare',
    bgTop: '#140610',
    bgBottom: '#2b0d14',
    grid: '#ff9e1b',
    accent: '#ff3366',
    barrier: '#ff3b5c',
    barrierEdge: '#ffd166',
    crystal: '#00f5d4',
    crystalCore: '#e8fffb',
    horizon: '#7a1f24'
  },
  {
    index: 2,
    name: 'Sector 3: Quantum Void',
    shortName: 'Quantum Void',
    bgTop: '#08041a',
    bgBottom: '#180938',
    grid: '#b55cff',
    accent: '#00ffaa',
    barrier: '#00e5a0',
    barrierEdge: '#a6ffe3',
    crystal: '#48e5ff',
    crystalCore: '#ffffff',
    horizon: '#3e1478'
  }
];

const MAX_Z = 24;
const NEAR_Z = 0.45;
const START_ORBS = 25;
const CRYSTAL_BONUS = 3;
const BARRIER_PENALTY = 10;
const STREAK_PER_LEVEL = 10;
const MAX_MULTISHOT = 5;

export class FluxEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.width = 360;
    this.height = 640;
    this.focal = 360;
    this.running = false;
    this.mode = 'title'; // 'title' | 'playing' | 'gameover'
    this.rafId = null;
    this.lastTime = 0;

    this.skin = 'cyan'; // 'cyan' | 'golden'
    this.orbs = START_ORBS;
    this.distance = 0;
    this.checkpointDistance = 0;
    this.sectorIndex = 0;
    this.speed = 6.2;
    this.streak = 0;
    this.multishot = 1;
    this.crystalsHit = 0;
    this.barriersBroken = 0;

    this.shake = 0;
    this.glitchFlash = 0;
    this.sectorBannerTimer = 0;
    this.invulnTimer = 0;
    this.tunnelOffset = 0;
    this.time = 0;
    this.lastHudEmit = 0;

    this.projectiles = [];
    this.entities = [];
    this.shards = [];
    this.stars = [];
    this.nextSpawnZ = 8;

    this._initStars();
    this._onResize = () => this.resize();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', this._onResize);
    }
    this.resize();
    this._seedTitleTunnel();
    this._emitHud(true);
    this._startLoop();
  }

  _initStars() {
    this.stars = [];
    for (let i = 0; i < 42; i += 1) {
      this.stars.push({
        x: (Math.random() * 2 - 1) * 1.4,
        y: (Math.random() * 2 - 1) * 1.4,
        z: 1 + Math.random() * MAX_Z
      });
    }
  }

  _seedTitleTunnel() {
    this.entities = [];
    this.projectiles = [];
    this.shards = [];
    this.nextSpawnZ = 10;
    for (let z = 9; z <= MAX_Z; z += 5.5) {
      this._spawnCrystal(z);
    }
  }

  resize() {
    if (!this.canvas) return;
    const rect = typeof this.canvas.getBoundingClientRect === 'function'
      ? this.canvas.getBoundingClientRect()
      : { width: 360, height: 640 };
    const cssW = Math.max(280, Math.floor(rect.width || 360));
    const cssH = Math.max(360, Math.floor(rect.height || 640));
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    this.width = cssW;
    this.height = cssH;
    this.focal = Math.min(cssW, cssH) * 0.78;
    this.canvas.width = Math.floor(cssW * dpr);
    this.canvas.height = Math.floor(cssH * dpr);
    if (this.ctx && typeof this.ctx.setTransform === 'function') {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  setSkin(skin) {
    this.skin = skin === 'golden' ? 'golden' : 'cyan';
  }

  setMuted(muted) {
    fluxAudio.setMuted(muted);
  }

  getSector() {
    return SECTORS[this.sectorIndex % SECTORS.length];
  }

  start() {
    fluxAudio.unlock();
    this.mode = 'playing';
    this.orbs = START_ORBS;
    this.distance = 0;
    this.checkpointDistance = 0;
    this.sectorIndex = 0;
    this.speed = 6.4;
    this.streak = 0;
    this.multishot = 1;
    this.crystalsHit = 0;
    this.barriersBroken = 0;
    this.shake = 0;
    this.glitchFlash = 0;
    this.invulnTimer = 0.6;
    this.sectorBannerTimer = 2.0;
    this.projectiles = [];
    this.entities = [];
    this.shards = [];
    this.nextSpawnZ = 9;
    this._populateInitialWave();
    this._emitHud(true);
  }

  restart() {
    this.start();
  }

  reviveAtCheckpoint(bonusOrbs = 15) {
    fluxAudio.unlock();
    this.mode = 'playing';
    this.distance = this.checkpointDistance;
    this.orbs = Math.max(1, bonusOrbs);
    this.sectorIndex = Math.floor(this.distance / 1000) % SECTORS.length;
    this.speed = 6.4 + Math.min(6.0, Math.floor(this.distance / 1000) * 1.15);
    this.streak = 0;
    this.multishot = 1;
    this.shake = 0;
    this.glitchFlash = 0;
    this.invulnTimer = 1.6;
    this.sectorBannerTimer = 2.0;
    this.projectiles = [];
    this.entities = [];
    this.shards = [];
    this.nextSpawnZ = 10;
    this._populateInitialWave();
    fluxAudio.playSectorShift();
    this._emitHud(true);
  }

  _populateInitialWave() {
    for (let i = 0; i < 5; i += 1) {
      this._spawnWaveAt(10 + i * 3.8);
    }
    this.nextSpawnZ = 26;
  }

  handleTap(clientX, clientY) {
    if (this.mode !== 'playing') return false;
    if (this.orbs <= 0) return false;
    fluxAudio.unlock();

    const rect = typeof this.canvas.getBoundingClientRect === 'function'
      ? this.canvas.getBoundingClientRect()
      : { left: 0, top: 0, width: this.width, height: this.height };
    const localX = clientX - (rect.left || 0);
    const localY = clientY - (rect.top || 0);

    // Unproject tapped screen point to a 3D target plane at z = 11
    const aimZ = 11.5;
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const targetX = Math.max(-1.35, Math.min(1.35, ((localX - cx) * aimZ) / this.focal));
    const targetY = Math.max(-1.35, Math.min(1.35, ((localY - cy) * aimZ) / this.focal));

    this.orbs = Math.max(0, this.orbs - 1);

    const count = this.multishot;
    const flightTime = 0.52;
    const vz = aimZ / flightTime;

    for (let i = 0; i < count; i += 1) {
      const spreadOffset = count === 1 ? 0 : ((i / (count - 1)) - 0.5) * 0.24 * Math.min(count, 4);
      const startX = spreadOffset * 0.45;
      const startY = 0.42;
      const vx = (targetX + spreadOffset - startX) / flightTime;
      const vy = (targetY - startY) / flightTime - 0.5 * 0.55 * flightTime;

      this.projectiles.push({
        x: startX,
        y: startY,
        z: 0.6,
        vx,
        vy,
        vz,
        radius: this.skin === 'golden' ? 0.135 : 0.12,
        golden: this.skin === 'golden',
        trail: []
      });
    }

    fluxAudio.playShoot(count, this.skin === 'golden');
    this._emitHud(true);

    if (this.orbs === 0 && this.projectiles.length === 0) {
      this._triggerGameOver();
    }
    return true;
  }

  _spawnCrystal(z) {
    const x = (Math.random() * 2 - 1) * 0.68;
    const y = (Math.random() * 2 - 1) * 0.56;
    this.entities.push({
      kind: 'crystal',
      x,
      y,
      z,
      w: 0.28,
      h: 0.36,
      rot: Math.random() * Math.PI * 2,
      alive: true
    });
  }

  _spawnWaveAt(z) {
    // Always mix crystals generously so skilled players sustain & build streaks
    if (Math.random() < 0.62) {
      this._spawnCrystal(z - 1.4);
    }

    const roll = Math.random();
    if (roll < 0.42) {
      // Holographic Glass Wall (half-width or center pane)
      const lane = Math.floor(Math.random() * 3) - 1; // -1, 0, 1
      this.entities.push({
        kind: 'wall',
        x: lane * 0.46,
        y: 0,
        z,
        w: lane === 0 ? 0.96 : 0.78,
        h: 1.55,
        alive: true
      });
    } else if (roll < 0.72) {
      // Spinning Laser Gate
      const dir = Math.random() < 0.5 ? 1 : -1;
      const spinSpeed = (1.1 + this.sectorIndex * 0.35) * dir;
      this.entities.push({
        kind: 'spinner',
        x: 0,
        y: 0,
        z,
        w: 1.72,
        h: 0.28,
        angle: Math.random() * Math.PI,
        spinSpeed,
        alive: true
      });
    } else {
      // Moving Pillar
      const phase = Math.random() * Math.PI * 2;
      this.entities.push({
        kind: 'pillar',
        baseX: 0,
        x: 0,
        y: 0,
        z,
        w: 0.44,
        h: 1.78,
        amp: 0.62,
        freq: 1.65 + this.sectorIndex * 0.28,
        phase,
        alive: true
      });
    }
  }

  _spawnShards(x, y, z, colorHex, count = 14) {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 1.2 + Math.random() * 2.8;
      this.shards.push({
        x: x + (Math.random() - 0.5) * 0.25,
        y: y + (Math.random() - 0.5) * 0.25,
        z: Math.max(0.6, z + (Math.random() - 0.5) * 0.4),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.6,
        vz: (Math.random() - 0.2) * 3.2,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 11,
        size: 0.08 + Math.random() * 0.14,
        life: 1.0,
        color: colorHex
      });
    }
  }

  _hitEntity(ent, isPlayerCollision) {
    ent.alive = false;
    const sec = this.getSector();
    if (ent.kind === 'crystal') {
      this._spawnShards(ent.x, ent.y, ent.z, sec.crystal, 12);
      if (!isPlayerCollision) {
        this.orbs += CRYSTAL_BONUS;
        this.crystalsHit += 1;
        this.streak += 1;
        const targetMult = Math.min(MAX_MULTISHOT, 1 + Math.floor(this.streak / STREAK_PER_LEVEL));
        if (targetMult > this.multishot) {
          this.multishot = targetMult;
          fluxAudio.playMultishotUpgrade(this.multishot);
          if (this.callbacks.onToast) {
            this.callbacks.onToast(`MULTISHOT x${this.multishot} UNLOCKED!`);
          }
        } else {
          fluxAudio.playCrystalHit(this.streak, this.multishot);
        }
        this._emitHud(true);
      }
      return;
    }

    // Obstacle shattered
    const shardColor = this.skin === 'golden' && !isPlayerCollision ? '#ffd166' : sec.barrier;
    this._spawnShards(ent.x, ent.y, ent.z, shardColor, 18);

    if (isPlayerCollision) {
      if (this.invulnTimer > 0) return;
      this.orbs = Math.max(0, this.orbs - BARRIER_PENALTY);
      this.streak = 0;
      this.multishot = 1;
      this.shake = 1.0;
      this.glitchFlash = 1.0;
      fluxAudio.playBarrierCollide();
      this._emitHud(true);
      if (this.orbs <= 0) {
        this._triggerGameOver();
      }
    } else {
      this.barriersBroken += 1;
      this.shake = Math.max(this.shake, 0.25);
      fluxAudio.playBarrierShatter(this.multishot);
      this._emitHud(true);
    }
  }

  _triggerGameOver() {
    if (this.mode === 'gameover') return;
    this.mode = 'gameover';
    this.projectiles = [];
    fluxAudio.playGameOver();
    this._emitHud(true);
    if (this.callbacks.onGameOver) {
      this.callbacks.onGameOver({
        distance: Math.floor(this.distance),
        checkpointDistance: this.checkpointDistance,
        sectorName: this.getSector().name,
        crystalsHit: this.crystalsHit,
        barriersBroken: this.barriersBroken
      });
    }
  }

  _checkProjectileHit(proj, ent, prevZ) {
    const zMin = Math.min(prevZ, proj.z) - 0.65;
    const zMax = Math.max(prevZ, proj.z) + 0.65;
    if (ent.z < zMin || ent.z > zMax) return false;

    const pad = proj.radius + (ent.kind === 'crystal' ? 0.16 : 0.12);
    if (ent.kind === 'spinner') {
      const dx = proj.x - ent.x;
      const dy = proj.y - ent.y;
      const c = Math.cos(-ent.angle);
      const s = Math.sin(-ent.angle);
      const lx = dx * c - dy * s;
      const ly = dx * s + dy * c;
      return Math.abs(lx) <= ent.w * 0.5 + pad && Math.abs(ly) <= ent.h * 0.5 + pad;
    }

    return (
      Math.abs(proj.x - ent.x) <= ent.w * 0.5 + pad &&
      Math.abs(proj.y - ent.y) <= ent.h * 0.5 + pad
    );
  }

  step(dt) {
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.time += clampedDt;
    const moveSpeed = this.mode === 'playing' ? this.speed : 4.2;
    this.tunnelOffset = (this.tunnelOffset + moveSpeed * clampedDt) % 2.0;

    if (this.shake > 0) this.shake = Math.max(0, this.shake - clampedDt * 3.4);
    if (this.glitchFlash > 0) this.glitchFlash = Math.max(0, this.glitchFlash - clampedDt * 2.8);
    if (this.sectorBannerTimer > 0) this.sectorBannerTimer = Math.max(0, this.sectorBannerTimer - clampedDt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - clampedDt);

    // Ambient stars
    for (let i = 0; i < this.stars.length; i += 1) {
      const st = this.stars[i];
      st.z -= moveSpeed * 1.45 * clampedDt;
      if (st.z < 0.5) {
        st.z = MAX_Z;
        st.x = (Math.random() * 2 - 1) * 1.45;
        st.y = (Math.random() * 2 - 1) * 1.45;
      }
    }

    // Update shards
    for (let i = this.shards.length - 1; i >= 0; i -= 1) {
      const sh = this.shards[i];
      sh.x += sh.vx * clampedDt;
      sh.y += sh.vy * clampedDt;
      sh.vy += 4.2 * clampedDt;
      sh.z += (sh.vz - moveSpeed * 0.35) * clampedDt;
      sh.rot += sh.vrot * clampedDt;
      sh.life -= clampedDt * 1.25;
      if (sh.life <= 0 || sh.z < 0.25) {
        this.shards.splice(i, 1);
      }
    }

    if (this.mode !== 'playing') {
      // Gentle showcase scroll on title/gameover
      for (let i = this.entities.length - 1; i >= 0; i -= 1) {
        const e = this.entities[i];
        e.z -= moveSpeed * clampedDt;
        e.rot = (e.rot || 0) + clampedDt * 1.8;
        if (e.z < 0.5) {
          e.z = MAX_Z;
        }
      }
      return;
    }

    // Distance & Sector Progression (every 1,000 meters)
    const metersPerSec = moveSpeed * 7.8;
    this.distance += metersPerSec * clampedDt;
    const newCheckpoint = Math.floor(this.distance / 1000) * 1000;
    if (newCheckpoint > this.checkpointDistance) {
      this.checkpointDistance = newCheckpoint;
      this.sectorIndex = Math.floor(this.distance / 1000) % SECTORS.length;
      this.speed = Math.min(13.2, 6.4 + Math.floor(this.distance / 1000) * 1.15);
      this.sectorBannerTimer = 2.6;
      fluxAudio.playSectorShift();
      if (this.callbacks.onToast) {
        this.callbacks.onToast(`CHECKPOINT ${newCheckpoint}m — ${this.getSector().name}`);
      }
    }

    // Spawn ahead
    this.nextSpawnZ -= moveSpeed * clampedDt;
    if (this.nextSpawnZ <= MAX_Z) {
      this._spawnWaveAt(MAX_Z + 1.5);
      const spacing = Math.max(2.7, 4.1 - Math.floor(this.distance / 1000) * 0.28);
      this.nextSpawnZ = MAX_Z + spacing;
    }

    // Update entities
    for (let i = this.entities.length - 1; i >= 0; i -= 1) {
      const ent = this.entities[i];
      if (!ent.alive) {
        this.entities.splice(i, 1);
        continue;
      }
      ent.z -= moveSpeed * clampedDt;
      if (ent.kind === 'crystal') {
        ent.rot += clampedDt * 2.4;
      } else if (ent.kind === 'spinner') {
        ent.angle += ent.spinSpeed * clampedDt;
      } else if (ent.kind === 'pillar') {
        ent.x = ent.baseX + Math.sin(this.time * ent.freq + ent.phase) * ent.amp;
      }

      // Check player collision / crystal miss at camera plane
      if (ent.z <= 0.72) {
        if (ent.kind === 'crystal') {
          if (ent.z <= 0.28) {
            ent.alive = false;
            if (this.streak > 0 || this.multishot > 1) {
              this.streak = 0;
              this.multishot = 1;
              this._emitHud(true);
            }
          }
        } else {
          // Check if obstacle overlaps player's central corridor (camera at x=0, y=0)
          let collides = false;
          if (ent.kind === 'spinner') {
            collides = true;
          } else {
            collides = Math.abs(ent.x) <= ent.w * 0.5 + 0.28;
          }
          if (collides) {
            this._hitEntity(ent, true);
          } else if (ent.z <= 0.25) {
            ent.alive = false;
          }
        }
      }

      if (!ent.alive) {
        this.entities.splice(i, 1);
      }
    }

    // Update projectiles & detect hits
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      const prevZ = p.z;
      p.trail.push({ x: p.x, y: p.y, z: p.z });
      if (p.trail.length > 6) p.trail.shift();

      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.vy += 0.55 * clampedDt;
      p.z += p.vz * clampedDt;

      let hit = false;
      for (let j = 0; j < this.entities.length; j += 1) {
        const ent = this.entities[j];
        if (!ent.alive) continue;
        if (this._checkProjectileHit(p, ent, prevZ)) {
          this._hitEntity(ent, false);
          hit = true;
          break;
        }
      }

      if (hit || p.z > MAX_Z + 2 || Math.abs(p.x) > 2.4 || Math.abs(p.y) > 2.4) {
        this.projectiles.splice(i, 1);
      }
    }

    // If out of ammo and no orbs left in flight to score a crystal refill -> Game Over
    if (this.orbs <= 0 && this.projectiles.length === 0) {
      this._triggerGameOver();
    }

    if (this.time - this.lastHudEmit >= 0.08) {
      this._emitHud(false);
    }
  }

  _emitHud(force) {
    if (!force && !this.callbacks.onHudUpdate) return;
    this.lastHudEmit = this.time;
    if (this.callbacks.onHudUpdate) {
      this.callbacks.onHudUpdate({
        mode: this.mode,
        orbs: this.orbs,
        distance: Math.floor(this.distance),
        checkpointDistance: this.checkpointDistance,
        streak: this.streak,
        streakProgress: this.streak % STREAK_PER_LEVEL,
        multishot: this.multishot,
        sectorIndex: this.sectorIndex,
        sectorName: this.getSector().name,
        sectorShort: this.getSector().shortName,
        sectorBannerVisible: this.sectorBannerTimer > 0
      });
    }
  }

  _project(x, y, z) {
    const safeZ = Math.max(NEAR_Z, z);
    const scale = this.focal / safeZ;
    return {
      sx: this.width * 0.5 + x * scale,
      sy: this.height * 0.5 + y * scale,
      scale
    };
  }

  render() {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.width;
    const h = this.height;
    const sec = this.getSector();

    ctx.save();
    if (this.shake > 0.01) {
      const amp = this.shake * 10;
      ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }

    // 1. Background gradient
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, sec.bgTop);
    bg.addColorStop(1, sec.bgBottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2. Vanishing Horizon Glow
    const cx = w * 0.5;
    const cy = h * 0.5;
    const horizonGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.min(w, h) * 0.52);
    horizonGrad.addColorStop(0, hexToRgba(sec.grid, 0.34));
    horizonGrad.addColorStop(0.45, hexToRgba(sec.horizon, 0.24));
    horizonGrad.addColorStop(1, hexToRgba(sec.bgTop, 0));
    ctx.fillStyle = horizonGrad;
    ctx.fillRect(0, 0, w, h);

    // 3. Hyperspace Tunnel Perspective Grid & Corner Rails
    const corners = [[-1.08, -1.08], [1.08, -1.08], [1.08, 1.08], [-1.08, 1.08]];
    ctx.lineWidth = 1.2;
    for (let c = 0; c < corners.length; c += 1) {
      const near = this._project(corners[c][0], corners[c][1], 0.8);
      const far = this._project(corners[c][0], corners[c][1], MAX_Z);
      ctx.strokeStyle = hexToRgba(sec.grid, 0.42);
      ctx.beginPath();
      ctx.moveTo(near.sx, near.sy);
      ctx.lineTo(far.sx, far.sy);
      ctx.stroke();
    }

    // Longitudinal floor & ceiling guide lines
    for (let gx = -0.54; gx <= 0.55; gx += 0.54) {
      const nBot = this._project(gx, 1.08, 0.8);
      const fBot = this._project(gx, 1.08, MAX_Z);
      ctx.strokeStyle = hexToRgba(sec.grid, 0.22);
      ctx.beginPath();
      ctx.moveTo(nBot.sx, nBot.sy);
      ctx.lineTo(fBot.sx, fBot.sy);
      ctx.stroke();

      const nTop = this._project(gx, -1.08, 0.8);
      const fTop = this._project(gx, -1.08, MAX_Z);
      ctx.beginPath();
      ctx.moveTo(nTop.sx, nTop.sy);
      ctx.lineTo(fTop.sx, fTop.sy);
      ctx.stroke();
    }

    // Scrolling rectangular depth rings
    for (let rz = MAX_Z - this.tunnelOffset; rz >= 0.85; rz -= 2.0) {
      const alpha = Math.max(0.06, Math.min(0.65, 1 - rz / MAX_Z));
      const p0 = this._project(-1.08, -1.08, rz);
      const p1 = this._project(1.08, -1.08, rz);
      const p2 = this._project(1.08, 1.08, rz);
      const p3 = this._project(-1.08, 1.08, rz);
      ctx.strokeStyle = hexToRgba(sec.grid, alpha * 0.55);
      ctx.lineWidth = Math.max(0.8, (1 - rz / MAX_Z) * 2.1);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.lineTo(p3.sx, p3.sy);
      ctx.closePath();
      ctx.stroke();
    }

    // 4. Speed Stars
    for (let i = 0; i < this.stars.length; i += 1) {
      const st = this.stars[i];
      const p = this._project(st.x, st.y, st.z);
      const a = Math.max(0.08, 1 - st.z / MAX_Z);
      ctx.fillStyle = hexToRgba('#ffffff', a * 0.75);
      const sz = Math.max(1, (1 - st.z / MAX_Z) * 2.8);
      ctx.fillRect(p.sx, p.sy, sz, sz);
    }

    // 5. Sort entities + shards + projectiles back-to-front by Z
    const drawables = [];
    for (let i = 0; i < this.entities.length; i += 1) {
      if (this.entities[i].alive) drawables.push({ type: 'entity', z: this.entities[i].z, obj: this.entities[i] });
    }
    for (let i = 0; i < this.shards.length; i += 1) {
      drawables.push({ type: 'shard', z: this.shards[i].z, obj: this.shards[i] });
    }
    for (let i = 0; i < this.projectiles.length; i += 1) {
      drawables.push({ type: 'proj', z: this.projectiles[i].z, obj: this.projectiles[i] });
    }
    drawables.sort((a, b) => b.z - a.z);

    for (let i = 0; i < drawables.length; i += 1) {
      const d = drawables[i];
      if (d.type === 'entity') this._drawEntity(d.obj, sec);
      else if (d.type === 'shard') this._drawShard(d.obj);
      else this._drawProjectile(d.obj, sec);
    }

    // 6. Red Glitch Flash on Barrier Impact
    if (this.glitchFlash > 0.01) {
      ctx.fillStyle = hexToRgba('#ff1e4d', this.glitchFlash * 0.36);
      ctx.fillRect(0, 0, w, h);
      const sliceY = ((this.time * 420) % h);
      ctx.fillStyle = hexToRgba('#00f0ff', this.glitchFlash * 0.25);
      ctx.fillRect(0, sliceY, w, 12);
    }

    ctx.restore();
  }

  _drawEntity(ent, sec) {
    const ctx = this.ctx;
    const p = this._project(ent.x, ent.y, ent.z);
    const depthAlpha = Math.max(0.14, Math.min(1, 1.12 - ent.z / MAX_Z));

    if (ent.kind === 'crystal') {
      const rw = ent.w * p.scale * 0.6;
      const rh = ent.h * p.scale * 0.72;
      ctx.save();
      ctx.translate(p.sx, p.sy);
      ctx.rotate(Math.sin(ent.rot) * 0.24);

      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, Math.max(4, rh * 1.35));
      g.addColorStop(0, hexToRgba(sec.crystalCore, depthAlpha));
      g.addColorStop(0.45, hexToRgba(sec.crystal, depthAlpha * 0.82));
      g.addColorStop(1, hexToRgba(sec.crystal, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(4, rh * 1.35), 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -rh);
      ctx.lineTo(rw, 0);
      ctx.lineTo(0, rh);
      ctx.lineTo(-rw, 0);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(sec.crystal, depthAlpha * 0.78);
      ctx.fill();
      ctx.strokeStyle = hexToRgba('#ffffff', depthAlpha * 0.92);
      ctx.lineWidth = Math.max(1, p.scale * 0.015);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (ent.kind === 'spinner') {
      const bw = ent.w * p.scale;
      const bh = ent.h * p.scale;
      ctx.save();
      ctx.translate(p.sx, p.sy);
      ctx.rotate(ent.angle);

      ctx.fillStyle = hexToRgba(sec.barrier, depthAlpha * 0.48);
      ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
      ctx.strokeStyle = hexToRgba(sec.barrierEdge, depthAlpha * 0.95);
      ctx.lineWidth = Math.max(1.2, p.scale * 0.02);
      ctx.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);

      // Center core hub
      const hubR = Math.max(3, bh * 0.65);
      ctx.beginPath();
      ctx.arc(0, 0, hubR, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba('#ffffff', depthAlpha * 0.85);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Wall or Moving Pillar (translucent holographic glass pane)
    const bw = ent.w * p.scale;
    const bh = ent.h * p.scale;
    const left = p.sx - bw * 0.5;
    const top = p.sy - bh * 0.5;

    const grad = ctx.createLinearGradient(left, top, left + bw, top + bh);
    grad.addColorStop(0, hexToRgba(sec.barrierEdge, depthAlpha * 0.42));
    grad.addColorStop(0.5, hexToRgba(sec.barrier, depthAlpha * 0.34));
    grad.addColorStop(1, hexToRgba(sec.barrier, depthAlpha * 0.56));
    ctx.fillStyle = grad;
    ctx.fillRect(left, top, bw, bh);

    // Holographic glass refraction diagonal
    ctx.strokeStyle = hexToRgba('#ffffff', depthAlpha * 0.35);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left + bw * 0.15, top);
    ctx.lineTo(left, top + bh * 0.25);
    ctx.moveTo(left + bw * 0.75, top);
    ctx.lineTo(left + bw * 0.2, top + bh);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(sec.barrierEdge, depthAlpha * 0.95);
    ctx.lineWidth = Math.max(1.2, p.scale * 0.02);
    ctx.strokeRect(left, top, bw, bh);
  }

  _drawShard(sh) {
    const ctx = this.ctx;
    const p = this._project(sh.x, sh.y, sh.z);
    const sz = Math.max(2, sh.size * p.scale);
    ctx.save();
    ctx.translate(p.sx, p.sy);
    ctx.rotate(sh.rot);
    ctx.beginPath();
    ctx.moveTo(0, -sz);
    ctx.lineTo(sz * 0.85, sz * 0.65);
    ctx.lineTo(-sz * 0.75, sz * 0.45);
    ctx.closePath();
    ctx.fillStyle = hexToRgba(sh.color, sh.life * 0.82);
    ctx.fill();
    ctx.strokeStyle = hexToRgba('#ffffff', sh.life * 0.75);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  _drawProjectile(proj, sec) {
    const ctx = this.ctx;
    const coreColor = proj.golden ? '#fff5c2' : '#e6ffff';
    const glowColor = proj.golden ? '#ffd166' : sec.grid;

    // Motion trail
    for (let i = 0; i < proj.trail.length; i += 1) {
      const tr = proj.trail[i];
      const tp = this._project(tr.x, tr.y, tr.z);
      const frac = (i + 1) / (proj.trail.length + 1);
      const r = Math.max(1.5, proj.radius * tp.scale * frac * 0.85);
      ctx.beginPath();
      ctx.arc(tp.sx, tp.sy, r, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(glowColor, frac * 0.42);
      ctx.fill();
    }

    const p = this._project(proj.x, proj.y, proj.z);
    const r = Math.max(3, proj.radius * p.scale);
    const g = ctx.createRadialGradient(p.sx, p.sy, 1, p.sx, p.sy, r * 2.1);
    g.addColorStop(0, coreColor);
    g.addColorStop(0.45, hexToRgba(glowColor, 0.92));
    g.addColorStop(1, hexToRgba(glowColor, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Crisp orb core
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = coreColor;
    ctx.fill();

    // Subtle Golden π gleam ring
    if (proj.golden) {
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r * 1.15, 0, Math.PI * 2);
      ctx.strokeStyle = hsla(45, 100, 74, 0.85);
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  _startLoop() {
    if (this.running) return;
    this.running = true;
    this.lastTime = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const tick = (now) => {
      if (!this.running) return;
      const dt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      this.step(dt);
      this.render();
      if (typeof requestAnimationFrame === 'function') {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(tick);
    }
  }

  destroy() {
    this.running = false;
    if (this.rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this._onResize);
    }
  }
}

export default FluxEngine;
