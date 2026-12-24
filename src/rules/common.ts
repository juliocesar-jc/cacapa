import type { BallPos, SimEvent, SimResult } from '../physics/sim';
import { St, sampleTrack } from '../physics/sim';
import { sinucaSpots, tableGeometry, type TableGeometry } from '../physics/table';
import { tableOf, type GameState, type Group, type InHand, type Mode } from './types';

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(a: T[], r: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const geo = (m: Mode): TableGeometry => tableGeometry(tableOf(m));

const RACK_GAP = 8e-5;
const S3 = 0.8660254037844386;
const S2 = 0.7071067811865476;

/** Monta fileiras a partir da marca do triângulo, com folgas minúsculas como num rack real. */
export function rackRows(m: Mode, rows: number[][], r: () => number): BallPos[] {
  const g = geo(m), d = 2 * g.spec.R + RACK_GAP;
  const out: BallPos[] = [];
  rows.forEach((row, i) => row.forEach((id, k) => {
    out.push({
      id,
      x: g.footX + i * d * S3 + r() * RACK_GAP * 0.3,
      y: (k - (row.length - 1) / 2) * d + (r() - 0.5) * RACK_GAP * 0.3,
    });
  }));
  return out;
}

export function groupOf(mode: Mode, id: number): Group | null {
  if (mode === 'bola8') return id >= 1 && id <= 7 ? 'a' : id >= 9 ? 'b' : null;
  if (mode === 'parimpar') return id <= 1 ? null : id % 2 === 1 ? 'a' : 'b';
  return null;
}

/** Bola que decide a partida nos jogos de grupo. */
export const finalBall = (m: Mode) => (m === 'parimpar' ? 1 : 8);

export const isFree = (g: TableGeometry, balls: BallPos[], x: number, y: number, skip = -1) => {
  const d = 2 * g.spec.R + 2e-5;
  return balls.every((b) => b.id === skip || (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) >= d * d);
};

export function inHandArea(m: Mode, area: InHand, x: number, y: number): boolean {
  const g = geo(m), { L, W } = g.spec, e = 1e-9;
  if (Math.abs(x) > L / 2 - g.contactR + e || Math.abs(y) > W / 2 - g.contactR + e) return false;
  if (area === 'head') return x <= g.headX + e;
  if (area === 'half') return x <= e;
  if (area === 'D') return x <= g.headX + e && (x - g.headX) * (x - g.headX) + y * y <= g.dRadius * g.dRadius + 1e-7;
  return true;
}

export const validCue = (s: GameState, x: number, y: number) =>
  !!s.inHand && inHandArea(s.mode, s.inHand, x, y) && isFree(geo(s.mode), s.balls, x, y, 0);

/** Um lugar inicial válido para a branca na mão. */
export function defaultCue(s: Pick<GameState, 'mode' | 'balls'>, area: InHand): { x: number; y: number } {
  const g = geo(s.mode);
  const balls = s.balls.filter((b) => b.id !== 0);
  const bx = area === 'D' ? g.headX - g.dRadius * 0.35 : g.headX - (area === 'head' ? 1e-6 : 0);
  // No D, começa entre a marrom e a amarela: de frente para a vermelha.
  const by = area === 'D' ? -g.dRadius * 0.5 : 0;
  for (let i = 0; i < 400; i++) {
    const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    const y = by + k * g.spec.R * 0.5;
    for (const x of [bx, bx - g.spec.R * 2.5, g.headX - 0.01, bx - 0.2, bx + 0.3, bx + 0.6]) {
      if (inHandArea(s.mode, area, x, y) && isFree(g, balls, x, y)) return { x, y };
    }
  }
  return { x: bx, y: 0 };
}

/** Recoloca uma bola na marca do triângulo, ou atrás dela na linha longitudinal. */
export function spotOnLine(m: Mode, balls: BallPos[], id: number) {
  const g = geo(m), { R, L } = g.spec, D = 2 * R + 5e-5;
  const place = (dir: 1 | -1) => {
    let x = g.footX;
    for (let guard = 0; guard < 40; guard++) {
      const hit = balls.find((b) => (b.x - x) * (b.x - x) + b.y * b.y < D * D - 1e-9);
      if (!hit) return Math.abs(x) <= L / 2 - g.contactR ? x : null;
      x = hit.x + dir * Math.sqrt(D * D - hit.y * hit.y);
    }
    return null;
  };
  const x = place(1) ?? place(-1) ?? g.footX;
  balls.push({ id, x, y: 0 });
}

/** Um palmo, como no regulamento de par ou ímpar. */
const PALM = 0.22;
/**
 * Par ou ímpar: a bola que saiu volta a um palmo da caçapa mais próxima de onde ela saiu,
 * na direção do meio da mesa. Com o lugar ocupado, vai para o próximo ponto livre dessa linha.
 */
export function spotNearPocket(m: Mode, balls: BallPos[], id: number, at: { x: number; y: number }) {
  const g = geo(m), d2 = (p: { x: number; y: number }) => (p.x - at.x) * (p.x - at.x) + (p.y - at.y) * (p.y - at.y);
  const p = g.pockets.reduce((a, b) => (d2(b) < d2(a) ? b : a));
  // Quina: na diagonal. Meio: perpendicular à tabela.
  const ux = p.x === 0 ? 0 : -Math.sign(p.x) * S2, uy = p.x === 0 ? -Math.sign(p.y) : -Math.sign(p.y) * S2;
  for (let k = 0; k < 60; k++) {
    const x = p.mx + ux * (PALM + k * 0.01), y = p.my + uy * (PALM + k * 0.01);
    if (inHandArea(m, 'any', x, y) && isFree(g, balls, x, y)) { balls.push({ id, x, y }); return; }
  }
  spotOnLine(m, balls, id);
}

/** Sinuca: a bola volta à própria marca, a outra de maior valor livre, ou ao ponto neutro. */
export function spotSinuca(balls: BallPos[], ids: number[]) {
  const g = tableGeometry('sinuca'), spots = sinucaSpots(g);
  for (const id of [...ids].sort((a, b) => b - a)) {
    const order = [id];
    for (let k = 7; k > id; k--) order.push(k);
    order.push(0);
    for (let k = id - 1; k > 0; k--) order.push(k);
    const k = order.find((q) => isFree(g, balls, spots[q].x, spots[q].y)) ?? 0;
    balls.push({ id, x: spots[k].x, y: spots[k].y });
  }
}

export interface Facts {
  firstHit: number | null;
  /** A branca tocou uma tabela antes da primeira bola. */
  railBeforeHit: boolean;
  railAfterHit: boolean;
  potted: { id: number; pocket: number }[];
  scratch: boolean;
  cueOff: boolean;
  off: { id: number; x: number; y: number }[];
  /** Bolas objeto distintas que chegaram a uma tabela (ou caíram). */
  objectsToRail: number;
}

export function readFacts(sim: SimResult): Facts {
  const f: Facts = { firstHit: null, railBeforeHit: false, railAfterHit: false, potted: [], scratch: false, cueOff: false, off: [], objectsToRail: 0 };
  const railed = new Set<number>();
  const evs = [...sim.events].sort((a, b) => a.t - b.t) as SimEvent[];
  for (const e of evs) {
    if (e.k === 'bb' && f.firstHit === null && (e.a === 0 || e.b === 0)) f.firstHit = e.a === 0 ? e.b : e.a;
    else if (e.k === 'bc') {
      if (e.a === 0 && f.firstHit === null) f.railBeforeHit = true;
      if (!e.frozen) {
        if (f.firstHit !== null) f.railAfterHit = true;
        if (e.a !== 0) railed.add(e.a);
      }
    } else if (e.k === 'pocket') {
      if (e.a === 0) f.scratch = true;
      else { f.potted.push({ id: e.a, pocket: e.p }); railed.add(e.a); f.railAfterHit = true; }
    } else if (e.k === 'out') {
      // Sair da mesa conta como chegar à tabela (WPA 2.7).
      if (f.firstHit !== null) f.railAfterHit = true;
      if (e.a === 0) f.cueOff = true;
      else { f.off.push({ id: e.a, x: e.x, y: e.y }); railed.add(e.a); }
    }
  }
  f.objectsToRail = railed.size;
  return f;
}

/** A branca saiu da área da cabeceira antes de tocar a primeira bola? */
export function crossedHeadString(sim: SimResult, headX: number): boolean {
  const i = sim.ids.indexOf(0);
  const hit = sim.events.find((e) => e.k === 'bb' && (e.a === 0 || e.b === 0));
  const end = hit ? hit.t : Infinity;
  const o = { x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, st: St.Rest };
  for (const s of sim.tracks[i]) if (s.t <= end && s.x > headX + 1e-9) return true;
  return hit ? sampleTrack(sim.tracks[i], end, o).x > headX : false;
}

/** A branca voou por cima de alguma bola antes do primeiro contato (exceto `allowed`)? */
export function jumpedOver(sim: SimResult, before: BallPos[], R: number, allowed: number[] = []): boolean {
  const i = sim.ids.indexOf(0);
  if (i < 0) return false;
  const tr = sim.tracks[i];
  const hit = sim.events.find((e) => e.k === 'bb' && (e.a === 0 || e.b === 0));
  const end = hit ? hit.t : Infinity;
  const o = { x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, st: St.Rest };
  for (let k = 0; k < tr.length; k++) {
    if (tr[k].st !== St.Air || tr[k].t >= end) continue;
    const t1 = Math.min(end, tr[k + 1]?.t ?? tr[k].t);
    for (let q = 0; q <= 40; q++) {
      sampleTrack(tr, tr[k].t + ((t1 - tr[k].t) * q) / 40, o);
      if (before.some((b) => b.id !== 0 && !allowed.includes(b.id) && (b.x - o.x) ** 2 + (b.y - o.y) ** 2 < R * R)) return true;
    }
  }
  return false;
}

/** A branca consegue tirar fino dos dois lados da bola alvo em linha reta? */
export function seesBothSides(m: Mode, balls: BallPos[], target: number): boolean {
  const g = geo(m), R = g.spec.R;
  const c = balls.find((b) => b.id === 0), t = balls.find((b) => b.id === target);
  if (!c || !t) return true;
  const dx = t.x - c.x, dy = t.y - c.y, d = Math.sqrt(dx * dx + dy * dy);
  if (d < 2 * R + 1e-3) return true;
  for (const side of [1, -1]) {
    // Trajetória tangente: passa a quase 2R do centro da bola alvo.
    const s = (side * (2 * R - 1e-4)) / d, k = Math.sqrt(1 - s * s);
    const ux = (dx * k - dy * s) / d, uy = (dy * k + dx * s) / d;
    const len = d * k;
    const blocked = (x: number, y: number, r: number) => {
      const rx = x - c.x, ry = y - c.y, a = rx * ux + ry * uy;
      if (a <= 0 || a >= len) return false;
      return Math.abs(rx * uy - ry * ux) < r;
    };
    if (balls.some((b) => b.id !== 0 && b.id !== target && blocked(b.x, b.y, 2 * R))) return false;
    if (g.arcs.some((a) => blocked(a.x, a.y, a.r + g.contactR))) return false;
  }
  return true;
}
