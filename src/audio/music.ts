/**
 * Avisos e musiquinhas do jogo, tocados por instrumentos de boteco sintetizados: violão de náilon
 * (corda de Karplus e Strong), vibrafone com baqueta macia, bloco de madeira e um surdo leve.
 * Tudo em ré maior, para que dois avisos seguidos não desafinem entre si. Só contas, como synth.ts.
 */
import { seeded } from './synth';

export type Cue = 'turn' | 'foul' | 'win' | 'title' | 'frame' | 'lose' | 'tick' | 'msg' | 'pop' | 'star';

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'F#4' → Hz, com lá 4 em 440. */
export const hz = (n: string) => 440 * Math.pow(2, (STEPS[n[0]] + (n[1] === '#' ? 1 : 0) + (Number(n.at(-1)) + 1) * 12 - 69) / 12);

type Voice = (out: Float32Array, sr: number, at: number, f: number, gain: number) => void;

/** Corda dedilhada: um sopro de ruído gira num laço do tamanho da nota, e cada volta perde agudos. */
const string = (sustain: number, soft: number): Voice => (out, sr, at, f, gain) => {
  // O filtro da volta atrasa meia amostra; o passa-tudo completa a fração, senão a nota desafina.
  const loop = sr / f - 0.5, n = Math.floor(loop - 0.1), frac = loop - n, c = (1 - frac) / (1 + frac);
  const g = Math.pow(10, -3 / (f * sustain)), r = seeded(Math.round(f * 7)), line = new Float32Array(n), raw = new Float32Array(n);
  const k = 1 - Math.exp((-2 * Math.PI * soft) / sr);
  let lp = 0, mean = 0;
  for (let i = 0; i < n * 2; i++) { lp += (r() * 2 - 1 - lp) * k; raw[i % n] = lp; }
  // Dedo a um quinto da corda: tira o quinto harmônico e deixa o timbre mais redondo.
  const pick = Math.max(1, Math.round(n / 5));
  for (let i = 0; i < n; i++) { line[i] = raw[i] - raw[(i + n - pick) % n]; mean += line[i] / n; }
  let peak = 1e-9;
  for (let i = 0; i < n; i++) { line[i] -= mean; peak = Math.max(peak, Math.abs(line[i])); }
  const start = Math.floor(at * sr), len = Math.min(out.length - start, Math.floor(sustain * sr));
  let last = 0, ax = 0, ay = 0, body = 0;
  const kb = 1 - Math.exp((-2 * Math.PI * 2600) / sr);
  for (let i = 0; i < len; i++) {
    const p = i % n, x = line[p], m = g * 0.5 * (x + last);
    last = x;
    const y = c * m + ax - c * ay;
    ax = m; ay = y;
    line[p] = y;
    // O tampo abafa o brilho da corda; o ataque entra em 2 ms para não estalar.
    body += (x / peak - body) * kb;
    out[start + i] += body * gain * Math.min(1, i / (sr * 0.002));
  }
};

/** Barra com modos de vibração `ratio`; giro recursivo no lugar de um seno por amostra. */
const bars = (modes: readonly (readonly [ratio: number, gain: number, decay: number])[], attack: number, tremolo = 0): Voice => (out, sr, at, f, gain) => {
  const start = Math.floor(at * sr);
  for (const [ratio, amp, decay] of modes) {
    const w = (2 * Math.PI * f * ratio) / sr;
    if (w > 2.4) continue;
    // Nota aguda morre antes.
    const d = decay * Math.pow(587 / f, 0.45), k = Math.exp(-1 / (d * sr)), cs = Math.cos(w), sn = Math.sin(w), len = Math.min(out.length - start, Math.floor(d * 7 * sr));
    let x = amp * gain, y = 0;
    for (let i = 0; i < len; i++) {
      const nx = (x * cs - y * sn) * k;
      y = (x * sn + y * cs) * k; x = nx;
      out[start + i] += y * Math.min(1, i / (attack * sr)) * (tremolo ? 1 - tremolo * (0.5 - 0.5 * Math.cos((2 * Math.PI * 5.2 * i) / sr)) : 1);
    }
  }
};

const guitar = string(2.6, 2400), muted = string(0.34, 900);
const vibe = bars([[1, 1, 0.62], [3.98, 0.16, 0.16], [10.1, 0.05, 0.04]], 0.003, 0.22);
const bell = bars([[1, 0.9, 0.42], [2.76, 0.22, 0.17], [5.4, 0.08, 0.07]], 0.0015);
const block = bars([[1, 1, 0.022], [2.42, 0.4, 0.012]], 0.0008);

/** Surdo: a pele afrouxa logo depois da batida. */
const drum: Voice = (out, sr, at, f, gain) => {
  const start = Math.floor(at * sr), len = Math.min(out.length - start, Math.floor(sr * 0.9));
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    ph += (2 * Math.PI * f * (1 + 0.45 * Math.exp(-t * 38))) / sr;
    out[start + i] += Math.sin(ph) * gain * Math.exp(-t * 6.5) * Math.min(1, t / 0.003);
  }
};
/** Bolha: a nota escorrega para cima e some. */
const drop: Voice = (out, sr, at, f, gain) => {
  const start = Math.floor(at * sr), len = Math.min(out.length - start, Math.floor(sr * 0.16));
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    ph += (2 * Math.PI * f * (1 - 0.38 * Math.exp(-t * 46))) / sr;
    out[start + i] += Math.sin(ph) * gain * Math.exp(-t * 30) * Math.min(1, t / 0.004);
  }
};

type Note = readonly [voice: Voice, at: number, note: string, gain: number];
/** Acorde rasgado de baixo para cima, corda por corda. */
const strum = (at: number, notes: string, gain: number, gap = 0.016): Note[] => notes.split(' ').map((n, i) => [guitar, at + i * gap, n, gain * (1 - i * 0.05)]);
const line = (v: Voice, gain: number, ...notes: [number, string][]): Note[] => notes.map(([t, n]) => [v, t, n, gain]);

const SCORE: Record<Cue, { length: number; notes: Note[] }> = {
  // Quarta que sobe, macia: "pode vir".
  turn: { length: 1.3, notes: [...line(vibe, 0.7, [0, 'A4'], [0.11, 'D5']), [guitar, 0.11, 'D3', 0.35], [guitar, 0.126, 'A3', 0.28]] },
  // Cordas abafadas descendo, sem buzina.
  foul: { length: 0.6, notes: [...line(muted, 0.9, [0, 'A3'], [0.13, 'F3']), [muted, 0.13, 'F2', 0.8], [drum, 0.13, 'D2', 0.3]] },
  // Uma partida do confronto.
  frame: { length: 2, notes: [...line(vibe, 0.55, [0, 'F#4'], [0.11, 'A4'], [0.22, 'D5'], [0.33, 'F#5']), ...strum(0.33, 'D3 A3 F#4 B4', 0.45), [drum, 0.33, 'D2', 0.3]] },
  // Vitória: sobe, responde e repousa em ré com sexta e nona.
  win: {
    length: 3.2,
    notes: [
      ...strum(0, 'G2 D3 B3 F#4', 0.42), [drum, 0, 'D2', 0.35],
      ...line(vibe, 0.55, [0, 'B4'], [0.12, 'D5'], [0.24, 'F#5'], [0.36, 'A5'], [0.6, 'G5'], [0.72, 'F#5'], [0.84, 'E5'], [1.02, 'A5']),
      ...strum(0.48, 'A2 G3 C#4 E4', 0.42), [drum, 0.48, 'D2', 0.28],
      ...strum(1.02, 'D3 A3 F#4 B4 E5', 0.5, 0.022), [drum, 1.02, 'D2', 0.45],
      ...line(bell, 0.16, [1.14, 'D6'], [1.22, 'F#6'], [1.3, 'A6']),
    ],
  },
  // Título do confronto ou da copa: a mesma ideia, com mais caminho até chegar.
  title: {
    length: 4.8,
    notes: [
      ...strum(0, 'G2 D3 B3 F#4', 0.42), ...strum(0.6, 'A2 G3 C#4 E4', 0.42), ...strum(1.2, 'B2 A3 D4 F#4', 0.42), ...strum(1.68, 'E3 B3 D4 G4', 0.42), ...strum(2.04, 'A2 G3 C#4 F#4', 0.45), ...strum(2.52, 'D2 A2 F#3 B3 E4 A4', 0.55, 0.024),
      ...[0, 0.6, 1.2, 1.68, 2.04, 2.52].map((t, i): Note => [drum, t, 'D2', i === 5 ? 0.5 : 0.32]),
      ...line(vibe, 0.52, [0, 'D5'], [0.12, 'F#5'], [0.24, 'B5'], [0.48, 'A5'], [0.6, 'G5'], [0.72, 'E5'], [0.84, 'C#5'], [1.08, 'E5'], [1.2, 'F#5'], [1.32, 'D5'], [1.44, 'F#5'], [1.56, 'A5'], [1.68, 'B5'], [1.86, 'G5'], [2.04, 'A5'], [2.16, 'B5'], [2.28, 'C#6'], [2.52, 'D6']),
      ...line(bell, 0.18, [2.64, 'A5'], [2.72, 'D6'], [2.8, 'F#6'], [2.88, 'A6'], [2.96, 'D7']),
    ],
  },
  // Derrota: desce com carinho e para em sol maior, sem drama.
  lose: { length: 2.6, notes: [...line(vibe, 0.42, [0, 'F#5'], [0.2, 'E5'], [0.4, 'D5'], [0.68, 'B4']), ...strum(0.68, 'G2 D3 B3 F#4', 0.4, 0.03)] },
  tick: { length: 0.16, notes: [[block, 0, 'A5', 1]] },
  msg: { length: 0.3, notes: line(drop, 0.8, [0, 'A5'], [0.075, 'D6']) },
  pop: { length: 0.2, notes: line(drop, 0.9, [0, 'F#5']) },
  star: { length: 1.8, notes: [...line(bell, 0.6, [0, 'D6'], [0.07, 'F#6'], [0.14, 'A6'], [0.24, 'D7']), [guitar, 0.24, 'D4', 0.35], [guitar, 0.256, 'A4', 0.3]] },
};

export const CUES = Object.keys(SCORE) as Cue[];
export function melody(cue: Cue, sr: number): Float32Array<ArrayBuffer> {
  const { length, notes } = SCORE[cue], out = new Float32Array(Math.ceil(length * sr)), tail = Math.floor(sr * Math.min(0.5, length * 0.3));
  for (const [voice, at, note, gain] of notes) voice(out, sr, at, hz(note), gain);
  let peak = 1e-9;
  for (let i = 0; i < tail; i++) { const k = i / tail; out[out.length - 1 - i] *= k * k * (3 - 2 * k); }
  for (const s of out) peak = Math.max(peak, Math.abs(s));
  for (let i = 0; i < out.length; i++) out[i] /= peak;
  return out;
}
/** Para os testes: uma nota sozinha de cada instrumento afinado. */
export const solo = (voice: 'violao' | 'vibrafone', note: string, sr: number) => { const o = new Float32Array(sr); ({ violao: guitar, vibrafone: vibe })[voice](o, sr, 0, hz(note), 1); return o; };
