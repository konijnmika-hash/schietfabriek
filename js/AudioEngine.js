// Procedural Web Audio API Sound Engine for Schietfabriek
// Zero external MP3 dependencies — crisp gunshots, reloads, zombies, ambience & UI SFX

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.volume = 0.72;
    this.noiseBuffer = null;
    this.ambienceNode = null;
  }

  ensureReady() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);
      this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val)));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 1.5;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  startAmbience() {
    if (!this.ensureReady() || this.ambienceNode) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.055;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();
    this.ambienceNode = { src, gain };
  }

  stopAmbience() {
    if (this.ambienceNode) {
      try { this.ambienceNode.src.stop(); } catch {}
      this.ambienceNode = null;
    }
  }

  playGunshot(weapon, distance = 0) {
    if (!this.ensureReady()) return;
    const atten = Math.max(0.06, 1 / (1 + distance * 0.065));
    const t = this.ctx.currentTime;
    const a = weapon?.audio || { baseFreq: 140, crackFreq: 1400, decay: 0.2, punch: 0.9, pitch: 1.0 };
    const jitter = 0.96 + Math.random() * 0.08;

    // 1. Sub-bass punch thump
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(a.baseFreq * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + Math.min(0.16, a.decay * 0.7));
    oscGain.gain.setValueAtTime(0.42 * a.punch * atten, t);
    oscGain.gain.exponentialRampToValueAtTime(0.001, t + a.decay);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + a.decay + 0.02);

    // 2. Ballistic crack & blast noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const distCutoff = Math.max(450, a.crackFreq / (1 + distance * 0.03));
    filter.frequency.setValueAtTime(distCutoff * jitter, t);
    filter.frequency.exponentialRampToValueAtTime(260, t + a.decay);
    filter.Q.value = weapon?.model?.suppressor ? 2.4 : 0.75;

    const nGain = this.ctx.createGain();
    const blastVol = (weapon?.model?.suppressor ? 0.25 : 0.52) * a.punch * atten;
    nGain.gain.setValueAtTime(blastVol, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + a.decay * 1.15);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(t);
    noise.stop(t + a.decay * 1.2 + 0.02);

    // 3. Mechanical bolt/action click (close range)
    if (distance < 6) {
      const click = this.ctx.createOscillator();
      const cGain = this.ctx.createGain();
      click.type = 'square';
      click.frequency.setValueAtTime(2200 * a.pitch, t + 0.02);
      click.frequency.exponentialRampToValueAtTime(700, t + 0.055);
      cGain.gain.setValueAtTime(0.06 * atten, t + 0.02);
      cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      click.connect(cGain);
      cGain.connect(this.masterGain);
      click.start(t + 0.02);
      click.stop(t + 0.065);
    }
  }

  playDryFire() {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1750, t);
    osc.frequency.exponentialRampToValueAtTime(480, t + 0.035);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.045);
  }

  playReload(durationMs = 2000) {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    const dur = durationMs / 1000;
    const steps = [
      { offset: 0.08, freq: 950, end: 360, dur: 0.07, vol: 0.14 },       // Mag release
      { offset: dur * 0.58, freq: 520, end: 1180, dur: 0.08, vol: 0.18 }, // Mag seat
      { offset: dur * 0.84, freq: 1450, end: 680, dur: 0.09, vol: 0.16 }, // Bolt / slide rack
    ];
    for (const s of steps) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(s.freq, t + s.offset);
      osc.frequency.exponentialRampToValueAtTime(s.end, t + s.offset + s.dur);
      g.gain.setValueAtTime(s.vol, t + s.offset);
      g.gain.exponentialRampToValueAtTime(0.001, t + s.offset + s.dur);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + s.offset);
      osc.stop(t + s.offset + s.dur + 0.01);
    }
  }

  playHitmarker(headshot = false, killed = false) {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 1950 : 980, t);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 1280 : 420, t + (headshot ? 0.085 : 0.05));
    g.gain.setValueAtTime(headshot ? 0.24 : 0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (headshot ? 0.09 : 0.055));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.1);

    if (killed) {
      const osc2 = this.ctx.createOscillator();
      const g2 = this.ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(headshot ? 2600 : 1420, t + 0.03);
      g2.gain.setValueAtTime(0.14, t + 0.03);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc2.connect(g2);
      g2.connect(this.masterGain);
      osc2.start(t + 0.03);
      osc2.stop(t + 0.15);
    }
  }

  playZombieVocal(kind = 'groan', distance = 8, zombieType = 'walker') {
    if (!this.ensureReady() || distance > 34) return;
    const atten = Math.max(0.04, 1 / (1 + distance * 0.12));
    const t = this.ctx.currentTime;
    const pitchBase = zombieType === 'brute' ? 0.62 : zombieType === 'runner' ? 1.38 : 0.92;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    const dur = kind === 'attack' ? 0.36 : kind === 'death' ? 0.55 : 0.7;
    const startF = (kind === 'attack' ? 175 : 115) * pitchBase * (0.9 + Math.random() * 0.2);
    const endF = (kind === 'death' ? 48 : 78) * pitchBase;
    osc.frequency.setValueAtTime(startF, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, endF), t + dur);

    lfo.frequency.value = kind === 'attack' ? 28 : 16;
    lfoGain.gain.value = 18;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.value = kind === 'attack' ? 680 : 420;
    filter.Q.value = 2.2;

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime((kind === 'attack' ? 0.28 : 0.16) * atten, t + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.02);
    lfo.stop(t + dur + 0.02);
  }

  playPlayerHurt() {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.22);
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  playFootstep(sprint = false) {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = sprint ? 480 : 340;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sprint ? 0.095 : 0.055, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    noise.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    noise.start(t);
    noise.stop(t + 0.08);
  }

  playWaveStart() {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    // Industrial factory horn
    [110, 164.8].forEach((freq) => {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.linearRampToValueAtTime(freq * 0.94, t + 1.4);
      filter.type = 'lowpass';
      filter.frequency.value = 540;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.22);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.55);
    });
  }

  playWaveClear() {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t + idx * 0.09);
      g.gain.setValueAtTime(0.14, t + idx * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.09 + 0.45);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + idx * 0.09);
      osc.stop(t + idx * 0.09 + 0.48);
    });
  }

  playUiClick() {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.04);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  playCrateTick() {
    if (!this.ensureReady()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, t);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.035);
  }
}

export const audio = new AudioEngine();
