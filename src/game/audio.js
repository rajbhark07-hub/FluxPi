// Procedural Web Audio API Synthwave Sound Synthesizer for Flux π

const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

class FluxAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  isMuted() {
    return this.muted;
  }

  ensureContext() {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const sr = this.ctx.sampleRate || 44100;
        const len = Math.floor(sr * 0.25);
        const buf = this.ctx.createBuffer(1, len, sr);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i += 1) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
        }
        this.noiseBuffer = buf;
      }
      return this.ctx;
    } catch (_) {
      return null;
    }
  }

  unlock() {
    this.ensureContext();
  }

  playTone(freq, duration, type = 'sine', volume = 0.08, endFreq = null, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, freq), start);
      if (endFreq && endFreq > 40) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    } catch (_) {}
  }

  playShoot(multishot = 1, isGolden = false) {
    const base = isGolden ? 620 : 480;
    const boost = (multishot - 1) * 45;
    this.playTone(base + boost, 0.09, 'triangle', 0.065, 190 + boost * 0.4);
    if (isGolden) {
      this.playTone(1240 + boost, 0.07, 'sine', 0.035, 880, 0.01);
    }
  }

  playCrystalHit(streak = 1, multiplier = 1) {
    const idx = Math.min(PENTATONIC_HZ.length - 1, (streak - 1) % PENTATONIC_HZ.length);
    const octaveScale = 1 + (multiplier - 1) * 0.14;
    const freq = PENTATONIC_HZ[idx] * octaveScale;
    this.playTone(freq, 0.16, 'sine', 0.09, freq * 1.03);
    this.playTone(freq * 1.5, 0.18, 'triangle', 0.05, freq * 1.52, 0.025);
  }

  playBarrierShatter(multiplier = 1) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1600 + multiplier * 260, now);
        filter.Q.setValueAtTime(1.4, now);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);
      }
      const shimmerBase = 920 + (multiplier - 1) * 140;
      this.playTone(shimmerBase, 0.11, 'sawtooth', 0.045, shimmerBase * 0.55);
      this.playTone(shimmerBase * 1.45, 0.13, 'triangle', 0.04, shimmerBase * 1.9, 0.02);
      this.playTone(165, 0.12, 'sine', 0.07, 65);
    } catch (_) {}
  }

  playBarrierCollide() {
    this.playTone(145, 0.28, 'sawtooth', 0.13, 42);
    this.playTone(95, 0.24, 'square', 0.08, 45, 0.03);
  }

  playMultishotUpgrade(level = 2) {
    const base = 440 + (level - 2) * 80;
    [1, 1.25, 1.5, 2].forEach((ratio, i) => {
      this.playTone(base * ratio, 0.16, 'triangle', 0.08, base * ratio * 1.02, i * 0.055);
    });
  }

  playSectorShift() {
    [330, 440, 659.25, 880].forEach((f, i) => {
      this.playTone(f, 0.28, 'sine', 0.07, f * 1.06, i * 0.07);
    });
  }

  playGameOver() {
    [392, 329.63, 261.63, 196].forEach((f, i) => {
      this.playTone(f, 0.24, 'sawtooth', 0.065, f * 0.85, i * 0.09);
    });
  }
}

export const fluxAudio = new FluxAudio();
export default FluxAudio;
