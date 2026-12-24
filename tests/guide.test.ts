import { describe, expect, it } from 'vitest';
import { aimGuide, SHORT, type Band } from '../src/game/guide';
import { simulate, type BallPos, type Shot } from '../src/physics/sim';
import { tableGeometry } from '../src/physics/table';

const g = tableGeometry('pool'), R = g.spec.R, D = R * 2;
const shot = (dx: number, dy: number, speed = 2, a = 0, b = 0): Shot => { const l = Math.hypot(dx, dy); return { dx: dx / l, dy: dy / l, speed, a, b, ce: 1, se: 0 }; };
const len = (b: Band) => b.pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - b.pts[i].x, p.y - b.pts[i].y), 0);
const end = (b: Band) => b.pts[b.pts.length - 1];

describe('linhas de mira', () => {
  const balls: BallPos[] = [{ id: 0, x: -0.6, y: 0 }, { id: 3, x: 0.2, y: R }];
  it('parcial: faixa até o contato e duas curtas de 2 diâmetros', () => {
    const v = aimGuide('pool', balls, shot(1, 0), false);
    expect(v.first).toBe(3);
    expect(v.bands.map((b) => b.fade)).toEqual(['rise', 'melt', 'melt']);
    expect(v.bands[1].fan).toBe(true);
    for (const b of v.bands.slice(1)) expect(len(b)).toBeCloseTo(SHORT * D, 6);
    // Anel da branca encostado na bola visada.
    expect(v.rings).toHaveLength(1);
    expect(Math.hypot(v.rings[0].x - 0.2, v.rings[0].y - R)).toBeCloseTo(D, 4);
    expect(end(v.bands[0]).x).toBeCloseTo(v.rings[0].x, 4);
  });
  it('parcial: na tabela para, com anel e reflexo curto', () => {
    const v = aimGuide('pool', [balls[0]], shot(0.3, 1), false);
    expect(v.first).toBe(null);
    expect(v.bands).toHaveLength(2);
    expect(v.bands[1].fade).toBe('melt');
    const [p, q] = [v.bands[1].pts[0], end(v.bands[1])];
    expect(q.y).toBeLessThan(p.y);
    expect(v.rings).toHaveLength(1);
  });
  it('completa: leva a visada até a caçapa e diz qual é', () => {
    const p = g.pockets.findIndex((q) => q.x > 1 && q.y > 0.4), k = g.pockets[p], o = { id: 5, x: 0.7, y: 0.1 };
    const l = Math.hypot(k.mx - o.x, k.my - o.y), gh = { x: o.x - ((k.mx - o.x) / l) * D, y: o.y - ((k.my - o.y) / l) * D };
    const c = { id: 0, x: gh.x - 0.5, y: gh.y - 0.1 };
    const v = aimGuide('pool', [c, o], shot(gh.x - c.x, gh.y - c.y, 2.5), true);
    expect(v.pocket).toBe(p);
    expect(len(v.bands[1])).toBeGreaterThan(l * 0.8);
  });
  it('completa: concorda com a tacada de verdade', () => {
    const s = shot(1, 0.02, 1.9), v = aimGuide('pool', balls, s, true), r = simulate('pool', balls, s);
    const e = r.events.find((q) => q.k === 'bc' && q.a === 3);
    const tip = end(v.bands[1]);
    expect(e && 'x' in e && Math.hypot(e.x - tip.x, e.y - tip.y)).toBeLessThan(R * 1.05);
  });
  it('aguenta qualquer direção numa mesa cheia, sem número inválido e rápido', () => {
    const full: BallPos[] = [{ id: 0, x: g.headX, y: 0 }];
    for (let r = 0, id = 1; r < 5; r++) for (let k = 0; k <= r; k++) full.push({ id: id++, x: g.footX + r * D * 0.8661, y: (k - r / 2) * D * 1.0001 });
    const t = performance.now();
    for (let i = 0; i < 720; i++) {
      const a = (i / 720) * Math.PI * 2;
      const v = aimGuide('pool', full, shot(Math.cos(a), Math.sin(a), 0.2 + (i % 9), Math.sin(i) * 0.3, Math.cos(i) * 0.3), i % 2 === 0);
      for (const b of v.bands) for (const p of b.pts) if (!Number.isFinite(p.x + p.y)) throw new Error('ponto inválido em ' + i);
    }
    expect((performance.now() - t) / 720).toBeLessThan(6);
  });
});
