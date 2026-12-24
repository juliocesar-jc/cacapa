/**
 * Geometria do taco. O corpo do taco não pode atravessar borracha, madeira nem outras bolas:
 * perto da tabela, ou com uma bola atrás da branca, ele é obrigado a inclinar. Vale para
 * quem joga, para o bot e para a conferência do anfitrião.
 */
import type { BallPos } from '../physics/sim';
import type { TableGeometry } from '../physics/table';

/** Borracha até a madeira, e madeira até o lado de fora. */
export const BACK = 0.048;
export const FRAME = 0.165;
export const CUE_LENGTH = 1.436;
/** Quanto o taco recua na força máxima. */
const PULL = 0.24;
/** Inclinação máxima que uma mão consegue. */
export const STEEPEST = 1.2;

/**
 * Taco mais rápido que se consegue com esta inclinação. Com o taco deitado o braço dá tudo;
 * erguido, ou com a mão espremida na tabela, some a alavanca e sobra o golpe curto de salto.
 */
export const topSpeed = (se: number) => Math.max(4.7, 8.6 / (1 + 4 * se * se));
/** Força de 0 a 1 para velocidade do taco, e a volta. */
export const speedOf = (p: number, se = 0) => 0.12 + (topSpeed(se) - 0.3) * Math.pow(p, 1.7);
export const powerOf = (speed: number, se = 0) => Math.min(1, Math.pow(Math.max(0, (speed - 0.12) / (topSpeed(se) - 0.3)), 1 / 1.7));

/** Raio do taco a `s` metros da sola. */
export const cueRadius = (s: number) => (s < 0.03 ? 0.0066 : s < 0.75 ? 0.0066 + ((s - 0.03) / 0.72) * 0.0036 : 0.0103 + Math.min(1, (s - 0.75) / 0.686) * 0.004);

const mod = (g: TableGeometry) => {
  const top = g.spec.noseH + 0.006;
  // Perfil da tabela: [distância além da ponta da borracha, altura].
  return [[0, g.spec.noseH + 0.0008], [0.006, g.spec.noseH + 0.0038], [BACK, top + 0.0008], [FRAME, top + 0.0008]] as const;
};

/**
 * Menor inclinação possível (radianos) para tacar na direção (dx, dy) com a sola na altura
 * `b` da bola (−1 embaixo, 1 em cima).
 */
export function minElevation(g: TableGeometry, balls: readonly BallPos[], x: number, y: number, dx: number, dy: number, b: number): number {
  const { R, L, W } = g.spec;
  const bx = -dx, by = -dy;
  let el = 0;
  // Altura do eixo do taco a `s` metros atrás do centro da branca: R + R·b/cos + s·tan.
  // Contra bola, o que conta é a distância do eixo ao centro dela (`ball` = parte vertical).
  const clear = (s: number, h: number, ball = 0) => {
    if (s < 1e-4) return;
    for (let k = 0; k < 5; k++) {
      const c = Math.cos(el);
      const need = Math.atan2((ball ? R + ball / c : h + cueRadius(s) / c) - R - (R * b) / c, s);
      if (need <= el) return;
      el = Math.min(STEEPEST, need);
    }
  };
  const exit = (hx: number, hy: number) => Math.min(
    bx > 1e-9 ? (hx - x) / bx : bx < -1e-9 ? (-hx - x) / bx : Infinity,
    by > 1e-9 ? (hy - y) / by : by < -1e-9 ? (-hy - y) / by : Infinity,
  );
  const d = exit(L / 2, W / 2);
  if (d < CUE_LENGTH + PULL) {
    // Folga da mão que apoia o taco na tabela; some com a branca colada, onde só cabe a ponta.
    const hand = 0.009 * Math.min(1, Math.max(0, (d - R) / 0.06));
    for (const [off, h] of mod(g)) clear(Math.max(exit(L / 2 + off, W / 2 + off), R * 0.9), h + hand);
  }
  for (const o of balls) {
    if (o.id === 0) continue;
    const rx = o.x - x, ry = o.y - y, s = rx * bx + ry * by;
    if (s < R || s > CUE_LENGTH + PULL) continue;
    const w = Math.abs(rx * by - ry * bx), r = cueRadius(s) + 0.001;
    if (w < R + r) clear(s, 0, Math.sqrt((R + r) * (R + r) - w * w));
  }
  return el;
}
