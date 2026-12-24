/** Toca os sons da mesa: escolhe a batida certa, põe no lugar certo do salão e cuida do excesso. */
import { CUES, melody, type Cue } from './music';
import { hall, rolling, strike, type Kind } from './synth';

/** De onde vem o som: lado (−1 a 1) e distância até quem ouve, em metros. */
export interface Ear { pan: number; dist: number }
const HERE: Ear = { pan: 0, dist: 1.6 };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let room: ConvolverNode | null = null;
let volume = 0.8;

export function audio(): AudioContext | null {
  if (ctx) return ctx;
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.gain.value = volume;
    // Só segura o pico da saída; o resto passa intacto, para a pancada continuar pancada.
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 8; lim.attack.value = 0.002; lim.release.value = 0.09;
    master.connect(lim).connect(ctx.destination);
    room = ctx.createConvolver();
    room.normalize = false;
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 0.75), ctx.sampleRate);
    for (const k of [0, 1] as const) ir.copyToChannel(hall(ctx.sampleRate, k), k);
    room.buffer = ir;
    room.connect(master);
  } catch { ctx = null; }
  return ctx;
}
/** Navegadores só liberam som depois de um gesto. */
export function unlock() { void audio()?.resume(); warm(); }
export function setSfxVolume(v: number) { volume = v; if (master && ctx) master.gain.setTargetAtTime(v, ctx.currentTime, 0.02); }

/* ---------------------------------------------------------------- acervo */

/** Batidas prontas em algumas velocidades, com variações: duas iguais seguidas soam a máquina. */
const LEVELS = [0.15, 0.5, 1.4, 3.6, 8], VARIANTS = 3;
const made = new Map<string, AudioBuffer>();
function load(c: AudioContext, key: string, make: () => Float32Array<ArrayBuffer>) {
  let b = made.get(key);
  if (!b) { const d = make(); b = c.createBuffer(1, d.length, c.sampleRate); b.copyToChannel(d, 0); made.set(key, b); }
  return b;
}
const hitBuffer = (c: AudioContext, k: Kind, v: number, n: number) => {
  let l = 0;
  LEVELS.forEach((q, i) => { if (Math.abs(Math.log(q / v)) < Math.abs(Math.log(LEVELS[l] / v))) l = i; });
  return load(c, `${k}/${l}/${n}`, () => strike(k, LEVELS[l], c.sampleRate, 11 + l * 37 + n * 101 + k.length * 7));
};
let warmed = false;
/** Prepara o acervo aos poucos, para a primeira saída não engasgar. */
function warm() {
  if (warmed || !ctx) return;
  warmed = true;
  const c = ctx, jobs: (() => void)[] = [];
  for (const k of ['bola', 'taco', 'tabela', 'copo', 'fundo', 'pouso'] as Kind[]) for (const v of LEVELS) for (let n = 0; n < VARIANTS; n++) jobs.push(() => { hitBuffer(c, k, v, n); });
  for (const q of CUES) jobs.unshift(() => { load(c, `aviso/${q}`, () => melody(q, c.sampleRate)); });
  const step = () => { const t = performance.now(); while (jobs.length && performance.now() - t < 5) jobs.pop()!(); if (jobs.length) setTimeout(step, 30); };
  setTimeout(step, 200);
}

/* ---------------------------------------------------------------- toque */

let live = 0;
const MAX_VOICES = 28;
function play(kind: Kind, v: number, ear: Ear, gain: number, after = 0) {
  const c = ctx;
  if (!c || !master || !room || c.state !== 'running' || gain < 0.004) return;
  // Na saída, dezenas de toques na mesma hora: os fracos somem debaixo dos fortes.
  if (live >= MAX_VOICES || (live > 12 && gain < 0.05)) return;
  const s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), wet = c.createGain(), at = c.currentTime + Math.max(0, after);
  s.buffer = hitBuffer(c, kind, v, Math.floor(Math.random() * VARIANTS));
  s.playbackRate.value = 0.97 + Math.random() * 0.06;
  const near = Math.min(1.25, 2.3 / (0.7 + ear.dist));
  g.gain.value = Math.min(1, gain) * near;
  p.pan.value = Math.max(-0.9, Math.min(0.9, ear.pan));
  // Longe, o eco do salão pesa mais que o som direto.
  wet.gain.value = 0.1 + Math.min(0.16, ear.dist * 0.045);
  s.connect(g).connect(p).connect(master);
  g.connect(wet).connect(room);
  live++;
  s.onended = () => { live--; g.disconnect(); p.disconnect(); wet.disconnect(); };
  s.start(at);
}

let roll: { src: AudioBufferSourceNode; low: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode } | null = null;

export const sfx = {
  click(speed: number, ear: Ear = HERE, after = 0) { if (speed > 0.02) play('bola', speed, ear, 0.95 * Math.pow(Math.min(1, speed / 6.5), 0.92), after); },
  rail(speed: number, ear: Ear = HERE, after = 0) { if (speed > 0.05) play('tabela', speed, ear, 0.8 * Math.pow(Math.min(1, speed / 6), 0.95), after); },
  cue(speed: number, ear: Ear = HERE) { play('taco', speed, ear, 0.14 + 0.72 * Math.pow(Math.min(1, speed / 8), 0.85)); },
  land(speed: number, ear: Ear = HERE, after = 0) { play('pouso', speed, ear, 0.75 * Math.min(1, speed / 3), after); },
  /** Batida no couro da caçapa. */
  liner(speed: number, ear: Ear = HERE) { play('copo', speed, ear, 0.25 + 0.6 * Math.min(1, speed / 4)); },
  /** Chegou ao fundo; se já havia bola ali, elas se tocam. */
  cup(others: number, ear: Ear = HERE) {
    play('fundo', 1.4, ear, 0.55);
    for (let i = 0; i < Math.min(2, others); i++) play('bola', 0.6, ear, 0.2 - i * 0.07, 0.022 + i * 0.075 + Math.random() * 0.02);
  },
  /** Bola solta pela sala. */
  floor(speed: number, ear: Ear = HERE, on: 'piso' | 'madeira' | 'parede' = 'piso') { play(on, speed, ear, 0.75 * Math.pow(Math.min(1, speed / 5), 0.9)); },
  /** Som contínuo do pano, com a soma das bolas em movimento (m/s). Chamar a cada quadro; 0 silencia. */
  roll(speed: number, ear: Ear = HERE) {
    const c = ctx;
    if (!c || !master || c.state !== 'running') return;
    if (!roll) {
      if (speed <= 0) return;
      const src = c.createBufferSource(), low = c.createBiquadFilter(), gain = c.createGain(), pan = c.createStereoPanner();
      src.buffer = load(c, 'pano', () => rolling(c.sampleRate));
      src.loop = true;
      low.type = 'lowpass';
      gain.gain.value = 0;
      src.connect(low).connect(gain).connect(pan).connect(master);
      src.start();
      roll = { src, low, gain, pan };
    }
    const t = c.currentTime, k = Math.min(1, speed / 9);
    roll.gain.gain.setTargetAtTime(speed > 0.02 ? 0.02 + 0.11 * Math.sqrt(k) : 0, t, 0.06);
    roll.low.frequency.setTargetAtTime(260 + 900 * k, t, 0.08);
    roll.src.playbackRate.setTargetAtTime(0.75 + 0.7 * k, t, 0.1);
    roll.pan.pan.setTargetAtTime(Math.max(-0.7, Math.min(0.7, ear.pan)), t, 0.1);
  },
  /** Avisos e musiquinhas. Uma frase nova cala a anterior, para não embolarem. */
  ui(cue: Cue) {
    const c = ctx;
    if (!c || !master || !room || c.state !== 'running') return;
    const s = c.createBufferSource(), g = c.createGain(), w = c.createGain(), t = c.currentTime;
    s.buffer = load(c, `aviso/${cue}`, () => melody(cue, c.sampleRate));
    g.gain.value = LOUD[cue]; w.gain.value = 0.2;
    s.connect(g).connect(master); g.connect(w).connect(room);
    if (PHRASES.has(cue)) {
      phrase?.gain.setTargetAtTime(0, t, 0.05);
      phrase = g;
    }
    s.onended = () => { g.disconnect(); w.disconnect(); if (phrase === g) phrase = null; };
    s.start(t);
  },
};

/** Volume de cada aviso; o que se repete muito fica mais baixo. */
const LOUD: Record<Cue, number> = { turn: 0.2, foul: 0.36, frame: 0.42, win: 0.5, title: 0.52, lose: 0.38, tick: 0.2, msg: 0.17, pop: 0.18, star: 0.26 };
const PHRASES = new Set<Cue>(['turn', 'frame', 'win', 'title', 'lose']);
let phrase: GainNode | null = null;
