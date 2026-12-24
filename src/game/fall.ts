/**
 * Queda na caçapa. O simulador dá a bola por encaçapada quando o centro dela cruza a borda do furo;
 * daqui em diante é só imagem, mas com a mesma velocidade de entrada, sem parada nem salto: ela tomba
 * na beirada, bate no fundo do copo, gira e some no escuro.
 */
import type { TableGeometry } from '../physics/table';

export interface Falling { x: number; y: number; z: number; vx: number; vy: number; vz: number; wx: number; wy: number; wz: number; pocket: number; age: number; done: boolean; hits: number }

const STEP = 1 / 600, G = 9.81;
/** Fundo do copo, onde já não se vê a bola. */
export const PIT = -0.17;

/** Avança a queda. `hit` avisa cada batida no copo, com a velocidade. */
export function stepFall(b: Falling, dt: number, g: TableGeometry, hit: (speed: number) => void) {
  const p = g.pockets[b.pocket], { R, noseH } = g.spec, top = noseH + 0.006, room = p.r - R;
  // De que lado da caçapa fica o fundo: o oposto da mesa.
  const l = Math.hypot(p.x, p.y) || 1, bx = p.x === 0 ? 0 : p.x / l, by = p.x === 0 ? Math.sign(p.y) : p.y / l;
  b.age += dt;
  for (let left = Math.min(dt, 0.3); left > 1e-9 && !b.done; left -= STEP) {
    const h = Math.min(STEP, left);
    b.vz -= G * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
    let ex = b.x - p.x, ey = b.y - p.y;
    const d = Math.hypot(ex, ey) || 1e-9;
    ex /= d; ey /= d;
    const behind = ex * bx + ey * by > 0.05;
    if (d > room && (b.z < 0 || (behind && b.z < top))) {
      // Parede do copo. Entrando devagar pela borda ela só escorrega para dentro, sem tranco.
      const vn = b.vx * ex + b.vy * ey, over = d - room, back = Math.min(over, (0.5 + Math.max(0, vn)) * h + (behind ? over : 0));
      b.x -= ex * back; b.y -= ey * back;
      if (vn > 0) {
        if (vn > 0.35) { hit(vn); b.hits++; }
        // O couro come quase tudo e ainda puxa a bola para baixo.
        b.vx -= ex * vn * 1.28; b.vy -= ey * vn * 1.28;
        const f = 0.82; b.vx *= f; b.vy *= f;
        b.wx = -b.vy / R; b.wy = b.vx / R;
      }
    } else if (!behind && b.z < R && b.z > -R * 0.2) {
      // Beirada do pano: a bola gira em volta dela até soltar.
      const rx = p.x + ex * p.r - b.x, ry = p.y + ey * p.r - b.y, q = Math.hypot(rx, ry, b.z);
      if (q < R && q > 1e-6) {
        const nx = -rx / q, ny = -ry / q, nz = b.z / q, vn = b.vx * nx + b.vy * ny + b.vz * nz;
        b.x += nx * (R - q); b.y += ny * (R - q); b.z += nz * (R - q);
        if (vn < 0) { b.vx -= nx * vn; b.vy -= ny * vn; b.vz -= nz * vn; }
      }
    }
    // Bola que chegou no último suspiro não fica se equilibrando na beirada.
    const inward = -(b.vx * ex + b.vy * ey);
    if (!behind && b.z > 0 && inward < 0.14) { b.vx -= ex * (0.14 - inward); b.vy -= ey * (0.14 - inward); }
    if (b.z < PIT || b.age > 1.4) b.done = true;
  }
}
