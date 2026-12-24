import { describe, expect, it } from 'vitest';
import { CUES, hz, melody, solo } from '../src/audio/music';

const SR = 48000;
/** Força de uma frequência no trecho. */
function level(d: Float32Array, f: number, from: number, n: number) {
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((6.283185307 * i) / n), a = (6.283185307 * f * i) / SR; re += d[from + i] * w * Math.cos(a); im += d[from + i] * w * Math.sin(a); }
  return Math.hypot(re, im) / n;
}
/** Desvio da nota pedida, em centésimos de semitom. */
function cents(d: Float32Array, f: number) {
  let best = 0, top = -1;
  for (let c = -60; c <= 60; c += 2) { const l = level(d, f * Math.pow(2, c / 1200), 2400, 24000); if (l > top) { top = l; best = c; } }
  return best;
}

describe('avisos e musiquinhas', () => {
  it('lá 4 é 440 Hz e os sustenidos contam', () => { expect(hz('A4')).toBeCloseTo(440, 6); expect(hz('F#5')).toBeCloseTo(739.99, 1); });
  it('violão e vibrafone tocam afinados', () => {
    for (const n of ['D2', 'G2', 'D3', 'A3', 'F#4', 'E5']) expect(Math.abs(cents(solo('violao', n, SR), hz(n))), `violão ${n}`).toBeLessThanOrEqual(6);
    for (const n of ['A4', 'D5', 'D6']) expect(Math.abs(cents(solo('vibrafone', n, SR), hz(n))), `vibrafone ${n}`).toBeLessThanOrEqual(4);
  });
  it('todo aviso é limpo: sem NaN, pico em 1, começo e fim sem estalo', () => {
    for (const q of CUES) {
      const d = melody(q, SR);
      expect(d.every(Number.isFinite), q).toBe(true);
      expect(Math.max(...[...Array(100)].map((_, i) => Math.max(...d.subarray((i * d.length) / 100, ((i + 1) * d.length) / 100).map(Math.abs)))), q).toBeCloseTo(1, 5);
      expect(Math.abs(d[0]), q).toBeLessThan(0.02);
      expect(Math.max(...d.slice(-200).map(Math.abs)), q).toBeLessThan(0.01);
    }
  });
  it('o que se repete é curto; vitória e derrota são frases diferentes', () => {
    for (const q of ['tick', 'msg', 'pop'] as const) expect(melody(q, SR).length / SR).toBeLessThan(0.35);
    expect(melody('title', SR).length).toBeGreaterThan(melody('win', SR).length);
    expect(melody('win', SR).length).not.toBe(melody('lose', SR).length);
  });
});
