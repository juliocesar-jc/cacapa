import { describe, expect, it } from 'vitest';
import { hall, rolling, strike, type Kind } from '../src/audio/synth';

const SR = 48000;
/** Centro de massa do espectro, em Hz: quanto maior, mais brilhante. */
function bright(d: Float32Array) {
  const n = 1024, x = d.subarray(0, n);
  let a = 0, b = 0;
  for (let k = 1; k < n / 2; k += 2) {
    let re = 0, im = 0;
    for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos((6.283185 * k * i) / n); im += x[i] * Math.sin((6.283185 * k * i) / n); }
    const p = re * re + im * im;
    a += p * ((k * SR) / n); b += p;
  }
  return a / b;
}
const tail = (d: Float32Array) => { let last = 0; d.forEach((v, i) => { if (Math.abs(v) > 0.05) last = i; }); return (last / SR) * 1000; };

describe('sons da mesa', () => {
  it('toda batida é limpa: sem NaN, pico em 1 e fim em silêncio', () => {
    for (const k of ['bola', 'taco', 'tabela', 'copo', 'fundo', 'pouso', 'piso', 'madeira', 'parede'] as Kind[]) for (const v of [0.05, 1.4, 8]) {
      const d = strike(k, v, SR, 5);
      expect(d.every(Number.isFinite)).toBe(true);
      expect(Math.max(...d.map(Math.abs))).toBeCloseTo(1, 5);
      expect(Math.abs(d[d.length - 1])).toBeLessThan(0.02);
    }
  });
  it('bola com bola é seca e aguda; tabela é grave; mais força, mais brilho', () => {
    const ball = strike('bola', 3.6, SR, 1), rail = strike('tabela', 3.6, SR, 1);
    expect(tail(ball)).toBeLessThan(25);
    expect(bright(ball)).toBeGreaterThan(1800);
    expect(bright(rail)).toBeLessThan(700);
    expect(bright(strike('bola', 8, SR, 1))).toBeGreaterThan(bright(strike('bola', 0.15, SR, 1)));
  });
  it('rolar emenda sem estalo e o eco morre', () => {
    const r = rolling(SR);
    expect(Math.abs(r[0] - r[r.length - 1])).toBeLessThan(0.12);
    const h = hall(SR, 0);
    expect(Math.max(...h.slice(-2000).map(Math.abs))).toBeLessThan(0.01);
  });
});
