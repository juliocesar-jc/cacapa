/**
 * Bola que saiu da mesa: cai, quica no piso, bate nas paredes, no móvel do rádio e no corpo
 * da mesa, e rola até parar. É só visual, não muda a jogada.
 */
export interface Loose { x: number; y: number; z: number; vx: number; vy: number; vz: number; R: number; wx: number; wy: number; age: number }

/** Limites internos da sala, nas coordenadas da mesa (y para o fundo, z para cima). */
export const ROOM = { x: 4.5, y: 3.7, floor: -0.83 };
export interface Solid { x: number; y: number; hx: number; hy: number; top: number }
export const CABINET: Solid = { x: 2.75, y: 2.75, hx: 0.43, hy: 0.43, top: ROOM.floor + 1.05 };

const STEP = 1 / 240;
export type Surface = 'piso' | 'madeira' | 'parede';

export function stepLoose(b: Loose, dt: number, solids: readonly Solid[], hit: (speed: number, on: Surface) => void) {
  b.age += dt;
  for (let left = Math.min(dt, 0.25); left > 1e-9; left -= STEP) {
    const h = Math.min(STEP, left);
    b.vz -= 9.81 * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;

    const floor = ROOM.floor + b.R;
    if (b.z <= floor) {
      b.z = floor;
      if (b.vz < -0.25) { hit(-b.vz, 'piso'); b.vz *= -0.52; b.vx *= 0.9; b.vy *= 0.9; } else {
        b.vz = 0;
        const v = Math.hypot(b.vx, b.vy), k = v > 0 ? Math.max(0, v - 0.35 * h) / v : 0;
        b.vx *= k; b.vy *= k;
      }
      b.wx = -b.vy / b.R; b.wy = b.vx / b.R;
    }
    for (const s of solids) {
      const px = b.x - s.x, py = b.y - s.y;
      const ox = s.hx + b.R - Math.abs(px), oy = s.hy + b.R - Math.abs(py), oz = s.top + b.R - b.z;
      if (ox <= 0 || oy <= 0 || oz <= 0) continue;
      // Sai pela face mais próxima.
      if (oz < ox && oz < oy) { b.z = s.top + b.R; if (b.vz < -0.2) hit(-b.vz, 'madeira'); b.vz = Math.abs(b.vz) * 0.45; }
      else if (ox < oy) { const n = Math.sign(px) || 1; b.x = s.x + n * (s.hx + b.R); if (b.vx * n < 0) { hit(Math.abs(b.vx), 'madeira'); b.vx *= -0.5; } }
      else { const n = Math.sign(py) || 1; b.y = s.y + n * (s.hy + b.R); if (b.vy * n < 0) { hit(Math.abs(b.vy), 'madeira'); b.vy *= -0.5; } }
    }
    // Paredes por último: nada passa delas, em nenhuma velocidade.
    const X = ROOM.x - b.R, Y = ROOM.y - b.R;
    if (Math.abs(b.x) > X) { b.x = Math.sign(b.x) * X; hit(Math.abs(b.vx), 'parede'); b.vx *= -0.55; b.vy *= 0.92; }
    if (Math.abs(b.y) > Y) { b.y = Math.sign(b.y) * Y; hit(Math.abs(b.vy), 'parede'); b.vy *= -0.55; b.vx *= 0.92; }
  }
}
