/** Sons da mesa, sintetizados: nada para baixar e a intensidade segue a física. */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let volume = 0.8;

export function audio(): AudioContext | null {
  if (ctx) return ctx;
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    master = ctx.createGain();
    master.gain.value = volume;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { ctx = null; }
  return ctx;
}
/** Navegadores só liberam som depois de um gesto. */
export function unlock() { void audio()?.resume(); }
export function setSfxVolume(v: number) { volume = v; if (master && ctx) master.gain.setTargetAtTime(v, ctx.currentTime, 0.02); }

const ready = () => (ctx && master && ctx.state === 'running' ? { c: ctx, m: master } : null);

function out(c: AudioContext, m: AudioNode, x: number, gain: number) {
  const p = c.createStereoPanner(), g = c.createGain();
  p.pan.value = Math.max(-0.8, Math.min(0.8, x / 1.8));
  g.gain.value = gain;
  g.connect(p).connect(m);
  return g;
}

function burst(c: AudioContext, to: AudioNode, type: BiquadFilterType, f: number, q: number, peak: number, dur: number, at = c.currentTime) {
  const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noise;
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  g.gain.setValueAtTime(peak, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(b).connect(g).connect(to);
  s.start(at, Math.random() * 0.8, dur + 0.02);
}
function tone(c: AudioContext, to: AudioNode, f0: number, f1: number, peak: number, dur: number, type: OscillatorType = 'sine', at = c.currentTime) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(peak, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(to);
  o.start(at);
  o.stop(at + dur + 0.02);
}

export const sfx = {
  click(speed: number, x: number) {
    const r = ready();
    if (!r) return;
    const v = Math.min(1, Math.pow(speed / 5, 0.75));
    if (v < 0.01) return;
    const g = out(r.c, r.m, x, v * 0.9);
    const f = 2500 + Math.random() * 350 + v * 500;
    tone(r.c, g, f, f * 0.94, 0.55, 0.032);
    tone(r.c, g, f * 2.31, f * 2.2, 0.22, 0.016);
    burst(r.c, g, 'bandpass', 3800, 0.8, 0.5, 0.011);
  },
  rail(speed: number, x: number) {
    const r = ready();
    if (!r) return;
    const v = Math.min(1, speed / 5);
    if (v < 0.015) return;
    const g = out(r.c, r.m, x, v * 0.85);
    tone(r.c, g, 165, 72, 0.7, 0.1);
    burst(r.c, g, 'lowpass', 620, 0.7, 0.5, 0.07);
  },
  pocket(speed: number, x: number) {
    const r = ready();
    if (!r) return;
    const g = out(r.c, r.m, x, 0.75), t = r.c.currentTime;
    burst(r.c, g, 'lowpass', 900, 0.8, 0.35 + Math.min(0.5, speed / 6), 0.09);
    tone(r.c, g, 130, 58, 0.55, 0.16, 'sine', t + 0.07);
    burst(r.c, g, 'lowpass', 420, 1, 0.5, 0.16, t + 0.08);
    for (let i = 0; i < 3; i++) burst(r.c, g, 'bandpass', 1500 + i * 300, 3, 0.1, 0.02, t + 0.2 + i * 0.055);
  },
  cue(speed: number, x: number) {
    const r = ready();
    if (!r) return;
    const v = 0.2 + Math.min(0.8, speed / 7);
    const g = out(r.c, r.m, x, v);
    tone(r.c, g, 820, 430, 0.5, 0.045, 'triangle');
    burst(r.c, g, 'bandpass', 1700, 0.9, 0.5, 0.022);
  },
  land(speed: number, x: number) {
    const r = ready();
    if (r) tone(r.c, out(r.c, r.m, x, Math.min(0.6, speed / 3)), 210, 80, 0.7, 0.07);
  },
  /** Bola dura no piso ou na parede. */
  floor(speed: number, x: number) {
    const r = ready();
    if (r) tone(r.c, out(r.c, r.m, x, Math.min(0.5, speed / 7)), 900, 320, 0.6, 0.05);
  },
  ui(kind: 'turn' | 'foul' | 'win' | 'tick' | 'msg') {
    const r = ready();
    if (!r) return;
    const g = out(r.c, r.m, 0, 0.28), t = r.c.currentTime;
    const seq = { turn: [523, 784], foul: [247, 196], win: [523, 659, 784, 1047], tick: [1200], msg: [880] }[kind];
    seq.forEach((f, i) => tone(r.c, g, f, f * 0.995, 0.5, kind === 'tick' ? 0.04 : 0.24, kind === 'foul' ? 'triangle' : 'sine', t + i * 0.11));
  },
};
