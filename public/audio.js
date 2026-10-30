let ctx = null;
let master = null;
let noiseBuf = null;
let engine = null;
let loops = null;
let muted = false;

const MASTER_VOL = 0.9;
const MUSIC_DIR = 'assets/music/';
const MUSIC_VOL = 0.4;

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  master = ctx.createGain();
  master.gain.value = muted ? 0 : MASTER_VOL;
  master.connect(comp);
  comp.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : MASTER_VOL;
  if (music.el) music.el.muted = muted;
  return muted;
}

const now = () => ctx.currentTime;

function envGain(peak, attack, decay, start = now()) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
  g.connect(master);
  return g;
}

function noiseBurst({ type = 'lowpass', freq = 1000, freqEnd, q = 1, peak = 0.5, attack = 0.004, decay = 0.2, start = now() }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, start);
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, start + attack + decay);
  src.connect(f);
  f.connect(envGain(peak, attack, decay, start));
  src.start(start, Math.random() * 1.5);
  src.stop(start + attack + decay + 0.05);
}

function tone({ type = 'sine', freq = 440, freqEnd, peak = 0.3, attack = 0.003, decay = 0.2, start = now() }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, start + attack + decay);
  o.connect(envGain(peak, attack, decay, start));
  o.start(start);
  o.stop(start + attack + decay + 0.05);
}

function ring(partials, peak, decay, start = now()) {
  for (const [f, a] of partials) tone({ type: 'triangle', freq: f * (0.98 + Math.random() * 0.04), peak: peak * a, decay, start });
}

function loopNoise(type, freq, q) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  src.start();
  return { src, filter, gain };
}

function sirenLoop() {
  const src = ctx.createOscillator();
  src.type = 'square';
  src.frequency.value = 950;
  const extra = ctx.createOscillator();
  extra.frequency.value = 0.8;
  const depth = ctx.createGain();
  depth.gain.value = 300;
  extra.connect(depth);
  depth.connect(src.frequency);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2200;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  src.start();
  extra.start();
  return { src, extra, filter, gain };
}

export function setSiren(vol) {
  if (!loops) return;
  loops.siren.gain.gain.setTargetAtTime(vol * 0.06, now(), 0.15);
}

export function startEngine() {
  if (!ctx || engine) return;
  const out = ctx.createGain();
  out.gain.value = 0;
  const am = ctx.createGain();
  am.gain.value = 0.7;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 3;
  filter.frequency.value = 900;
  const oscs = [
    ['sawtooth', 1, 0],
    ['sawtooth', 1, 9],
    ['square', 0.5, 0],
    ['sawtooth', 2, -6],
  ].map(([type, mul, detune]) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.detune.value = detune;
    o.connect(filter);
    o.start();
    return { o, mul };
  });
  const lfo = ctx.createOscillator();
  lfo.type = 'square';
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.3;
  lfo.connect(lfoDepth);
  lfoDepth.connect(am.gain);
  lfo.start();
  filter.connect(am);
  am.connect(out);
  out.connect(master);
  engine = { oscs, lfo, filter, out };
  loops = {
    wind: loopNoise('highpass', 1400, 0.7),
    screech: loopNoise('bandpass', 2800, 9),
    rumble: loopNoise('lowpass', 260, 1),
    siren: sirenLoop(),
  };
}

export function stopEngine() {
  if (!engine) return;
  for (const { o } of engine.oscs) o.stop();
  engine.lfo.stop();
  engine.out.disconnect();
  for (const l of Object.values(loops)) {
    l.src.stop();
    l.extra?.stop();
    l.gain.disconnect();
  }
  engine = null;
  loops = null;
}

export function setEngine({ ratio, riding, throttle, braking, offroad, drafting }) {
  if (!engine) return;
  const t = now();
  const f = 58 + ratio * 240 + (throttle ? 18 : 0);
  for (const { o, mul } of engine.oscs) o.frequency.setTargetAtTime(f * mul, t, 0.06);
  engine.lfo.frequency.setTargetAtTime(f / 3, t, 0.06);
  engine.filter.frequency.setTargetAtTime(700 + ratio * 2000 + (throttle ? 900 : 0), t, 0.08);
  const vol = riding ? 0.045 + ratio * 0.04 + (throttle ? 0.03 : 0) : 0.012;
  engine.out.gain.setTargetAtTime(vol, t, 0.08);
  loops.wind.gain.gain.setTargetAtTime(riding ? ratio * ratio * 0.12 + (drafting ? 0.1 : 0) : 0, t, 0.2);
  loops.screech.gain.gain.setTargetAtTime(braking && riding && ratio > 0.15 ? 0.1 + ratio * 0.16 : 0, t, 0.04);
  loops.screech.filter.frequency.setTargetAtTime(2400 + Math.random() * 900, t, 0.03);
  loops.rumble.gain.gain.setTargetAtTime(offroad && riding ? 0.25 + ratio * 0.5 : 0, t, 0.05);
}

const SWING = {
  none: { freq: 700, freqEnd: 2600, decay: 0.12, peak: 0.35 },
  club: { freq: 350, freqEnd: 1500, decay: 0.2, peak: 0.5 },
  crowbar: { freq: 400, freqEnd: 1900, decay: 0.2, peak: 0.5 },
  chain: { freq: 600, freqEnd: 2200, decay: 0.24, peak: 0.45 },
  hammer: { freq: 220, freqEnd: 1100, decay: 0.26, peak: 0.6 },
};

function swing(weapon = 'none', vol = 1) {
  if (!ctx) return;
  const s = SWING[weapon] || SWING.none;
  noiseBurst({ type: 'bandpass', q: 2.5, freq: s.freq, freqEnd: s.freqEnd, attack: s.decay * 0.6, decay: s.decay * 0.5, peak: s.peak * vol });
  if (weapon === 'chain') {
    const t = now();
    for (let i = 0; i < 4; i++) ring([[2900 + Math.random() * 900, 1]], 0.06 * vol, 0.05, t + 0.03 + i * 0.035);
  }
}

function impact(weapon = 'none', vol = 1) {
  if (!ctx) return;
  const t = now();
  tone({ freq: 170, freqEnd: 45, peak: 0.7 * vol, decay: 0.16, start: t });
  noiseBurst({ type: 'lowpass', freq: 1800, freqEnd: 300, peak: 0.6 * vol, decay: 0.12, start: t });
  if (weapon === 'club') {
    noiseBurst({ type: 'highpass', freq: 1800, peak: 0.5 * vol, decay: 0.05, start: t });
    tone({ type: 'square', freq: 220, freqEnd: 90, peak: 0.12 * vol, decay: 0.08, start: t });
  } else if (weapon === 'crowbar') {
    noiseBurst({ type: 'highpass', freq: 2500, peak: 0.4 * vol, decay: 0.04, start: t });
    ring([[880, 1], [1335, 0.7], [2140, 0.5], [3120, 0.3]], 0.12 * vol, 0.45, t);
  } else if (weapon === 'hammer') {
    tone({ freq: 95, freqEnd: 30, peak: 0.9 * vol, decay: 0.3, start: t });
    ring([[620, 1], [930, 0.6], [1480, 0.4]], 0.14 * vol, 0.35, t);
  } else if (weapon === 'chain') {
    noiseBurst({ type: 'highpass', freq: 3000, peak: 0.45 * vol, decay: 0.08, start: t });
    for (let i = 0; i < 6; i++) ring([[2400 + Math.random() * 2200, 1], [5200, 0.3]], 0.07 * vol, 0.09, t + i * 0.028);
  }
}

function crash(vol = 1) {
  if (!ctx) return;
  const t = now();
  tone({ freq: 110, freqEnd: 30, peak: 0.9 * vol, decay: 0.35, start: t });
  noiseBurst({ type: 'lowpass', freq: 2500, freqEnd: 200, peak: 0.9 * vol, decay: 0.9, start: t });
  noiseBurst({ type: 'bandpass', q: 3, freq: 3200, freqEnd: 1200, peak: 0.35 * vol, attack: 0.05, decay: 1.3, start: t + 0.05 });
  for (let i = 0; i < 5; i++) ring([[1800 + Math.random() * 3000, 1]], 0.08 * vol, 0.12, t + 0.06 + Math.random() * 0.4);
  noiseBurst({ type: 'lowpass', freq: 900, peak: 0.5 * vol, decay: 0.2, start: t + 0.45 });
}

export const sfx = {
  rev: () => {
    if (!ctx) return;
    const t = now();
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(330, t + 0.18);
    o.frequency.exponentialRampToValueAtTime(190, t + 0.45);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1600;
    o.connect(f);
    f.connect(envGain(0.08, 0.04, 0.42, t));
    o.start(t);
    o.stop(t + 0.5);
  },
  brake: () => ctx && noiseBurst({ type: 'bandpass', q: 6, freq: 3000, freqEnd: 2200, peak: 0.18, attack: 0.02, decay: 0.25 }),
  swing,
  impact,
  hurt: () => ctx && tone({ type: 'sawtooth', freq: 190, freqEnd: 85, peak: 0.12, decay: 0.2 }),
  crash,
  jump: (vol = 1) => {
    if (!ctx) return;
    noiseBurst({ type: 'bandpass', q: 1.5, freq: 400, freqEnd: 2400, attack: 0.12, decay: 0.25, peak: 0.35 * vol });
    tone({ type: 'sawtooth', freq: 140, freqEnd: 320, peak: 0.08 * vol, decay: 0.3 });
  },
  land: () => {
    if (!ctx) return;
    tone({ freq: 120, freqEnd: 40, peak: 0.6, decay: 0.18 });
    noiseBurst({ type: 'lowpass', freq: 900, peak: 0.4, decay: 0.15 });
  },
  crit: (vol = 1) => {
    if (!ctx) return;
    const t = now();
    tone({ freq: 90, freqEnd: 30, peak: 0.8 * vol, decay: 0.28, start: t });
    noiseBurst({ type: 'bandpass', q: 1.2, freq: 1400, freqEnd: 400, peak: 0.6 * vol, decay: 0.22, start: t + 0.02 });
  },
  breakWeapon: () => {
    if (!ctx) return;
    const t = now();
    noiseBurst({ type: 'highpass', freq: 1800, peak: 0.6, decay: 0.08, start: t });
    for (let i = 0; i < 4; i++) ring([[1200 + Math.random() * 1800, 1]], 0.08, 0.1, t + 0.05 + i * 0.06);
  },
  pedHit: (vol = 1) => {
    if (!ctx) return;
    const t = now();
    tone({ freq: 150, freqEnd: 50, peak: 0.6 * vol, decay: 0.2, start: t });
    noiseBurst({ type: 'lowpass', freq: 1200, peak: 0.5 * vol, decay: 0.12, start: t });
    tone({ type: 'triangle', freq: 900, freqEnd: 260, peak: 0.18 * vol, attack: 0.02, decay: 0.35, start: t + 0.05 });
  },
  splat: () => {
    if (!ctx) return;
    const t = now();
    noiseBurst({ type: 'lowpass', freq: 700, freqEnd: 200, peak: 0.5, decay: 0.25, start: t });
    tone({ freq: 220, freqEnd: 70, peak: 0.25, decay: 0.2, start: t });
  },
  slip: () => {
    if (!ctx) return;
    const t = now();
    noiseBurst({ type: 'bandpass', q: 8, freq: 2600, freqEnd: 1600, peak: 0.35, attack: 0.03, decay: 0.9, start: t });
    tone({ type: 'triangle', freq: 500, freqEnd: 1100, peak: 0.12, attack: 0.05, decay: 0.5, start: t });
  },
  launch: (vol = 1) => {
    if (!ctx) return;
    const t = now();
    noiseBurst({ type: 'bandpass', q: 1.2, freq: 600, freqEnd: 3200, attack: 0.05, decay: 0.7, peak: 0.45 * vol, start: t });
    tone({ type: 'sawtooth', freq: 220, freqEnd: 900, peak: 0.1 * vol, attack: 0.03, decay: 0.5, start: t });
  },
  explode: (vol = 1) => {
    if (!ctx) return;
    const t = now();
    tone({ freq: 80, freqEnd: 25, peak: 1 * vol, decay: 0.6, start: t });
    noiseBurst({ type: 'lowpass', freq: 3000, freqEnd: 150, peak: 1 * vol, decay: 1.2, start: t });
    noiseBurst({ type: 'lowpass', freq: 600, peak: 0.6 * vol, attack: 0.1, decay: 0.8, start: t + 0.15 });
  },
  lock: (urgent) => ctx && tone({ type: 'square', freq: urgent ? 1760 : 1320, peak: 0.09, decay: 0.06 }),
  whoosh: () => ctx && noiseBurst({ type: 'bandpass', q: 3, freq: 3000, freqEnd: 500, attack: 0.08, decay: 0.4, peak: 0.5 }),
  gun: () => {
    if (!ctx) return;
    noiseBurst({ type: 'bandpass', q: 1.5, freq: 2400, freqEnd: 900, peak: 0.28, decay: 0.05 });
    tone({ type: 'square', freq: 180, freqEnd: 70, peak: 0.08, decay: 0.05 });
  },
  shieldUp: (vol = 1) => {
    if (!ctx) return;
    const t = now();
    [523, 784, 1046].forEach((f, i) => tone({ type: 'triangle', freq: f, freqEnd: f * 1.5, peak: 0.12 * vol, decay: 0.25, start: t + i * 0.05 }));
  },
  jet: () => {
    if (!ctx) return;
    noiseBurst({ type: 'bandpass', q: 0.8, freq: 300, freqEnd: 2600, attack: 0.15, decay: 1.2, peak: 0.55 });
    tone({ type: 'sawtooth', freq: 90, freqEnd: 260, peak: 0.12, attack: 0.1, decay: 1, start: now() });
  },
  deny: () => ctx && tone({ type: 'square', freq: 160, freqEnd: 110, peak: 0.12, decay: 0.15 }),
  count: () => ctx && tone({ type: 'square', freq: 440, peak: 0.2, decay: 0.25 }),
  go: () => ctx && tone({ type: 'square', freq: 880, peak: 0.25, decay: 0.6 }),
  loot: () => {
    if (!ctx) return;
    const t = now();
    [660, 880, 1320].forEach((f, i) => tone({ type: 'square', freq: f, peak: 0.14, decay: 0.12, start: t + i * 0.07 }));
  },
};

const music = { el: null, list: null, idx: 0, on: true };

async function loadPlaylist() {
  if (music.list) return music.list;
  try {
    const res = await fetch(`${MUSIC_DIR}playlist.json`, { cache: 'no-cache' });
    music.list = res.ok ? (await res.json()).filter((f) => typeof f === 'string' && f) : [];
  } catch {
    music.list = [];
  }
  music.idx = Math.floor(Math.random() * Math.max(1, music.list.length));
  return music.list;
}

function playCurrent() {
  music.el.src = MUSIC_DIR + encodeURIComponent(music.list[music.idx]);
  music.el.play().catch(() => {});
}

export async function startMusic() {
  if (!music.on) return;
  const list = await loadPlaylist();
  if (!list.length) return;
  if (!music.el) {
    music.el = new Audio();
    music.el.volume = MUSIC_VOL;
    music.el.muted = muted;
    music.el.addEventListener('ended', () => {
      music.idx = (music.idx + 1) % music.list.length;
      playCurrent();
    });
  }
  if (music.el.paused) {
    if (music.el.src) music.el.play().catch(() => {});
    else playCurrent();
  }
}

export function stopMusic() {
  music.el?.pause();
}

export function toggleMusic() {
  music.on = !music.on;
  if (music.on) startMusic();
  else stopMusic();
  return music.on;
}
