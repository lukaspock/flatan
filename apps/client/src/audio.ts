// Procedural audio (Web Audio API): no asset files needed.
// Sound effects + a looping ambient background track, both generated at runtime.

const LS = window.localStorage;
const load = <T>(k: string, d: T): T => {
  try {
    const v = JSON.parse(LS.getItem(k) ?? 'null') as T | null;
    return v ?? d;
  } catch {
    return d;
  }
};

export interface AudioPrefs {
  sfxOn: boolean;
  sfxVol: number;
  musicOn: boolean;
  musicVol: number;
}

export const prefs: AudioPrefs = {
  sfxOn: load('catan-sfx-on', true),
  sfxVol: load('catan-sfx-vol', 0.7),
  musicOn: load('catan-music-on', true),
  musicVol: load('catan-music-vol', 0.35),
};
const save = () => {
  LS.setItem('catan-sfx-on', JSON.stringify(prefs.sfxOn));
  LS.setItem('catan-sfx-vol', JSON.stringify(prefs.sfxVol));
  LS.setItem('catan-music-on', JSON.stringify(prefs.musicOn));
  LS.setItem('catan-music-vol', JSON.stringify(prefs.musicVol));
};

let ctx: AudioContext | undefined;
let sfxBus: GainNode, musicBus: GainNode, noiseBuf: AudioBuffer;
let timer: ReturnType<typeof setInterval> | null = null;
let nextT = 0,
  step = 0;

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12); // MIDI note -> Hz

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const AC =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  sfxBus = ctx.createGain();
  sfxBus.connect(ctx.destination);
  musicBus = ctx.createGain();
  // gentle echo for the music
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.42;
  const fb = ctx.createGain();
  fb.gain.value = 0.3;
  const wet = ctx.createGain();
  wet.gain.value = 0.28;
  musicBus.connect(ctx.destination);
  musicBus.connect(delay);
  delay.connect(fb);
  fb.connect(delay);
  delay.connect(wet);
  wet.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  applyVolumes();
  return ctx;
}

function applyVolumes() {
  if (!ctx) return;
  sfxBus.gain.value = prefs.sfxOn ? prefs.sfxVol : 0;
  musicBus.gain.setTargetAtTime(prefs.musicOn ? prefs.musicVol * 0.6 : 0, ctx.currentTime, 0.2);
}

// ---------- sound effect building blocks ----------
interface ToneOpts {
  type?: OscillatorType;
  vol?: number;
  to?: number | null;
  attack?: number;
  dest?: AudioNode;
  lp?: number | null;
}

function tone(freq: number, t: number, dur: number, opts: ToneOpts = {}) {
  const c = ctx as AudioContext;
  const { type = 'sine', vol = 0.3, to = null, attack = 0.005, dest = sfxBus, lp = null } = opts;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node: AudioNode = o;
  if (lp) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    o.connect(f);
    node = f;
  }
  node.connect(g);
  g.connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

interface NoiseOpts {
  freq?: number;
  q?: number;
  vol?: number;
  type?: BiquadFilterType;
  dest?: AudioNode;
}

function noise(t: number, dur: number, opts: NoiseOpts = {}) {
  const c = ctx as AudioContext;
  const { freq = 1000, q = 1, vol = 0.3, type = 'bandpass', dest = sfxBus } = opts;
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f);
  f.connect(g);
  g.connect(dest);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.05);
}

const knock = (t: number, f = 170, vol = 0.5) => {
  tone(f, t, 0.12, { type: 'triangle', vol, to: f * 0.5 });
  noise(t, 0.04, { freq: 1800, q: 0.8, vol: vol * 0.5 });
};

const SFX: Record<string, (t: number) => void> = {
  click: (t) => tone(900, t, 0.04, { vol: 0.08, type: 'triangle' }),
  dice: (t) => {
    for (let i = 0; i < 9; i++) {
      const at = t + i * 0.045 + Math.random() * 0.02;
      noise(at, 0.035, { freq: 1500 + Math.random() * 2500, q: 2, vol: 0.35 - i * 0.02 });
      tone(300 + Math.random() * 200, at, 0.05, { type: 'triangle', vol: 0.12, to: 150 });
    }
    knock(t + 0.5, 140, 0.5);
    knock(t + 0.58, 120, 0.4);
  },
  road: (t) => {
    knock(t, 190);
    knock(t + 0.09, 160, 0.35);
  },
  settlement: (t) => {
    knock(t, 150, 0.55);
    tone(hz(72), t + 0.1, 0.35, { vol: 0.2 });
    tone(hz(76), t + 0.2, 0.45, { vol: 0.2 });
  },
  city: (t) => {
    knock(t, 120, 0.6);
    [72, 76, 79, 84].forEach((m, i) =>
      tone(hz(m), t + 0.1 + i * 0.09, 0.5, { vol: 0.18, type: 'triangle' }),
    );
  },
  robber: (t) => {
    tone(200, t, 0.7, { type: 'sawtooth', vol: 0.2, to: 55, lp: 500 });
    tone(150, t + 0.05, 0.7, { type: 'square', vol: 0.1, to: 45, lp: 300 });
    noise(t, 0.3, { freq: 300, q: 0.5, vol: 0.25, type: 'lowpass' });
  },
  turn: (t) => {
    tone(hz(76), t, 0.5, { vol: 0.22 });
    tone(hz(81), t + 0.14, 0.7, { vol: 0.22 });
  },
  collect: (t) => [84, 88, 91].forEach((m, i) => tone(hz(m), t + i * 0.06, 0.3, { vol: 0.14 })),
  coin: (t) => {
    tone(hz(95), t, 0.18, { vol: 0.18, type: 'square', lp: 5000 });
    tone(hz(100), t + 0.08, 0.4, { vol: 0.18, type: 'square', lp: 5000 });
  },
  offer: (t) => {
    tone(hz(79), t, 0.2, { vol: 0.2 });
    tone(hz(84), t + 0.15, 0.35, { vol: 0.2 });
  },
  join: (t) => {
    tone(hz(74), t, 0.25, { vol: 0.2 });
    tone(hz(81), t + 0.1, 0.4, { vol: 0.2 });
  },
  start: (t) =>
    [60, 64, 67, 72].forEach((m, i) =>
      tone(hz(m), t + i * 0.1, 0.6, { vol: 0.2, type: 'triangle' }),
    ),
  combat: (t) => {
    for (let i = 0; i < 4; i++) {
      noise(t + i * 0.07, 0.08, { freq: 2500 + i * 400, q: 3, vol: 0.3 });
      tone(900 - i * 120, t + i * 0.07, 0.1, { type: 'square', vol: 0.06, lp: 3000 });
    }
    knock(t + 0.3, 90, 0.6);
  },
  move: (t) => {
    knock(t, 240, 0.18);
    knock(t + 0.11, 220, 0.15);
  },
  card: (t) => {
    noise(t, 0.07, { freq: 5000, q: 1, vol: 0.2 });
    tone(hz(88), t + 0.05, 0.25, { vol: 0.1, type: 'triangle' });
  },
  error: (t) => {
    tone(160, t, 0.18, { type: 'square', vol: 0.1, lp: 700, to: 120 });
    tone(140, t + 0.12, 0.2, { type: 'square', vol: 0.1, lp: 700, to: 100 });
  },
  win: (t) => {
    (
      [
        [72, 0],
        [76, 0.14],
        [79, 0.28],
        [84, 0.42],
      ] as const
    ).forEach(([m, d]) => tone(hz(m), t + d, 0.9, { vol: 0.22, type: 'triangle' }));
    [60, 67, 72, 76].forEach((m) =>
      tone(hz(m), t + 0.56, 1.8, { vol: 0.12, type: 'sine', attack: 0.05 }),
    );
  },
};

export type SfxName =
  | 'click'
  | 'dice'
  | 'road'
  | 'settlement'
  | 'city'
  | 'robber'
  | 'turn'
  | 'collect'
  | 'coin'
  | 'offer'
  | 'join'
  | 'start'
  | 'error'
  | 'win'
  | 'combat'
  | 'move'
  | 'card';

export function play(name: SfxName) {
  if (!prefs.sfxOn || !SFX[name]) return;
  const c = ensure();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  SFX[name]?.(c.currentTime + 0.01);
}

// ---------- background music ----------
// Slow Am - F - C - G loop: soft pad, bass note, sparse pentatonic plucks.
interface Chord {
  root: number;
  pad: number[];
  arp: number[];
}
const CHORDS: Chord[] = [
  { root: 45, pad: [57, 60, 64], arp: [69, 72, 76, 79] }, // Am
  { root: 41, pad: [57, 60, 65], arp: [69, 72, 77, 81] }, // F
  { root: 48, pad: [55, 60, 64], arp: [67, 72, 76, 79] }, // C
  { root: 43, pad: [55, 59, 62], arp: [67, 71, 74, 79] }, // G
];
const BPM = 70;
const EIGHTH = 60 / BPM / 2;
const PATTERN = [0, 2, 1, 3, 2, 1, 3, 2];

function scheduleStep(t: number, s: number) {
  const ctx0 = ctx as AudioContext;
  const bar = Math.floor(s / 8) % CHORDS.length;
  const pos = s % 8;
  const c = CHORDS[bar] as Chord;
  if (pos === 0) {
    const len = EIGHTH * 8;
    c.pad.forEach((m, i) => {
      const o = ctx0.createOscillator();
      const g = ctx0.createGain();
      const f = ctx0.createBiquadFilter();
      o.type = 'triangle';
      o.frequency.value = hz(m);
      o.detune.value = (i - 1) * 6;
      f.type = 'lowpass';
      f.frequency.value = 1100;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 1.2);
      g.gain.linearRampToValueAtTime(0.0001, t + len + 0.6);
      o.connect(f);
      f.connect(g);
      g.connect(musicBus);
      o.start(t);
      o.stop(t + len + 0.7);
    });
    tone(hz(c.root), t, 2.4, { vol: 0.2, dest: musicBus, attack: 0.05 });
  }
  if (pos === 4) tone(hz(c.root + 7), t, 1.6, { vol: 0.08, dest: musicBus, attack: 0.05 });
  if (Math.random() < 0.78) {
    const note = (c.arp[PATTERN[pos] as number] as number) + (Math.random() < 0.12 ? 12 : 0);
    tone(hz(note), t, 1.1, { vol: 0.07, type: 'triangle', dest: musicBus, attack: 0.01, lp: 2500 });
  }
}

function tick() {
  if (!ctx) return;
  while (nextT < ctx.currentTime + 1.2) {
    scheduleStep(nextT, step++);
    nextT += EIGHTH;
  }
}

function startMusic() {
  const c = ensure();
  if (timer || !prefs.musicOn || !c) return;
  if (c.state === 'suspended') void c.resume();
  nextT = c.currentTime + 0.1;
  tick();
  timer = setInterval(tick, 250);
}

function stopMusic() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function setPref<K extends keyof AudioPrefs>(key: K, value: AudioPrefs[K]) {
  prefs[key] = value;
  save();
  if (key === 'musicOn') {
    if (value) startMusic();
    else
      setTimeout(() => {
        if (!prefs.musicOn) stopMusic();
      }, 600);
  }
  if (ensure()) applyVolumes();
}

// Browsers only allow audio after a user gesture: boot on the first one.
let booted = false;
export function initAudio() {
  if (booted) return;
  booted = true;
  const unlock = () => {
    const c = ensure();
    if (c?.state === 'suspended') void c.resume();
    startMusic();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  // generic button click tick
  document.addEventListener(
    'click',
    (e) => {
      const b = (e.target as Element | null)?.closest?.('button');
      if (b && !b.disabled && !b.closest('.audio-widget')) play('click');
    },
    true,
  );
  // save battery / don't play in background tabs
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) {
      stopMusic();
      void ctx.suspend();
    } else {
      void ctx.resume();
      startMusic();
    }
  });
}
