/**
 * Geometria da mesa. Unidades SI. Origem no centro da mesa, x no comprimento,
 * y na largura, z para cima. A cabeceira (de onde se dá a saída) fica em -x.
 */
export type TableKind = 'pool' | 'sinuca';

export interface TableSpec {
  kind: TableKind;
  /** Área de jogo entre as pontas das tabelas. */
  L: number;
  W: number;
  R: number;
  mass: number;
  /** Altura da ponta da tabela. */
  noseH: number;
  cornerMouth: number;
  sideMouth: number;
  /** Desvio do bico em relação à linha da tabela (seno/cosseno). */
  cornerCut: { c: number; s: number };
  sideCut: { c: number; s: number };
  cornerFillet: number;
  sideFillet: number;
  cornerHoleR: number;
  sideHoleR: number;
  cornerShelf: number;
  sideShelf: number;
}

export interface Segment { x: number; y: number; dx: number; dy: number; nx: number; ny: number; len: number; rail: number }
export interface Arc { x: number; y: number; r: number; rail: number }
export interface Pocket { x: number; y: number; r: number; name: string; mx: number; my: number }

export interface TableGeometry {
  spec: TableSpec;
  segments: Segment[];
  arcs: Arc[];
  pockets: Pocket[];
  /** Distância horizontal centro-tabela no contato (menor que R: a ponta fica acima do centro). */
  contactR: number;
  headX: number;
  footX: number;
  /** Sinuca: raio do semicírculo "D". */
  dRadius: number;
}

// Mesa de 9 pés, medidas WPA: bocas de 4,5" e 5", bicos de 142° e 104°.
const POOL: TableSpec = {
  kind: 'pool', L: 2.54, W: 1.27, R: 0.028575, mass: 0.17, noseH: 0.0363,
  cornerMouth: 0.1155, sideMouth: 0.1285,
  cornerCut: { c: 0.7880107536067219, s: 0.6156614753256583 },
  sideCut: { c: 0.2419218955996677, s: 0.9702957262759965 },
  cornerFillet: 0.006, sideFillet: 0.005,
  cornerHoleR: 0.061, sideHoleR: 0.0625, cornerShelf: 0.036, sideShelf: 0.006,
};

// Mesa de sinuca: 2,84 x 1,42 m, bolas de 54 mm, caçapas mais justas e de bico arredondado.
const SINUCA: TableSpec = {
  kind: 'sinuca', L: 2.84, W: 1.42, R: 0.027, mass: 0.142, noseH: 0.0338,
  cornerMouth: 0.096, sideMouth: 0.104,
  cornerCut: { c: 0.7660444431189780, s: 0.6427876096865393 },
  sideCut: { c: 0.2588190451025207, s: 0.9659258262890683 },
  cornerFillet: 0.03, sideFillet: 0.022,
  cornerHoleR: 0.053, sideHoleR: 0.053, cornerShelf: 0.03, sideShelf: 0.006,
};

export const SPECS: Record<TableKind, TableSpec> = { pool: POOL, sinuca: SINUCA };
const HALF_SQRT2 = 0.7071067811865476;

function build(spec: TableSpec): TableGeometry {
  const { L, W } = spec;
  const hx = L / 2, hy = W / 2;
  const segments: Segment[] = [];
  const arcs: Arc[] = [];
  const pockets: Pocket[] = [];
  const cd = spec.cornerMouth * HALF_SQRT2;
  const sd = spec.sideMouth / 2;

  /**
   * Um trecho de tabela de A até B, com bico em cada ponta. `n` aponta para a mesa.
   * Cada bico é a face da caçapa + um arco tangente entre a face e a tabela.
   */
  function rail(
    ax: number, ay: number, bx: number, by: number, nx: number, ny: number,
    cutA: { c: number; s: number }, fA: number, cutB: { c: number; s: number }, fB: number, idx: number,
  ) {
    const full = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    const tx = (bx - ax) / full, ty = (by - ay) / full;
    // Comprimento tangente do arco entre tabela e face: r * tan(desvio/2) = r * s / (1 + c).
    const la = (fA * cutA.s) / (1 + cutA.c);
    const lb = (fB * cutB.s) / (1 + cutB.c);
    segments.push({ x: ax + tx * la, y: ay + ty * la, dx: tx, dy: ty, nx, ny, len: full - la - lb, rail: idx });
    const jaw = (px: number, py: number, ux: number, uy: number, cut: { c: number; s: number }, f: number, l: number) => {
      arcs.push({ x: px - ux * l - nx * f, y: py - uy * l - ny * f, r: f, rail: idx });
      // Direção da face: gira a tabela para fora da mesa.
      const fx = ux * cut.c - nx * cut.s, fy = uy * cut.c - ny * cut.s;
      // Normal da face, voltada para o vão da caçapa.
      const mx = ux * cut.s + nx * cut.c, my = uy * cut.s + ny * cut.c;
      segments.push({ x: px + fx * l, y: py + fy * l, dx: fx, dy: fy, nx: mx, ny: my, len: 0.075, rail: idx });
    };
    jaw(ax, ay, -tx, -ty, cutA, fA, la);
    jaw(bx, by, tx, ty, cutB, fB, lb);
  }

  const C = spec.cornerCut, S = spec.sideCut, fc = spec.cornerFillet, fs = spec.sideFillet;
  rail(-hx + cd, hy, -sd, hy, 0, -1, C, fc, S, fs, 0);
  rail(sd, hy, hx - cd, hy, 0, -1, S, fs, C, fc, 1);
  rail(hx, hy - cd, hx, -hy + cd, -1, 0, C, fc, C, fc, 2);
  rail(hx - cd, -hy, sd, -hy, 0, 1, C, fc, S, fs, 3);
  rail(-sd, -hy, -hx + cd, -hy, 0, 1, S, fs, C, fc, 4);
  rail(-hx, -hy + cd, -hx, hy - cd, 1, 0, C, fc, C, fc, 5);

  // Centro do furo da quina: a boca fica a mouth/2 da quina, mais a prateleira, mais o raio.
  const co = (spec.cornerShelf + spec.cornerHoleR - spec.cornerMouth / 2) * HALF_SQRT2;
  const so = spec.sideShelf + spec.sideHoleR;
  const m = cd / 2;
  const add = (x: number, y: number, r: number, name: string, mx: number, my: number) => pockets.push({ x, y, r, name, mx, my });
  add(-hx - co, hy + co, spec.cornerHoleR, 'fundo esquerdo da saída', -hx + m, hy - m);
  add(0, hy + so, spec.sideHoleR, 'meio esquerdo', 0, hy);
  add(hx + co, hy + co, spec.cornerHoleR, 'fundo esquerdo', hx - m, hy - m);
  add(hx + co, -hy - co, spec.cornerHoleR, 'fundo direito', hx - m, -hy + m);
  add(0, -hy - so, spec.sideHoleR, 'meio direito', 0, -hy);
  add(-hx - co, -hy - co, spec.cornerHoleR, 'fundo direito da saída', -hx + m, -hy + m);

  const dh = spec.noseH - spec.R;
  const sinuca = spec.kind === 'sinuca';
  return {
    spec, segments, arcs, pockets,
    contactR: Math.sqrt(spec.R * spec.R - dh * dh),
    headX: sinuca ? -hx + L * 0.2065 : -L / 4,
    footX: L / 4,
    dRadius: W * 0.164,
  };
}

const cache: Partial<Record<TableKind, TableGeometry>> = {};
export function tableGeometry(kind: TableKind): TableGeometry {
  return (cache[kind] ??= build(SPECS[kind]));
}

/** Marcas da sinuca brasileira, índice = valor da bola. */
export function sinucaSpots(g: TableGeometry): { x: number; y: number }[] {
  const { L, W } = g.spec;
  const d = g.dRadius;
  return [
    { x: g.headX - d, y: 0 }, // ponto neutro: arco do D na linha longitudinal
    { x: L / 4, y: -W / 4 }, // vermelha
    { x: g.headX, y: -d }, // amarela
    { x: g.headX, y: d }, // verde
    { x: g.headX, y: 0 }, // marrom
    { x: 0, y: 0 }, // azul
    { x: L / 4, y: 0 }, // rosa
    { x: L / 2 - L * 0.0908, y: 0 }, // preta
  ];
}
