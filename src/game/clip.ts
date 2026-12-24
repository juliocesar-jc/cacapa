/**
 * Um lance inteiro num link: posição das bolas, tacada e aparência. Como a física é exata, quem
 * abre vê a mesma jogada sem servidor nenhum. O link é texto de estranhos: tudo é conferido.
 */
import { hashBalls, simulate, type BallPos, type Shot, type SimResult } from '../physics/sim';
import { tableOf, type Mode } from '../rules';
import { topSpeed } from '../rules/cue';
import { ALL_CUES, CLOTH_LIST, HALL_LIST, type Cloth, type CueStyle, type Hall } from '../render/look';

export interface Clip {
  mode: Mode; cloth: Cloth; hall: Hall; cue: CueStyle;
  /** Quem deu a tacada. */
  who: string;
  balls: BallPos[]; shot: Shot;
  /** Resumo do fim da jogada: se não bater, a física do jogo mudou desde que o link foi feito. */
  end: number;
}

const VERSION = 1, MODES: readonly Mode[] = ['bola8', 'bola9', 'parimpar', 'brasileira'];
const KEYS = ['dx', 'dy', 'speed', 'a', 'b', 'ce', 'se'] as const;
const mark = (sim: SimResult) => parseInt(hashBalls(sim.final), 36) >>> 0;

export function makeClip(c: Omit<Clip, 'end'>, sim?: SimResult): Clip {
  return { ...c, end: mark(sim ?? simulate(tableOf(c.mode), c.balls, c.shot)) };
}
/** A jogada ainda sai igual à que foi gravada? */
export const faithful = (c: Clip, sim: SimResult) => mark(sim) === c.end;

export function encodeClip(c: Clip): string {
  const who = new TextEncoder().encode(c.who.slice(0, 18));
  const u = new Uint8Array(6 + c.balls.length * 17 + 56 + 4 + who.length), d = new DataView(u.buffer);
  u.set([VERSION, MODES.indexOf(c.mode), CLOTH_LIST.indexOf(c.cloth), HALL_LIST.indexOf(c.hall), ALL_CUES.indexOf(c.cue), c.balls.length]);
  let p = 6;
  for (const b of c.balls) { u[p] = b.id; d.setFloat64(p + 1, b.x); d.setFloat64(p + 9, b.y); p += 17; }
  for (const k of KEYS) { d.setFloat64(p, c.shot[k]); p += 8; }
  d.setUint32(p, c.end);
  u.set(who, p + 4);
  return btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeClip(t: string): Clip | null {
  try {
    if (t.length > 700 || !/^[\w-]+$/.test(t)) return null;
    const u = Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)), d = new DataView(u.buffer);
    const mode = MODES[u[1]], cloth = CLOTH_LIST[u[2]], hall = HALL_LIST[u[3]], cue = ALL_CUES[u[4]], n = u[5];
    if (u[0] !== VERSION || !mode || !cloth || !hall || !cue || n < 1 || n > 16) return null;
    const balls: BallPos[] = [], seen = new Set<number>();
    let p = 6;
    for (let i = 0; i < n; i++, p += 17) {
      const b = { id: u[p], x: d.getFloat64(p + 1), y: d.getFloat64(p + 9) };
      // Fora da mesa ou repetida não existe em jogada de verdade.
      if (b.id > 15 || seen.has(b.id) || !(Math.abs(b.x) < 1.6) || !(Math.abs(b.y) < 0.9)) return null;
      seen.add(b.id);
      balls.push(b);
    }
    // Bolas uma dentro da outra travariam a conta.
    if (!seen.has(0) || balls.some((a, i) => balls.some((b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < 0.045))) return null;
    const s = {} as Shot;
    for (const k of KEYS) { s[k] = d.getFloat64(p); p += 8; }
    if (!KEYS.every((k) => Number.isFinite(s[k]))) return null;
    if (Math.abs(s.dx * s.dx + s.dy * s.dy - 1) > 1e-5 || Math.abs(s.ce * s.ce + s.se * s.se - 1) > 1e-5 || s.ce < 0 || s.se < 0) return null;
    if (s.a * s.a + s.b * s.b > 0.26 || !(s.speed > 0) || s.speed > topSpeed(s.se) + 0.02) return null;
    const who = new TextDecoder().decode(u.slice(p + 4, p + 80)).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufffd]/g, '').trim().slice(0, 18);
    return { mode, cloth, hall, cue, who, balls, shot: s, end: d.getUint32(p) };
  } catch { return null; }
}

/**
 * Montagem: onde a jogada merece câmera lenta e quem é a estrela. Devolve o ritmo do tempo em cada
 * instante e o assunto da câmera.
 */
export interface Cut { marks: number[]; hero: number; hit: { t: number; x: number; y: number } | null; end: number }
export function cutOf(sim: SimResult): Cut {
  const evs = [...sim.events].sort((a, b) => a.t - b.t);
  const h = evs.find((e) => e.k === 'bb' && (e.a === 0 || e.b === 0));
  const pots = evs.filter((e) => e.k === 'pocket' && e.a !== 0);
  const out = evs.find((e) => e.k === 'out');
  const hit = h?.k === 'bb' ? { t: h.t, x: h.x, y: h.y } : null;
  const hero = pots[0]?.k === 'pocket' ? pots[0].a : out?.k === 'out' ? out.a : h?.k === 'bb' ? (h.a === 0 ? h.b : h.a) : 0;
  const marks = [...(hit ? [hit.t] : []), ...pots.slice(0, 3).map((e) => e.t), ...(out ? [out.t] : [])].sort((a, b) => a - b);
  return { marks, hero, hit, end: Math.min(sim.duration, Math.max(marks.at(-1) ?? 0, 0.4) + 2.2) };
}

const smooth = (x: number) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
/** Quanto o tempo da jogada anda por segundo de verdade. */
export function pace(c: Cut, t: number, slow: boolean): number {
  if (!slow) return 1;
  let near = 0;
  for (const m of c.marks) near = Math.max(near, smooth(1 - Math.max(0, m - 0.16 - t, t - m - 0.12) / 0.16));
  const last = c.marks.at(-1) ?? 0;
  return t > last + 0.5 ? 1.5 : 1 - 0.82 * near;
}
