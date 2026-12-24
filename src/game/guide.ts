/**
 * O que a mira mostra, em metros sobre o pano. As duas regras usam o mesmo desenho; muda só o alcance:
 *  - parcial: até o primeiro contato, e dali duas faixas curtas de 2 diâmetros;
 *  - completa: tabelas da branca, a bola visada até a caçapa ou a tabela, e a branca depois do contato.
 * As direções vêm da simulação de verdade, com efeito, inclinação e atrito entre as bolas.
 */
import { sampleTrack, simulate, St, type BallPos, type Sample, type Shot, type SimEvent, type SimResult, type Track } from '../physics/sim';
import { tableGeometry, type TableKind } from '../physics/table';

export interface Pt { x: number; y: number }
/** Como a força da faixa varia ao longo dela. */
export type Fade =
  /** Nasce quase invisível e chega cheia ao contato. */
  | 'rise'
  /** Constante, entre uma tabela e outra. */
  | 'hold'
  /** Some por igual até a ponta. */
  | 'melt'
  /** Firme, e some só no trecho final. */
  | 'late';
export interface Band { pts: Pt[]; fade: Fade; /** Abre em leque, como a dúvida de quem mira. */ fan: boolean }
export interface GuideView {
  bands: Band[];
  /** Anéis no pano: onde a branca (ou a visada) vai estar no contato. */
  rings: Pt[];
  /** Bola visada: ganha anel embaixo e contorno pulsando. */
  target: { id: number; x: number; y: number } | null;
  legal: boolean;
  /** Mira de outra pessoa: mais discreta. */
  dim: boolean;
}
export interface Guide extends Omit<GuideView, 'legal' | 'dim'> {
  /** Primeira bola tocada. */
  first: number | null;
  /** Caçapa para onde a visada está indo. */
  pocket: number | null;
}

/** Alcance das faixas curtas, em diâmetros a partir do centro da bola. */
export const SHORT = 2;
const AFTER = 0.95, BANKS = 3;

const blank = (): Sample => ({ x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, st: St.Rest });
const o = blank();

/** Pontos do caminho entre dois instantes, com mais amostras onde ele pode curvar. */
function walk(tr: Track[], t0: number, t1: number, limit = Infinity): { pts: Pt[]; len: number } {
  const pts: Pt[] = [];
  let len = 0;
  for (let i = 0; i < tr.length && len < limit; i++) {
    const a = Math.max(t0, tr[i].t), b = Math.min(t1, tr[i + 1]?.t ?? t1);
    if (b <= a) continue;
    const n = tr[i].st === St.Slide || tr[i].st === St.Air ? 14 : 3;
    for (let k = pts.length ? 1 : 0; k <= n; k++) {
      // Instante levemente antes do fim, para não ler o trecho seguinte.
      sampleTrack(tr, Math.max(a + (k ? 0 : 1e-9), Math.min(a + ((b - a) * k) / n, b - 1e-9)), o);
      const q = pts[pts.length - 1], d = q ? Math.hypot(o.x - q.x, o.y - q.y) : 0;
      if (q && d < 1e-5) continue;
      if (len + d >= limit && q) {
        const f = (limit - len) / d;
        pts.push({ x: q.x + (o.x - q.x) * f, y: q.y + (o.y - q.y) * f });
        len = limit;
        break;
      }
      len += d;
      pts.push({ x: o.x, y: o.y });
    }
  }
  return { pts, len };
}
const ray = (x: number, y: number, vx: number, vy: number, l: number): Pt[] => {
  const v = Math.hypot(vx, vy);
  return Array.from({ length: 5 }, (_, i) => ({ x: x + (vx / v) * l * (i / 4), y: y + (vy / v) * l * (i / 4) }));
};
const at = (tr: Track[], t: number) => ({ ...sampleTrack(tr, t, o) });

export function aimGuide(kind: TableKind, balls: BallPos[], shot: Shot, full: boolean): Guide {
  const g = tableGeometry(kind), D = g.spec.R * 2;
  const sim = simulate(kind, balls, shot, { stopAtFirstHit: true, maxEvents: 60 });
  const tr = sim.tracks[sim.ids.indexOf(0)];
  const out: Guide = { bands: [], rings: [], target: null, first: null, pocket: null };
  const hit = sim.events.find((e) => e.k === 'bb');
  const stop = sim.events.find((e) => (e.k === 'pocket' || e.k === 'out') && e.a === 0);
  const end = Math.min(hit?.t ?? Infinity, stop?.t ?? Infinity, sim.duration, 8);
  const rails = sim.events.filter((e): e is Extract<SimEvent, { k: 'bc' }> => e.k === 'bc' && e.a === 0 && !e.frozen && e.t < end);
  const last = full ? rails.slice(0, BANKS) : rails.slice(0, 1);

  let from = 0;
  for (const [i, r] of last.entries()) {
    out.bands.push({ pts: walk(tr, from, r.t).pts, fade: i ? 'hold' : 'rise', fan: false });
    const p = at(tr, Math.max(0, r.t - 1e-9));
    out.rings.push({ x: p.x, y: p.y });
    from = r.t;
  }
  // Depois da última tabela mostrada: faixa curta, ou segue até o contato.
  if (last.length && (!full || rails.length > BANKS)) {
    const v = at(tr, from + 1e-6);
    if (Math.hypot(v.vx, v.vy) > 0.02) out.bands.push({ pts: ray(v.x, v.y, v.vx, v.vy, SHORT * D * (full ? 2 : 1)), fade: 'melt', fan: false });
    return out;
  }
  const lead = walk(tr, from, end);
  if (lead.pts.length > 1) out.bands.push({ pts: lead.pts, fade: hit ? (last.length ? 'hold' : 'rise') : last.length ? 'late' : 'rise', fan: false });
  if (!hit || hit.k !== 'bb' || hit.t > end) {
    const p = lead.pts[lead.pts.length - 1];
    if (p && !last.length) out.rings.push(p);
    return out;
  }

  const first = hit.a === 0 ? hit.b : hit.a, oi = sim.ids.indexOf(first), ot = sim.tracks[oi];
  const c = at(tr, Math.max(0, hit.t - 1e-9)), b = at(ot, hit.t + 1e-9);
  out.first = first;
  out.rings.push({ x: c.x, y: c.y });
  out.target = { id: first, x: b.x, y: b.y };
  // Contato em grupo: a velocidade final aparece no último trecho.
  const lo = ot[ot.length - 1], lc = tr[tr.length - 1];
  const vx = lo.vx || b.vx, vy = lo.vy || b.vy, v = Math.hypot(vx, vy), w = Math.hypot(lc.vx, lc.vy);
  if (v > 1e-4) {
    let bd = 0.12;
    g.pockets.forEach((p, i) => {
      const rx = p.mx - b.x, ry = p.my - b.y, al = (rx * vx + ry * vy) / v, off = Math.abs(rx * vy - ry * vx) / v;
      if (al > 0 && off < bd) { bd = off; out.pocket = i; }
    });
  }
  if (!full) {
    if (v > 1e-4) out.bands.push({ pts: ray(b.x, b.y, vx, vy, SHORT * D), fade: 'melt', fan: true });
    if (w > 0.02) out.bands.push({ pts: ray(c.x, c.y, lc.vx, lc.vy, SHORT * D), fade: 'melt', fan: false });
    return out;
  }
  const long = simulate(kind, balls, shot, { maxEvents: 160 });
  if (v > 1e-4) follow(out, long, oi, first, hit.t, D, 3);
  if (w > 0.02) follow(out, long, sim.ids.indexOf(0), 0, hit.t, D, AFTER);
  return out;
}

/** Segue uma bola do contato até o que a parar primeiro: caçapa, tabela, outra bola ou o alcance. */
function follow(out: Guide, sim: SimResult, i: number, id: number, t: number, D: number, limit: number) {
  const tr = sim.tracks[i];
  const e = sim.events.find((q) => q.t > t + 1e-5 && ((q.k === 'bb' && (q.a === id || q.b === id)) || ((q.k === 'pocket' || q.k === 'out' || (q.k === 'bc' && !q.frozen)) && q.a === id)));
  const stop = e?.t ?? sim.duration;
  const { pts, len } = walk(tr, t, stop, limit);
  if (pts.length < 2) return;
  const reached = !!e && len < limit;
  out.bands.push({ pts, fade: reached ? 'hold' : 'late', fan: false });
  if (!reached) return;
  if (e.k === 'pocket') { if (id) out.pocket = e.p; return; }
  if (e.k === 'out') return;
  out.rings.push(pts[pts.length - 1]);
  if (e.k !== 'bc') return;
  const v = at(tr, stop + 1e-6);
  if (Math.hypot(v.vx, v.vy) > 0.05) out.bands.push({ pts: ray(v.x, v.y, v.vx, v.vy, SHORT * D), fade: 'melt', fan: false });
}
