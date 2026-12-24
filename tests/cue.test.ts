import { describe, expect, it } from 'vitest';
import { tableGeometry } from '../src/physics/table';
import { BACK, CUE_LENGTH, cueRadius, FRAME, minElevation } from '../src/rules/cue';
import { CABINET, ROOM, stepLoose, type Loose } from '../src/render/loose';
import { rng } from '../src/rules/common';

const g = tableGeometry('pool');
const { L, W, R, noseH } = g.spec;
const deg = (r: number) => (r * 180) / Math.PI;

/** Menor folga entre o corpo do taco e a mesa/bolas, amostrando o taco inteiro. */
function gap(x: number, y: number, dx: number, dy: number, b: number, el: number, balls: { id: number; x: number; y: number }[]) {
  let worst = Infinity;
  const c = Math.cos(el), t = Math.tan(el);
  for (let s = R; s < CUE_LENGTH * c + 0.02; s += 0.002) {
    const px = x - dx * s, py = y - dy * s;
    const under = R + (R * b) / c + s * t - cueRadius(s) / c;
    const out = Math.max(Math.abs(px) - L / 2, Math.abs(py) - W / 2);
    const inside = Math.max(Math.abs(px) - L / 2, Math.abs(py) - W / 2) <= FRAME;
    if (out >= 0 && inside) worst = Math.min(worst, under - (out < 0.006 ? noseH : out < BACK ? noseH + 0.0035 : noseH + 0.006));
    for (const o of balls) {
      const d = Math.hypot(o.x - px, o.y - py);
      if (d < R) worst = Math.min(worst, under - (R + Math.sqrt(R * R - d * d)));
    }
  }
  return worst;
}

describe('taco', () => {
  it('nunca atravessa tabela nem bola, em milhares de posições', () => {
    const r = rng(5);
    let worst = Infinity;
    for (let i = 0; i < 4000; i++) {
      const x = (r() - 0.5) * (L - 2 * R), y = (r() - 0.5) * (W - 2 * R), a = r() * 7, b = (r() - 0.5) * 0.9;
      const balls = Array.from({ length: 8 }, (_, k) => ({ id: k + 1, x: (r() - 0.5) * (L - 2 * R), y: (r() - 0.5) * (W - 2 * R) })).filter((o) => Math.hypot(o.x - x, o.y - y) > 2 * R);
      const dx = Math.cos(a), dy = Math.sin(a), el = minElevation(g, balls, x, y, dx, dy, b);
      if (el < 1.19) worst = Math.min(worst, gap(x, y, dx, dy, b, el, balls));
    }
    expect(worst).toBeGreaterThan(-0.0015);
  });

  it('inclina cada vez mais perto da tabela e alivia batendo em cima', () => {
    const at = (d: number, b = 0) => deg(minElevation(g, [], -L / 2 + d, 0, 1, 0, b));
    expect(at(0.6)).toBeGreaterThan(1.5);
    expect(at(0.3)).toBeGreaterThan(4);
    expect(at(0.1)).toBeGreaterThan(14);
    expect(at(R)).toBeGreaterThan(28);
    expect(at(R, 0.5)).toBeLessThan(at(R) - 12);
    expect(at(2.2)).toBe(0);
  });
});

describe('bola fora da mesa', () => {
  it('fica dentro da sala em qualquer direção e velocidade, e para no chão', () => {
    const r = rng(9);
    let over = -Infinity;
    const solids = [{ x: 0, y: 0, hx: L / 2 + FRAME, hy: W / 2 + FRAME, top: noseH + 0.006 }, CABINET];
    for (let i = 0; i < 400; i++) {
      const a = r() * 7, v = 0.3 + r() * 9;
      const b: Loose = { x: Math.sign(r() - 0.5) * (L / 2 + 0.1), y: (r() - 0.5) * W, z: 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: r() * 2, R, wx: 0, wy: 0, age: 0 };
      for (let t = 0; t < 40; t += 1 / 30) {
        stepLoose(b, 1 / 30, solids, () => {});
        over = Math.max(over, Math.abs(b.x) - (ROOM.x - R), Math.abs(b.y) - (ROOM.y - R), ROOM.floor + R - b.z);
      }
      expect(Math.hypot(b.vx, b.vy, b.vz)).toBeLessThan(0.2);
    }
    expect(over).toBeLessThan(1e-9);
  });
});
