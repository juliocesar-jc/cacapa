import { describe, expect, it } from 'vitest';
import { trickOf } from '../src/ai/magic';
import { cuePose, TIP_R } from '../src/render/cue';
import { simulate, type BallPos, type Shot } from '../src/physics/sim';
import { tableGeometry } from '../src/physics/table';

const g = tableGeometry('pool'), R = g.spec.R, hy = g.spec.W / 2 - R;
const hit = (ang: number, speed: number, a = 0, b = 0, el = 0): Shot => ({ dx: Math.cos(ang), dy: Math.sin(ang), speed, a, b, ce: Math.cos(el), se: Math.sin(el) });
/** Procura o ângulo em que a bola cai, varrendo em volta de `ang`. */
function find(balls: BallPos[], ang: number, w: number, shot: (a: number) => Shot) {
  for (let k = 0; k <= 200; k++) for (const s of [1, -1]) { const sim = simulate('pool', balls, shot(ang + (s * k * w) / 200)), t = trickOf(sim, g); if (t) return t; }
  return null;
}

describe('truques', () => {
  it('tacada reta não é truque', () => {
    const p = g.pockets.find((q) => q.x > 0.5)!, bx = p.mx - 0.3, by = p.my + (p.my > 0 ? -0.3 : 0.3), u = Math.atan2(p.my - by, p.mx - bx);
    const sim = simulate('pool', [{ id: 0, x: bx - 0.4 * Math.cos(u), y: by - 0.4 * Math.sin(u) }, { id: 3, x: bx, y: by }], hit(u, 2));
    expect(sim.events.some((e) => e.k === 'pocket' && e.a === 3)).toBe(true);
    expect(trickOf(sim, g)).toBeNull();
  });
  it('reconhece tabela, combinada e branca pela tabela', () => {
    const side = g.pockets.find((p) => Math.abs(p.x) < 0.1 && p.y < 0)!;
    // Bola perto do meio, mandada na tabela de cima para cair na caçapa do meio de baixo.
    const t = { id: 3, x: 0.3, y: 0.1 }, mx = side.mx, my = 2 * hy - side.my, u = Math.atan2(my - t.y, mx - t.x);
    const cue = { id: 0, x: t.x - 0.4 * Math.cos(u), y: t.y - 0.4 * Math.sin(u) };
    expect(find([cue, t], u, 0.12, (a) => hit(a, 3))?.kind).toMatch(/tabela|duasTabelas/i);
    const c = g.pockets.find((p) => p.x > 0.5 && p.y > 0)!, v = Math.atan2(c.my - 0.2, c.mx - 0.8);
    const b2 = { id: 4, x: 0.8, y: 0.2 }, b1 = { id: 3, x: 0.8 - Math.cos(v) * 0.12, y: 0.2 - Math.sin(v) * 0.12 };
    expect(find([{ id: 0, x: 0.8 - Math.cos(v) * 0.5, y: 0.2 - Math.sin(v) * 0.5 }, b1, b2], v, 0.03, (a) => hit(a, 3))?.kind).toMatch(/combinada|dupla/);
  });
});

describe('taco e ponto do efeito', () => {
  it('o eixo do taco passa exatamente pelo ponto escolhido, em qualquer direção e inclinação', () => {
    for (const el of [0, 0.1, 0.6, 1.1]) for (const ang of [0, 1, 2.4, -2]) for (const [a, b] of [[0, 0], [0.45, 0], [-0.3, 0.3], [0, -0.5], [0.35, -0.35]]) {
      const dx = Math.cos(ang), dy = Math.sin(ang), ce = Math.cos(el), se = Math.sin(el);
      const p = cuePose({ x: 0.2, y: -0.1, dx, dy, el, a, b, pull: 0 }, R);
      // Ponto (a, b) na superfície: direita = (dy, -dx), cima perpendicular ao taco.
      const d = Math.sqrt(1 - a * a - b * b), q = [0.2 + R * (a * dy + b * se * dx - d * ce * dx), -0.1 + R * (-a * dx + b * se * dy - d * ce * dy), R + R * (b * ce + d * se)];
      expect(Math.hypot(p.x - q[0], p.y - q[1], p.z - q[2])).toBeLessThan(1e-9);
      expect(Math.hypot(q[0] - 0.2, q[1] + 0.1, q[2] - R)).toBeCloseTo(R, 9);
      expect(Math.hypot(p.ux, p.uy, p.uz)).toBeCloseTo(1, 9);
    }
    expect(TIP_R).toBeLessThan(R / 3);
  });
  it('o lado do desenho é o lado da física: efeito à direita abre a branca para a direita na tabela', () => {
    const run = (a: number) => simulate('pool', [{ id: 0, x: 0.5, y: 0 }], hit(Math.PI / 2, 2, a)).final[0].x;
    const p = cuePose({ x: 0, y: 0, dx: 0, dy: 1, el: 0, a: 0.4, b: 0, pull: 0 }, R);
    expect(p.x).toBeGreaterThan(0);
    expect(run(0.4)).toBeGreaterThan(run(0) + 0.05);
  });
});
