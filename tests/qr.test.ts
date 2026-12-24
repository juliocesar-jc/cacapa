import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { qrPath } from '../src/ui/qr';

/** Pinta o desenho do convite (módulos, alvos e a bola no meio) em pixels, como a câmera veria. */
function raster(text: string, k = 8) {
  const { d, size, hole } = qrPath(text), n = (size + 8) * k, px = new Uint8ClampedArray(n * n * 4).fill(255);
  const runs = [...d.matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)a/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3] }));
  const dark = (x: number, y: number) => {
    const r = Math.hypot(x - size / 2, y - size / 2) / (hole - 0.5);
    if (r <= 1) return r > 0.56;
    for (const [ex, ey] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      const q = Math.max(Math.abs(x - ex - 3.5), Math.abs(y - ey - 3.5));
      if (q < 3.5) return q > 2.5 || q < 1.5;
    }
    return runs.some((s) => y >= s.y && y < s.y + 0.9 && x >= s.x - 0.45 && x < s.x + s.w + 0.45);
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (dark((i + 0.5) / k - 4, (j + 0.5) / k - 4)) px.set([23, 17, 13], (j * n + i) * 4);
  return jsQR(px, n, n)?.data;
}

describe('QR code do convite', () => {
  it('é lido de volta, com a bola no meio, para qualquer mesa', () => {
    for (const c of ['7K2MXQ', 'AAAAAA', 'ZZZZ99', '234567']) for (const base of ['https://jogacacapa.vercel.app/', 'http://localhost:4517/?net=local']) {
      const url = `${base}#/m/${c}`;
      expect(raster(url)).toBe(url);
    }
  });
});
