import { describe, expect, it } from 'vitest';
import { gain, Release, Speed } from '../src/game/steer';

const deg = (r: number) => (r * 180) / Math.PI;
describe('ganho da mira', () => {
  it('devagar é fino o bastante para a janela de 0,2° caber em 10 px', () => { expect(deg(gain('touch', 20)) * 10).toBeLessThanOrEqual(0.2001); });
  it('nunca cai quando o dedo acelera', () => {
    for (const c of ['touch', 'mouse', 'wheel'] as const) for (const s of [0.3, 1, 2]) for (let v = 0, last = 0; v < 4000; v += 10) { const g = gain(c, v, s); if (s >= 1) expect(g).toBeGreaterThanOrEqual(last - 1e-12); expect(g).toBeGreaterThan(0); last = g; }
  });
  it('a sensibilidade não mexe no ajuste fino', () => { expect(gain('touch', 10, 2)).toBe(gain('touch', 10, 0.3)); expect(gain('touch', 900, 2)).toBeGreaterThan(gain('touch', 900, 1)); });
  it('um evento isolado não dispara a velocidade', () => { const s = new Speed(); s.reset(0); for (let t = 16; t < 400; t += 16) s.add(0.5, t); expect(s.add(4, 400)).toBeLessThan(120); });
});
describe('soltar o dedo', () => {
  const run = (pts: [number, number, number][], up: number) => { const r = new Release(); for (const [t, x, a] of pts) r.add(t, x, 0, a); return r.undo(up); };
  it('desfaz o tremor do fim', () => { expect(run([[0, 0, 0], [100, 40, 1], [250, 41, 1.1], [265, 43, 1.2]], 270)).toBeCloseTo(1, 9); });
  it('respeita movimento de verdade', () => { expect(run([[0, 0, 0], [40, 20, 1], [80, 40, 2]], 85)).toBe(null); });
  it('respeita quem parou e só depois soltou', () => { expect(run([[0, 0, 0], [40, 2, 1]], 600)).toBe(null); });
});
