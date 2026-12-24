import * as THREE from 'three';
import type { Mode } from '../rules';
import { sinucaSpots, type TableGeometry } from '../physics/table';

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
};
const tex = (c: HTMLCanvasElement, repeat?: [number, number], color = true) => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
};
const rand = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const POOL_COLORS = ['#f4f0e4', '#f2b705', '#1746a2', '#d3261f', '#4b2a86', '#ee6a12', '#0c6b45', '#7c1d1d', '#141414'];
const SINUCA_COLORS = ['#f4f0e4', '#c5161d', '#f2c40a', '#0b7a45', '#6b3a1c', '#1653b8', '#ee7fa5', '#121212'];

export function ballColor(mode: Mode, id: number): string {
  if (mode === 'brasileira') return SINUCA_COLORS[id] ?? '#fff';
  return POOL_COLORS[id > 8 ? id - 8 : id] ?? '#fff';
}
export const isStripe = (mode: Mode, id: number) => mode !== 'brasileira' && id > 8;

export function ballTexture(mode: Mode, id: number): THREE.Texture {
  const [c, g] = canvas(1024, 512);
  const ivory = '#f4efe1';
  const col = ballColor(mode, id);
  g.fillStyle = isStripe(mode, id) || id === 0 ? ivory : col;
  g.fillRect(0, 0, 1024, 512);
  if (isStripe(mode, id)) { g.fillStyle = col; g.fillRect(0, 132, 1024, 248); }
  if (id === 0) {
    // Pontos vermelhos: deixam o efeito visível, como na bola de treino.
    g.fillStyle = '#b3201f';
    const dot = (u: number, v: number) => {
      const lat = (v - 0.5) * Math.PI, sx = 1 / Math.max(0.2, Math.cos(lat));
      g.beginPath();
      g.ellipse(u * 1024, v * 512, 15 * sx, 15, 0, 0, 7);
      g.fill();
    };
    for (const u of [0.0, 0.25, 0.5, 0.75, 1]) dot(u, 0.5);
    g.fillRect(0, 0, 1024, 13);
    g.fillRect(0, 499, 1024, 13);
  } else {
    for (const u of [256, 768]) {
      g.fillStyle = ivory;
      g.beginPath();
      g.arc(u, 256, 76, 0, 7);
      g.fill();
      g.fillStyle = '#16130f';
      g.font = `700 ${id > 9 ? 84 : 98}px "Instrument Sans Variable", Arial, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(id), u, 262);
      if (id === 6 || id === 9) g.fillRect(u - 26, 306, 52, 8);
    }
  }
  return tex(c);
}


export function clothTexture(g3: TableGeometry, w: number, h: number, color: string): THREE.Texture {
  const px = 2048, py = Math.round((px * h) / w);
  const [c, g] = canvas(px, py);
  g.fillStyle = color;
  g.fillRect(0, 0, px, py);
  const img = g.getImageData(0, 0, px, py), d = img.data, r = rand(4);
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 17 + (r() < 0.02 ? 9 : 0);
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const X = (x: number) => ((x + w / 2) / w) * px, Y = (y: number) => ((h / 2 - y) / h) * py, S = px / w;
  const { W } = g3.spec;
  g.strokeStyle = 'rgba(245,240,225,.42)';
  g.lineWidth = 0.0032 * S;
  g.beginPath();
  g.moveTo(X(g3.headX), Y(W / 2));
  g.lineTo(X(g3.headX), Y(-W / 2));
  g.stroke();
  g.fillStyle = 'rgba(245,240,225,.75)';
  const spot = (x: number, y: number) => { g.beginPath(); g.arc(X(x), Y(y), 0.0048 * S, 0, 7); g.fill(); };
  if (g3.spec.kind === 'sinuca') {
    g.beginPath();
    g.arc(X(g3.headX), Y(0), g3.dRadius * S, Math.PI / 2, (3 * Math.PI) / 2);
    g.stroke();
    for (const s of sinucaSpots(g3)) spot(s.x, s.y);
  } else spot(g3.footX, 0);
  return tex(c);
}

export function woodTexture(base: [number, number, number], seed: number, repeat: [number, number]): THREE.Texture {
  const [c, g] = canvas(1024, 256);
  const r = rand(seed);
  g.fillStyle = `rgb(${base})`;
  g.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 260; i++) {
    const y = r() * 256, a = r() * 0.16, dark = r() < 0.65;
    g.strokeStyle = dark ? `rgba(20,8,2,${a})` : `rgba(255,190,120,${a * 0.6})`;
    g.lineWidth = 0.5 + r() * 2.6;
    g.beginPath();
    g.moveTo(0, y);
    const k = (r() - 0.5) * 22, q = (r() - 0.5) * 22;
    g.bezierCurveTo(340, y + k, 680, y + q, 1024, y);
    g.stroke();
  }
  return tex(c, repeat);
}

/** Piso de caquinho: cacos de cerâmica vermelha com alguns amarelos e pretos. */
export function caquinhoTexture(): { map: THREE.Texture; rough: THREE.Texture } {
  const N = 512, cells = 13;
  const r = rand(21);
  const pts: { x: number; y: number; c: number[] }[] = [];
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
    const k = r();
    const c = k < 0.8 ? [126 + r() * 30, 50 + r() * 16, 38 + r() * 12] : k < 0.92 ? [186, 140 + r() * 14, 62] : [38, 34, 34];
    pts.push({ x: ((i + 0.12 + r() * 0.76) * N) / cells, y: ((j + 0.12 + r() * 0.76) * N) / cells, c });
  }
  const [c, g] = canvas(N, N), [c2, g2] = canvas(N, N);
  const A = g.createImageData(N, N), B = g2.createImageData(N, N);
  const cw = N / cells;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let d1 = 1e9, d2 = 1e9, b = 0;
    const ci = Math.floor(x / cw), cj = Math.floor(y / cw);
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) {
      const i = (ci + di + cells) % cells, j = (cj + dj + cells) % cells, k = i * cells + j, p = pts[k];
      let dx = Math.abs(p.x - x), dy = Math.abs(p.y - y);
      if (dx > N / 2) dx = N - dx;
      if (dy > N / 2) dy = N - dy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) { d2 = d1; d1 = d; b = k; } else if (d < d2) d2 = d;
    }
    const o = (y * N + x) * 4, grout = d2 - d1 < 3.2, n = (r() - 0.5) * 10;
    const col = grout ? [118, 108, 96] : pts[b].c;
    for (let q = 0; q < 3; q++) { A.data[o + q] = col[q] + n; B.data[o + q] = grout ? 235 : 105 + n; }
    A.data[o + 3] = B.data[o + 3] = 255;
  }
  g.putImageData(A, 0, 0);
  g2.putImageData(B, 0, 0);
  return { map: tex(c, [9, 9]), rough: tex(c2, [9, 9], false) };
}

/** Meia parede de azulejo liso com uma faixa decorada, e tinta mostarda para cima. */
export function wallTexture(repeat: number): THREE.Texture {
  const [c, g] = canvas(512, 1024);
  const r = rand(77), s = 64, top = 1024 - s * 6;
  g.fillStyle = '#a5742f';
  g.fillRect(0, 0, 512, 1024);
  g.fillStyle = '#4a1d15';
  g.fillRect(0, top - 14, 512, 14);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) {
    const X = x * s, Y = top + y * s, v = r() * 8;
    g.fillStyle = y === 0 ? '#c9c2ac' : `rgb(${168 + v},${170 + v},${152 + v})`;
    g.fillRect(X, Y, s, s);
    if (y === 0) {
      g.fillStyle = '#3f7188';
      g.save();
      g.translate(X + s / 2, Y + s / 2);
      g.rotate(Math.PI / 4);
      g.fillRect(-15, -15, 30, 30);
      g.fillStyle = '#c9c2ac';
      g.fillRect(-7, -7, 14, 14);
      g.restore();
    }
    g.strokeStyle = 'rgba(70,64,52,.5)';
    g.lineWidth = 1.5;
    g.strokeRect(X, Y, s, s);
  }
  return tex(c, [repeat, 1]);
}

export function blobTexture(): THREE.Texture {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,.85)');
  gr.addColorStop(0.35, 'rgba(0,0,0,.42)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return tex(c);
}

/** Tábua corrida de madeira escura. */
export function plankTexture(): THREE.Texture {
  const [c, g] = canvas(1024, 1024);
  const r = rand(55), rows = 8, h = 1024 / rows;
  for (let y = 0; y < rows; y++) {
    let x = -r() * 500;
    while (x < 1024) {
      const w = 380 + r() * 420, k = 0.8 + r() * 0.42;
      g.fillStyle = `rgb(${104 * k},${62 * k},${34 * k})`;
      g.fillRect(x, y * h, w, h);
      for (let i = 0; i < 26; i++) {
        const yy = y * h + r() * h, q = (r() - 0.5) * 8;
        g.strokeStyle = r() < 0.7 ? `rgba(24,10,4,${r() * 0.28})` : `rgba(255,190,120,${r() * 0.12})`;
        g.lineWidth = 0.6 + r() * 1.8;
        g.beginPath(); g.moveTo(x, yy); g.quadraticCurveTo(x + w / 2, yy + q, x + w, yy); g.stroke();
      }
      g.fillStyle = 'rgba(12,5,2,.8)';
      g.fillRect(x + w - 2, y * h, 2.5, h);
      x += w;
    }
    g.fillStyle = 'rgba(12,5,2,.85)';
    g.fillRect(0, y * h, 1024, 2.5);
  }
  return tex(c, [4, 3.4]);
}

/** Lambri de madeira com almofadas embaixo e tinta verde-garrafa em cima. */
export function panelTexture(repeat: number): THREE.Texture {
  const [c, g] = canvas(512, 1024);
  const r = rand(12), top = 560;
  g.fillStyle = '#1d3a2c';
  g.fillRect(0, 0, 512, 1024);
  for (let x = 0; x < 512; x += 64) { g.fillStyle = 'rgba(255,255,255,.025)'; g.fillRect(x, 0, 32, top); }
  g.fillStyle = '#5a3018';
  g.fillRect(0, top, 512, 1024 - top);
  for (let i = 0; i < 260; i++) {
    const x = r() * 512;
    g.strokeStyle = r() < 0.7 ? `rgba(24,9,3,${r() * 0.26})` : `rgba(255,180,110,${r() * 0.12})`;
    g.lineWidth = 0.6 + r() * 2;
    g.beginPath(); g.moveTo(x, top); g.lineTo(x + (r() - 0.5) * 12, 1024); g.stroke();
  }
  g.fillStyle = '#7a4a26'; g.fillRect(0, top - 10, 512, 22);
  g.fillStyle = '#b98a3c'; g.fillRect(0, top - 14, 512, 4);
  g.fillStyle = '#3a1c0d'; g.fillRect(0, top + 12, 512, 5); g.fillRect(0, 980, 512, 6);
  for (const x of [22, 278]) {
    g.lineWidth = 6; g.strokeStyle = 'rgba(20,8,3,.75)'; g.strokeRect(x, top + 56, 212, 320);
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,190,120,.24)'; g.strokeRect(x + 7, top + 63, 198, 306);
    g.lineWidth = 3; g.strokeStyle = 'rgba(20,8,3,.5)'; g.strokeRect(x + 28, top + 84, 156, 264);
  }
  return tex(c, [repeat, 1]);
}

/** Cimento queimado, com manchas largas e finas trincas. */
export function concreteTexture(): THREE.Texture {
  const [c, g] = canvas(512, 512);
  const r = rand(91);
  g.fillStyle = '#6c6e76';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 240; i++) {
    const x = r() * 512, y = r() * 512, R = 20 + r() * 90, a = 0.03 + r() * 0.05, k = r() < 0.5 ? '18,18,26' : '190,192,206';
    for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
      const q = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, R);
      q.addColorStop(0, `rgba(${k},${a})`); q.addColorStop(1, `rgba(${k},0)`);
      g.fillStyle = q; g.fillRect(x + ox - R, y + oy - R, R * 2, R * 2);
    }
  }
  g.strokeStyle = 'rgba(16,16,22,.55)'; g.lineWidth = 2; g.strokeRect(0, 0, 512, 512);
  return tex(c, [5, 4]);
}

/** Tijolo pintado de grafite. */
export function nightWallTexture(repeat: number): THREE.Texture {
  const [c, g] = canvas(512, 1024);
  const r = rand(33), h = 32;
  g.fillStyle = '#15151d';
  g.fillRect(0, 0, 512, 1024);
  for (let y = 0; y < 32; y++) for (let x = -1; x < 5; x++) {
    const k = 0.85 + r() * 0.3, X = x * 128 + (y % 2 ? 64 : 0);
    g.fillStyle = `rgb(${44 * k},${43 * k},${58 * k})`;
    g.fillRect(X + 2, y * h + 2, 124, h - 4);
    g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(X + 2, y * h + 2, 124, 2);
  }
  return tex(c, [repeat, 1]);
}
