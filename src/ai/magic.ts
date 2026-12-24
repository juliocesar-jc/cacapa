/**
 * Bruxaria: tacadas de efeito visual. Aqui se geram as ideias pela geometria (tabela, branca pela
 * tabela, combinada, massé, salto) e se reconhece, numa tacada já simulada, que truque aconteceu.
 * Quem decide se vale jogar é o `bot`, depois de simular cada ideia com as regras reais.
 */
import { St, type BallPos, type SimResult } from '../physics/sim';
import type { TableGeometry } from '../physics/table';

const hyp = (x: number, y: number) => Math.sqrt(x * x + y * y);

export type TrickKind = 'tabela' | 'duasTabelas' | 'brancaTabela' | 'combinada' | 'carambola' | 'salto' | 'curva' | 'dupla' | 'recuo';
export interface Trick { kind: TrickKind; ball: number; /** 0 a 1: o quanto a mesa vai comentar. */ wow: number }

const WOW: Record<TrickKind, number> = { recuo: 0.3, dupla: 0.55, combinada: 0.6, tabela: 0.7, carambola: 0.75, brancaTabela: 0.8, curva: 0.9, salto: 0.95, duasTabelas: 1 };

/** Que truque foi esse? `null` para tacada comum. */
export function trickOf(sim: SimResult, g: TableGeometry): Trick | null {
  const evs = [...sim.events].sort((a, b) => a.t - b.t), R = g.spec.R;
  const pots = evs.filter((e) => e.k === 'pocket' && e.a !== 0);
  if (!pots.length || evs.some((e) => (e.k === 'pocket' || e.k === 'out') && e.a === 0)) return null;
  const hit = evs.find((e) => e.k === 'bb' && (e.a === 0 || e.b === 0));
  if (!hit || hit.k !== 'bb') return null;
  const first = hit.a === 0 ? hit.b : hit.a;
  // Bico da caçapa não é tabela.
  const railsOf = (id: number, from: number, to: number) => evs.filter((e) => e.k === 'bc' && e.a === id && !e.frozen && e.t > from && e.t < to && g.pockets.every((p) => hyp(p.x - e.x, p.y - e.y) > p.r + 2.4 * R)).length;
  let best: Trick | null = null;
  const add = (kind: TrickKind, ball: number, extra = 0) => { const wow = Math.min(1, WOW[kind] + extra); if (!best || wow > best.wow) best = { kind, ball, wow }; };

  for (const p of pots) {
    if (p.k !== 'pocket') continue;
    const id = p.a, rails = railsOf(id, 0, p.t);
    if (rails >= 2) add('duasTabelas', id); else if (rails === 1) add('tabela', id);
    if (id !== first) add(evs.some((e) => e.k === 'bb' && e.t < p.t && ((e.a === 0 && e.b === id) || (e.b === 0 && e.a === id))) ? 'carambola' : 'combinada', id);
  }
  if (pots.length > 1) add('dupla', pots[0].k === 'pocket' ? pots[0].a : first);

  const kick = railsOf(0, 0, hit.t);
  if (kick) add('brancaTabela', first, kick > 1 ? 0.2 : 0);
  const cue = sim.tracks[sim.ids.indexOf(0)], before = cue.filter((q) => q.t < hit.t);
  // Voou alto o bastante para passar por cima de uma bola?
  if (before.some((q) => q.st === St.Air && q.vz > 0 && (q.vz * q.vz) / 19.62 > R * 1.2)) add('salto', first);
  else if (!kick) {
    // Curva: a branca se afasta da reta entre a saída e o contato.
    const a = cue[0], dx = hit.x - a.x, dy = hit.y - a.y, l = hyp(dx, dy) || 1;
    if (before.some((q) => Math.abs((q.x - a.x) * dy - (q.y - a.y) * dx) / l > R * 0.8)) add('curva', first);
  }
  // Recuo: a branca volta muito depois de bater.
  const a = cue[0], end = sim.final.find((b) => b.id === 0);
  if (end && !railsOf(0, hit.t, Infinity)) {
    const ux = hit.x - a.x, uy = hit.y - a.y, l = hyp(ux, uy) || 1;
    const back = ((hit.x - end.x) * ux + (hit.y - end.y) * uy) / l;
    if (back > 0.55) add('recuo', first);
  }
  return best;
}

export interface Idea { ang: number; speeds: number[]; tips: [number, number][]; els: number[]; /** Largura da varredura de ângulo, em radianos. */ sweep: number; ball: number; pocket: number }

const clear = (balls: readonly BallPos[], ax: number, ay: number, bx: number, by: number, w: number, skip: readonly number[]) => {
  const dx = bx - ax, dy = by - ay, l = hyp(dx, dy) || 1e-9, ux = dx / l, uy = dy / l;
  return balls.every((b) => {
    if (skip.includes(b.id)) return true;
    const rx = b.x - ax, ry = b.y - ay, a = rx * ux + ry * uy;
    return a <= 0 || a >= l || Math.abs(rx * uy - ry * ux) >= w;
  });
};

/** Ideias de truque para bater primeiro numa bola de `targets`, das mais prováveis para as menos. */
export function ideas(g: TableGeometry, balls: readonly BallPos[], cue: BallPos, targets: readonly number[], air: boolean): Idea[] {
  const { L, W, R } = g.spec, hx = L / 2 - R, hy = W / 2 - R, D = 2 * R;
  const inside = (x: number, y: number) => Math.abs(x) <= hx && Math.abs(y) <= hy;
  const rest = balls.filter((b) => b.id !== 0);
  const out: (Idea & { hard: number })[] = [];
  const mouth = g.pockets.map((q) => ({ x: q.mx * 0.7 + q.x * 0.3, y: q.my * 0.7 + q.y * 0.3 }));
  const rails: ((x: number, y: number) => [number, number])[] = [(x, y) => [2 * hx - x, y], (x, y) => [-2 * hx - x, y], (x, y) => [x, 2 * hy - y], (x, y) => [x, -2 * hy - y]];
  /** Onde a reta de (x, y) até o espelho cruza a tabela `k`. */
  const cross = (k: number, x: number, y: number, mx: number, my: number): [number, number] => {
    const q = k === 0 ? (hx - x) / (mx - x) : k === 1 ? (-hx - x) / (mx - x) : k === 2 ? (hy - y) / (my - y) : (-hy - y) / (my - y);
    return [x + (mx - x) * q, y + (my - y) * q];
  };
  const nearPocket = (x: number, y: number) => g.pockets.some((p) => hyp(p.x - x, p.y - y) < p.r + 3 * R);
  /** Ponto onde a branca precisa estar para mandar `t` na direção de (x, y). */
  const ghost = (t: { x: number; y: number }, x: number, y: number) => { const l = hyp(x - t.x, y - t.y) || 1e-9; return { x: t.x - ((x - t.x) / l) * D, y: t.y - ((y - t.y) / l) * D, ux: (x - t.x) / l, uy: (y - t.y) / l }; };
  const cut = (gx: number, gy: number, ux: number, uy: number, fx: number, fy: number) => ((gx - fx) * ux + (gy - fy) * uy) / (hyp(gx - fx, gy - fy) || 1e-9);

  for (const id of targets) {
    const t = rest.find((b) => b.id === id);
    if (!t) continue;
    mouth.forEach((m, p) => {
      // Bola visada pela tabela.
      rails.forEach((mirror, k) => {
        const [mx, my] = mirror(m.x, m.y), [bx, by] = cross(k, t.x, t.y, mx, my);
        if (!inside(bx * 0.999, by * 0.999) || nearPocket(bx, by)) return;
        const q = ghost(t, mx, my), c = cut(q.x, q.y, q.ux, q.uy, cue.x, cue.y);
        if (!inside(q.x, q.y) || c < 0.35) return;
        if (!clear(rest, t.x, t.y, bx, by, D, [id]) || !clear(rest, bx, by, m.x, m.y, D, [id]) || !clear(rest, cue.x, cue.y, q.x, q.y, D * 0.99, [id])) return;
        const d = hyp(mx - t.x, my - t.y), far = hyp(q.x - cue.x, q.y - cue.y);
        out.push({ ang: Math.atan2(q.y - cue.y, q.x - cue.x), speeds: [1.5 + 0.7 * (d + far), 2.6 + 0.9 * (d + far)], tips: [[0, 0], [0, -0.25], [0.25, 0], [-0.25, 0]], els: [0], sweep: 0.09 / Math.max(0.3, far) * 0.55, ball: id, pocket: p, hard: (d + far * 0.6) / c });
      });
      // Branca pela tabela até a bola.
      const e = ghost(t, m.x, m.y);
      if (inside(e.x, e.y) && clear(rest, t.x, t.y, m.x, m.y, D, [id])) rails.forEach((mirror, k) => {
        const [mx, my] = mirror(e.x, e.y), [bx, by] = cross(k, cue.x, cue.y, mx, my);
        if (!inside(bx * 0.999, by * 0.999) || nearPocket(bx, by) || cut(e.x, e.y, e.ux, e.uy, bx, by) < 0.4) return;
        if (!clear(rest, cue.x, cue.y, bx, by, D, []) || !clear(rest, bx, by, e.x, e.y, D * 0.99, [id])) return;
        const d = hyp(mx - cue.x, my - cue.y);
        out.push({ ang: Math.atan2(my - cue.y, mx - cue.x), speeds: [1.2 + 1.1 * d, 2.2 + 1.3 * d], tips: [[0, 0], [0.2, 0], [-0.2, 0]], els: [0], sweep: 0.05, ball: id, pocket: p, hard: 0.6 + d + hyp(m.x - t.x, m.y - t.y) });
      });
      // Combinada: `t` empurra `u` para a caçapa.
      for (const u of rest) {
        if (u.id === id) continue;
        const f = ghost(u, m.x, m.y);
        const gap = hyp(f.x - t.x, f.y - t.y);
        if (gap > 0.7 || !clear(rest, u.x, u.y, m.x, m.y, D, [u.id, id]) || !clear(rest, t.x, t.y, f.x, f.y, D * 0.98, [id, u.id])) continue;
        if (gap > 0.004 && cut(f.x, f.y, f.ux, f.uy, t.x, t.y) < 0.6) continue;
        const q = gap > 0.004 ? ghost(t, f.x, f.y) : { ...ghost(t, u.x, u.y) };
        if (!inside(q.x, q.y) || cut(q.x, q.y, q.ux, q.uy, cue.x, cue.y) < 0.4 || !clear(rest, cue.x, cue.y, q.x, q.y, D * 0.99, [id])) continue;
        const far = hyp(q.x - cue.x, q.y - cue.y);
        out.push({ ang: Math.atan2(q.y - cue.y, q.x - cue.x), speeds: [1.8 + far, 3 + 1.2 * far], tips: [[0, 0], [0, -0.3]], els: [0], sweep: 0.03 / Math.max(0.3, far), ball: u.id, pocket: p, hard: 0.5 + gap * 3 + far * 0.5 + hyp(m.x - u.x, m.y - u.y) });
      }
      // Caminho tapado: contorna com massé ou pula por cima.
      if (inside(e.x, e.y) && cut(e.x, e.y, e.ux, e.uy, cue.x, cue.y) > 0.45 && clear(rest, t.x, t.y, m.x, m.y, D, [id]) && !clear(rest, cue.x, cue.y, e.x, e.y, D * 0.99, [id])) {
        const ang = Math.atan2(e.y - cue.y, e.x - cue.x), far = hyp(e.x - cue.x, e.y - cue.y);
        if (far < 1.3) {
          for (const s of [1, -1]) out.push({ ang: ang + s * 0.16, speeds: [2.2 + far, 3.2 + 1.2 * far], tips: [[s * 0.42, -0.1], [s * 0.36, 0.25]], els: [0.5, 0.8], sweep: 0.2, ball: id, pocket: p, hard: 1.2 + far });
          if (air) out.push({ ang, speeds: [5.2, 6.6], tips: [[0, 0], [0, 0.1]], els: [0.6, 0.8], sweep: 0.03, ball: id, pocket: p, hard: 1 + far });
        }
      }
    });
  }
  return out.sort((a, b) => a.hard - b.hard);
}
