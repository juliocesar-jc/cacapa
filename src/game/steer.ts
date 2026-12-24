/**
 * Quanto a mira gira por pixel arrastado. Devagar é ajuste fino, rápido é giro largo: encaçapar
 * a 1 m pede cerca de 0,2°, e isso precisa caber em vários pixels, não em um.
 */
const DEG = Math.PI / 180;
/** Pontos [px/s, graus/px]. */
const TOUCH = [[40, 0.02], [150, 0.05], [500, 0.14], [1500, 0.3]] as const;
const MOUSE = [[60, 0.03], [250, 0.06], [900, 0.14], [2400, 0.26]] as const;
const WHEEL = [[60, 0.025], [600, 0.08]] as const;

export type Curve = 'touch' | 'mouse' | 'wheel';
const CURVES: Record<Curve, readonly (readonly [number, number])[]> = { touch: TOUCH, mouse: MOUSE, wheel: WHEEL };

/** Radianos por pixel nesta velocidade. `sens` mexe só na parte rápida; `top` troca o ganho máximo. */
export function gain(curve: Curve, speed: number, sens = 1, top?: number): number {
  const c = CURVES[curve], n = c.length - 1;
  const val = (i: number) => { const v = i === 0 ? c[0][1] : c[i][1] * (1 + (sens - 1) * Math.min(1, i / 2)); return i === n && top !== undefined ? Math.max(v, top) : v; };
  if (speed <= c[0][0]) return val(0) * DEG;
  for (let i = 1; i <= n; i++) {
    if (speed > c[i][0]) continue;
    const t = (speed - c[i - 1][0]) / (c[i][0] - c[i - 1][0]), s = t * t * (3 - 2 * t);
    return (val(i - 1) + (val(i) - val(i - 1)) * s) * DEG;
  }
  return val(n) * DEG;
}

/** Velocidade do dedo, com média de uns 60 ms para um evento isolado não mandar. */
export class Speed {
  private v = 0;
  private t = 0;
  reset(t: number) { this.v = 0; this.t = t; }
  add(px: number, t: number): number {
    const dt = Math.max(1, Math.min(200, t - this.t));
    this.t = t;
    this.v += ((px / dt) * 1000 - this.v) * (1 - Math.exp(-dt / 60));
    return this.v;
  }
}

/** Ao soltar, o dedo treme e desloca a mira. Guarda o rastro recente para desfazer só esse tremor. */
export class Release {
  private log: { t: number; x: number; y: number; a: number }[] = [];
  reset() { this.log = []; }
  add(t: number, x: number, y: number, a: number) {
    this.log.push({ t, x, y, a });
    while (this.log.length > 2 && this.log[1].t < t - 80) this.log.shift();
  }
  /** Direção a restaurar, ou null se o último trecho foi movimento de verdade. */
  undo(t: number): number | null {
    const old = this.log[0], end = this.log[this.log.length - 1];
    if (!old || old === end || t - end.t > 80) return null;
    return Math.hypot(end.x - old.x, end.y - old.y) < 5 ? old.a : null;
  }
}
