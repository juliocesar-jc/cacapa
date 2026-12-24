/**
 * Simulador de bilhar orientado a eventos.
 *
 * Entre colisões, cada bola segue uma solução exata das equações de movimento
 * (deslizando, rolando, girando no lugar ou no ar), sempre quadrática no tempo. O próximo
 * evento é a menor raiz de polinômios de até 4º grau: não existe passo de tempo, então
 * não há atravessamento nem erro acumulado, por mais forte que seja a tacada.
 *
 * Modelos:
 *  - pano: atrito de deslizamento, resistência ao rolamento e freio do efeito lateral;
 *  - bola x bola: restituição + atrito que cai com a velocidade (gera "throw" e
 *    transferência de efeito), com regime de aderência;
 *  - bolas agrupadas (saída, bolas coladas): o contato dura ~0,3 ms e várias bolas se
 *    comprimem ao mesmo tempo, então o grupo é integrado com força elástica de Hertz;
 *  - bola x tabela: integração do impulso com atrito na borracha e no pano (Mathavan et al.),
 *    com a ponta da tabela acima do centro da bola;
 *  - taco: impulso com ponto de contato fora do centro e elevação (massé e salto).
 */
import { expNeg, firstContact } from './math';
import { tableGeometry, type TableGeometry, type TableKind } from './table';

export const G = 9.81;
export const PHYS = {
  muSlide: 0.2,
  muRoll: 0.0095,
  /** Desaceleração do giro vertical, rad/s². */
  spinDecel: 10.5,
  eBall: 0.95,
  eCushion: 0.9,
  muCushion: 0.16,
  muCushionCloth: 0.2,
  /** Quique no pano: pleno só em pancada de cima para baixo; toque leve morre na lã. */
  eTable: 0.42,
  tableSoft: 1,
  /** Na tacada a sola ainda aperta a branca contra o pano: só um golpe de salto a faz subir. */
  tableSoftCue: 1.8,
  tableHard: 4,
  cueMass: 0.54,
  eTip: 0.75,
  maxTip: 0.5,
  maxCueSpeed: 8.6,
};

export const enum St { Rest = 0, Spin = 1, Slide = 2, Roll = 3, Air = 4, Pocket = 5, Out = 6 }

export interface BallPos { id: number; x: number; y: number }

export interface Shot {
  /** Direção horizontal (vetor unitário). */
  dx: number;
  dy: number;
  /** Velocidade do taco, m/s. */
  speed: number;
  /** Ponto de contato, em raios: a > 0 à direita, b > 0 acima do centro. */
  a: number;
  b: number;
  /** Elevação do taco. */
  ce: number;
  se: number;
}

/** Trecho de movimento: posição = p + v t + a t²/2, giro = w + al t. */
export interface Track {
  t: number; st: St;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  ax: number; ay: number; az: number;
  wx: number; wy: number; wz: number;
  lx: number; ly: number;
}

export type SimEvent =
  | { k: 'cue'; t: number; s: number }
  | { k: 'bb'; t: number; a: number; b: number; s: number; x: number; y: number }
  | { k: 'bc'; t: number; a: number; s: number; rail: number; frozen: boolean; x: number; y: number }
  | { k: 'pocket'; t: number; a: number; p: number; s: number }
  | { k: 'out'; t: number; a: number; x: number; y: number }
  | { k: 'land'; t: number; a: number; s: number };

export interface SimResult {
  ids: number[];
  tracks: Track[][];
  events: SimEvent[];
  duration: number;
  final: BallPos[];
}

export interface SimOptions {
  /** Para logo depois do primeiro toque da branca numa bola (linha de mira). */
  stopAtFirstHit?: boolean;
  maxEvents?: number;
}

interface Body extends Track { id: number; next: number; trans: number; hit: number; hitKind: 0 | 1 | 2 | 3; railId: number; frozenSeg: number }

const EPS_V = 1e-6;
const INF = Infinity;

function setMotion(b: Body, R: number) {
  // Decide o regime a partir de v e w e preenche acelerações e próximo instante de transição.
  b.ax = b.ay = b.az = b.lx = b.ly = 0;
  if (b.st === St.Pocket || b.st === St.Out) { b.trans = INF; return; }
  if (b.z > R + 1e-9 || b.vz > 0) {
    b.st = St.Air;
    b.az = -G;
    b.trans = b.t + (b.vz + Math.sqrt(b.vz * b.vz + 2 * G * (b.z - R))) / G;
    return;
  }
  b.z = R;
  b.vz = 0;
  const ux = b.vx - R * b.wy, uy = b.vy + R * b.wx;
  const u = Math.sqrt(ux * ux + uy * uy);
  if (u > EPS_V) {
    b.st = St.Slide;
    const f = (-PHYS.muSlide * G) / u;
    b.ax = f * ux;
    b.ay = f * uy;
    b.lx = (2.5 / R) * b.ay;
    b.ly = (-2.5 / R) * b.ax;
    b.trans = b.t + (2 * u) / (7 * PHYS.muSlide * G);
    return;
  }
  const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  if (v > EPS_V) {
    b.st = St.Roll;
    const f = (-PHYS.muRoll * G) / v;
    b.ax = f * b.vx;
    b.ay = f * b.vy;
    b.wx = -b.vy / R;
    b.wy = b.vx / R;
    b.lx = -b.ay / R;
    b.ly = b.ax / R;
    b.trans = b.t + v / (PHYS.muRoll * G);
    return;
  }
  b.vx = b.vy = b.wx = b.wy = 0;
  if (b.wz !== 0) {
    b.st = St.Spin;
    b.trans = b.t + Math.abs(b.wz) / PHYS.spinDecel;
  } else {
    b.st = St.Rest;
    b.trans = INF;
  }
}

function decaySpin(wz: number, dt: number) {
  const d = PHYS.spinDecel * dt;
  return wz > d ? wz - d : wz < -d ? wz + d : 0;
}

function advance(b: Body, t: number) {
  const dt = t - b.t;
  if (dt > 0 && b.st !== St.Rest && b.st !== St.Pocket && b.st !== St.Out) {
    b.x += (b.vx + 0.5 * b.ax * dt) * dt;
    b.y += (b.vy + 0.5 * b.ay * dt) * dt;
    b.z += (b.vz + 0.5 * b.az * dt) * dt;
    b.vx += b.ax * dt;
    b.vy += b.ay * dt;
    b.vz += b.az * dt;
    b.wx += b.lx * dt;
    b.wy += b.ly * dt;
    if (b.st !== St.Air) b.wz = decaySpin(b.wz, dt);
  }
  b.t = t;
}

/**
 * Restituição do quique, conforme a velocidade de descida. O pano sobre a ardósia engole
 * batida fraca: por isso uma tacada quase na horizontal não faz a bola pipocar.
 */
function tableE(vn: number, soft: number) {
  const k = (vn - soft) / (PHYS.tableHard - soft);
  return k <= 0 ? 0 : k >= 1 ? PHYS.eTable : PHYS.eTable * k * k * (3 - 2 * k);
}

/** Quique no pano, com atrito limitado pela aderência. */
function tableBounce(b: Body, R: number, soft = PHYS.tableSoft) {
  const vn = -b.vz;
  if (vn <= 0) return;
  const e = tableE(vn, soft);
  const jn = (1 + e) * vn; // por unidade de massa
  const ux = b.vx - R * b.wy, uy = b.vy + R * b.wx;
  const u = Math.sqrt(ux * ux + uy * uy);
  if (u > EPS_V) {
    const j = Math.min(PHYS.muSlide * jn, (2 / 7) * u) / u;
    const fx = -j * ux, fy = -j * uy;
    b.vx += fx;
    b.vy += fy;
    b.wx += (2.5 / R) * fy;
    b.wy -= (2.5 / R) * fx;
  }
  const up = e * vn;
  b.vz = up > 0.12 ? up : 0;
  b.z = R;
}

function collideBalls(a: Body, b: Body, R: number): number {
  let nx = b.x - a.x, ny = b.y - a.y, nz = b.z - a.z;
  const d = Math.sqrt(nx * nx + ny * ny + nz * nz);
  nx /= d; ny /= d; nz /= d;
  const grounded = a.st !== St.Air && b.st !== St.Air;
  // Afasta o mínimo para que o contato nunca comece já sobreposto.
  const gap = 2 * R + 2e-9 - d;
  if (gap > 0) {
    const h = gap / 2;
    a.x -= nx * h; a.y -= ny * h;
    b.x += nx * h; b.y += ny * h;
    if (!grounded) { a.z = Math.max(R, a.z - nz * h); b.z = Math.max(R, b.z + nz * h); }
  }
  // Velocidade relativa no ponto de contato (a em relação a b).
  const rvx = a.vx - b.vx, rvy = a.vy - b.vy, rvz = a.vz - b.vz;
  const vn = rvx * nx + rvy * ny + rvz * nz;
  if (vn <= 0) return 0;
  const sx = a.wx + b.wx, sy = a.wy + b.wy, sz = a.wz + b.wz;
  // w x (R n) para as duas bolas (contatos opostos somam).
  const cx = rvx + R * (sy * nz - sz * ny);
  const cy = rvy + R * (sz * nx - sx * nz);
  const cz = rvz + R * (sx * ny - sy * nx);
  const cn = cx * nx + cy * ny + cz * nz;
  const tx = cx - cn * nx, ty = cy - cn * ny, tz = cz - cn * nz;
  const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
  // Separação mínima evita infinitas microcolisões entre bolas coladas.
  let jn = 0.5 * (1 + PHYS.eBall) * vn;
  const sep = 2 * jn - vn;
  if (sep < 4e-4) jn += 0.5 * (4e-4 - sep);
  let jx = -jn * nx, jy = -jn * ny, jz = -jn * nz;
  let fx = 0, fy = 0, fz = 0;
  if (vt > 1e-9) {
    const mu = 0.01 + 0.108 * expNeg(1.088 * vt);
    const jt = Math.min(mu * jn, vt / 7) / vt;
    fx = -jt * tx; fy = -jt * ty; fz = -jt * tz;
    jx += fx; jy += fy; jz += fz;
  }
  a.vx += jx; a.vy += jy;
  b.vx -= jx; b.vy -= jy;
  if (!grounded) {
    a.vz += jz;
    b.vz -= jz;
  }
  // Torque: (R n) x f / I, igual nas duas bolas.
  const k = 2.5 / R;
  const qx = k * (ny * fz - nz * fy), qy = k * (nz * fx - nx * fz), qz = k * (nx * fy - ny * fx);
  a.wx += qx; a.wy += qy; a.wz += qz;
  b.wx += qx; b.wy += qy; b.wz += qz;
  if (!grounded) {
    for (const o of [a, b]) {
      if (o.z <= R + 1e-7 && o.vz < 0) tableBounce(o, R);
      else if (o.z <= R + 1e-7 && o.vz < 0.12) { o.vz = 0; o.z = R; }
    }
  }
  return vn;
}

// Resina fenólica: E ~ 5,8 GPa, Poisson 0,34 -> K = 4/3 E* sqrt(R/2).
const HERTZ_K = 5.2e8;
/** Amortecimento de Tsuji que resulta em restituição constante ~0,95. */
const HERTZ_DAMP = 0.0365;
const CLUSTER_GAP = 2.5e-4;
const CLUSTER_MIN_SPEED = 0.05;
const CLUSTER_DT = 2e-6;

interface ClusterHit { a: Body; b: Body; t: number; s: number }

/** Integra o contato simultâneo de um grupo de bolas. Devolve a duração. */
function collideCluster(group: Body[], R: number, mass: number, hits: ClusterHit[]): number {
  const m = group.length;
  const grounded = group.every((b) => b.st !== St.Air);
  const near: { i: number; j: number; on: boolean; ever: boolean }[] = [];
  for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
    const a = group[i], b = group[j];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    if (dx * dx + dy * dy + dz * dz < (2 * R + 0.012) * (2 * R + 0.012)) near.push({ i, j, on: false, ever: false });
  }
  const kn = HERTZ_K / mass;
  const kd = HERTZ_DAMP * Math.sqrt(HERTZ_K * 0.5 * mass) / mass;
  const kt = 2.5 / R;
  const D = 2 * R;
  let time = 0;
  for (let step = 0; step < 2500; step++) {
    let busy = false;
    for (const p of near) {
      const a = group[p.i], b = group[p.j];
      let nx = b.x - a.x, ny = b.y - a.y, nz = b.z - a.z;
      const d2 = nx * nx + ny * ny + nz * nz;
      if (d2 > (D + 1e-4) * (D + 1e-4)) { p.on = false; continue; }
      const d = Math.sqrt(d2);
      nx /= d; ny /= d; nz /= d;
      const rvx = a.vx - b.vx, rvy = a.vy - b.vy, rvz = a.vz - b.vz;
      const vn = rvx * nx + rvy * ny + rvz * nz;
      const over = D - d;
      if (over <= 0) {
        p.on = false;
        if (vn > 0.03) busy = true; // vai encostar já: continua integrando
        continue;
      }
      busy = true;
      if (!p.on) {
        p.on = true;
        if (!p.ever && vn > 0) { p.ever = true; hits.push({ a, b, t: time, s: vn }); }
      }
      const rt = Math.sqrt(over);
      let jn = (kn * over * rt + kd * Math.sqrt(rt) * vn) * CLUSTER_DT;
      if (jn <= 0) continue;
      const sx = a.wx + b.wx, sy = a.wy + b.wy, sz = a.wz + b.wz;
      const cx = rvx + R * (sy * nz - sz * ny), cy = rvy + R * (sz * nx - sx * nz), cz = rvz + R * (sx * ny - sy * nx);
      const cn = cx * nx + cy * ny + cz * nz;
      const tx = cx - cn * nx, ty = cy - cn * ny, tz = cz - cn * nz;
      const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
      let fx = 0, fy = 0, fz = 0;
      if (vt > 1e-9) {
        const mu = 0.01 + 0.108 * expNeg(1.088 * vt);
        const jt = Math.min(mu * jn, vt / 7) / vt;
        fx = -jt * tx; fy = -jt * ty; fz = -jt * tz;
      }
      const jx = fx - jn * nx, jy = fy - jn * ny, jz = fz - jn * nz;
      a.vx += jx; a.vy += jy; b.vx -= jx; b.vy -= jy;
      if (!grounded) {
        a.vz += jz; b.vz -= jz;
        if (a.z <= R + 1e-7 && a.vz < 0.05) a.vz = 0;
        if (b.z <= R + 1e-7 && b.vz < 0.05) b.vz = 0;
      }
      const qx = kt * (ny * fz - nz * fy), qy = kt * (nz * fx - nx * fz), qz = kt * (nx * fy - ny * fx);
      a.wx += qx; a.wy += qy; a.wz += qz;
      b.wx += qx; b.wy += qy; b.wz += qz;
    }
    if (!busy) break;
    time += CLUSTER_DT;
    for (const b of group) {
      b.x += b.vx * CLUSTER_DT; b.y += b.vy * CLUSTER_DT; b.z = Math.max(R, b.z + b.vz * CLUSTER_DT);
    }
  }
  return time;
}

/** Quanto a ponta da borracha inclina a bola que bate acima dela (1 = rígida). */
const NOSE_GIVE = 0.3;
/** Altura do centro da bola acima da ponta, em raios, a partir da qual ela passa por cima. */
const OVER = 0.9;
/** Mais devagar que isto (m/s para fora), a bola sobe na tabela e volta. */
const CLIMB = 1.1;

/** Impacto na tabela por integração do impulso normal. (nx, ny) aponta para a mesa. */
function collideCushion(b: Body, nx: number, ny: number, g: TableGeometry): number {
  const { R, noseH } = g.spec;
  const vn0 = b.vx * nx + b.vy * ny;
  if (vn0 >= 0) return 0;
  const air = b.st === St.Air;
  let sin = (noseH - b.z) / R;
  // Bola acima da ponta: a borracha dobra para baixo e segura mais do que levanta.
  if (sin < 0) sin = Math.max(-0.3, sin * NOSE_GIVE);
  const cos = Math.sqrt(1 - sin * sin);
  const mx = cos * nx, my = cos * ny, mz = -sin; // normal 3D, da borracha para a bola
  const rx = -R * mx, ry = -R * my, rz = -R * mz;
  let { vx, vy, vz, wx, wy, wz } = b;
  const approach = -(vx * mx + vy * my + vz * mz);
  if (approach <= 0) {
    b.vx -= vn0 * 1.0001 * nx;
    b.vy -= vn0 * 1.0001 * ny;
    return 0;
  }
  const N = 220;
  const dP = (approach * 1.2) / N;
  const k = 2.5 / (R * R);
  const eps = 0.004 + 0.01 * approach;
  let work = 0, budget = 0;
  let restituting = false;
  for (let i = 0; i < N * 8; i++) {
    const vn = vx * mx + vy * my + vz * mz;
    // Compressão acumula trabalho; a restituição devolve e² dele.
    if (!restituting) {
      if (vn >= 0) { restituting = true; budget = PHYS.eCushion * PHYS.eCushion * work; }
      else work -= vn * dP;
    }
    if (restituting) {
      if (budget <= 0) break;
      budget -= vn * dP;
    }
    // Deslizamento no contato com a borracha.
    let sx = vx + wy * rz - wz * ry, sy = vy + wz * rx - wx * rz, sz = vz + wx * ry - wy * rx;
    const sn = sx * mx + sy * my + sz * mz;
    sx -= sn * mx; sy -= sn * my; sz -= sn * mz;
    const s = Math.sqrt(sx * sx + sy * sy + sz * sz);
    const f = (PHYS.muCushion * dP) / Math.max(s, eps);
    const jx = -f * sx, jy = -f * sy, jz = -f * sz;
    vx += dP * mx + jx;
    vy += dP * my + jy;
    wx += k * (ry * jz - rz * jy);
    wy += k * (rz * jx - rx * jz);
    wz += k * (rx * jy - ry * jx);
    const vert = dP * mz + jz;
    if (air) vz += vert;
    else if (vert < 0) {
      // A borracha empurra a bola contra o pano, que reage com normal e atrito.
      const cx = vx - R * wy, cy = vy + R * wx;
      const c = Math.sqrt(cx * cx + cy * cy);
      const ft = (PHYS.muCushionCloth * -vert) / Math.max(c, eps);
      const tx = -ft * cx, ty = -ft * cy;
      vx += tx;
      vy += ty;
      wx += k * R * ty;
      wy -= k * R * tx;
    }
  }
  b.vx = vx; b.vy = vy; b.vz = air ? vz : 0;
  b.wx = wx; b.wy = wy; b.wz = wz;
  const out = vx * nx + vy * ny;
  if (out < 1e-4) { b.vx += (1e-4 - out) * nx; b.vy += (1e-4 - out) * ny; }
  return -vn0;
}

export function strikeVelocity(shot: Shot, R: number, mass: number) {
  const { dx, dy, ce, se, a, b } = shot;
  // Base: c = eixo do taco, r = direita do jogador, u = "para cima" perpendicular ao taco.
  const cx = ce * dx, cy = ce * dy, cz = -se;
  const rx = dy, ry = -dx;
  const ux = se * dx, uy = se * dy, uz = ce;
  const J = ((1 + PHYS.eTip) * shot.speed) / (1 / PHYS.cueMass + (1 + 2.5 * (a * a + b * b)) / mass);
  const v = J / mass;
  const k = (2.5 * v) / R;
  // Q x c = a (r x c) + b (u x c)
  const rcx = ry * cz, rcy = -rx * cz, rcz = rx * cy - ry * cx;
  const ucx = uy * cz - uz * cy, ucy = uz * cx - ux * cz, ucz = ux * cy - uy * cx;
  return {
    vx: v * cx, vy: v * cy, vz: v * cz,
    wx: k * (a * rcx + b * ucx), wy: k * (a * rcy + b * ucy), wz: k * (a * rcz + b * ucz),
  };
}

export function simulate(kind: TableKind, balls: BallPos[], shot: Shot, opt: SimOptions = {}): SimResult {
  const g = tableGeometry(kind);
  const { R, L, W, mass } = g.spec;
  const Rc = g.contactR;
  const n = balls.length;
  const hx = L / 2, hy = W / 2;
  const events: SimEvent[] = [];
  const bodies: Body[] = balls.map((p) => ({
    id: p.id, t: 0, st: St.Rest, x: p.x, y: p.y, z: R, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
    wx: 0, wy: 0, wz: 0, lx: 0, ly: 0, next: INF, trans: INF, hit: -1, hitKind: 0, railId: -1, frozenSeg: -1,
  }));
  const tracks: Track[][] = bodies.map(() => []);
  const cue = bodies.findIndex((b) => b.id === 0);

  for (const b of bodies) {
    for (let i = 0; i < g.segments.length; i++) {
      const s = g.segments[i];
      const rx = b.x - s.x, ry = b.y - s.y;
      const along = rx * s.dx + ry * s.dy;
      const dist = rx * s.nx + ry * s.ny - Rc;
      if (along >= 0 && along <= s.len && dist > -0.001 && dist < 2e-4) b.frozenSeg = s.rail;
    }
  }

  if (cue >= 0) {
    const c = bodies[cue];
    Object.assign(c, strikeVelocity(shot, R, mass));
    events.push({ k: 'cue', t: 0, s: shot.speed });
    if (c.vz < 0) tableBounce(c, R, PHYS.tableSoftCue);
  }

  const record = (i: number) => {
    const b = bodies[i];
    const list = tracks[i];
    const seg: Track = {
      t: b.t, st: b.st, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, ax: b.ax, ay: b.ay, az: b.az,
      wx: b.wx, wy: b.wy, wz: b.wz, lx: b.lx, ly: b.ly,
    };
    if (list.length && list[list.length - 1].t === b.t) list[list.length - 1] = seg;
    else list.push(seg);
  };

  const pairT = new Float64Array(n * n).fill(INF);
  let now = 0;

  const moving = (b: Body) => b.st === St.Slide || b.st === St.Roll || b.st === St.Air;
  const gone = (b: Body) => b.st === St.Pocket || b.st === St.Out;

  /** Próximo encontro da bola com tabela, bico ou caçapa. */
  function scheduleStatic(b: Body) {
    b.next = INF;
    b.hitKind = 0;
    if (!moving(b)) return;
    const T0 = b.trans - b.t;
    let T = T0;
    const ax = 0.5 * b.ax, ay = 0.5 * b.ay;
    const reach = (Math.sqrt(b.vx * b.vx + b.vy * b.vy) + Math.sqrt(ax * ax + ay * ay) * T) * T;
    // Longe de tudo: nem testa.
    if (hx - Math.abs(b.x) > reach + 0.13 && hy - Math.abs(b.y) > reach + 0.13) return;
    const { segments, arcs, pockets } = g;
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const rx = b.x - s.x, ry = b.y - s.y;
      const c0 = rx * s.nx + ry * s.ny - Rc;
      if (c0 < -0.4 * R || c0 > reach) continue;
      const t = firstContact(0, 0, ax * s.nx + ay * s.ny, b.vx * s.nx + b.vy * s.ny, c0, T);
      if (t < 0 || t >= T) continue;
      const px = rx + (b.vx + ax * t) * t, py = ry + (b.vy + ay * t) * t;
      const along = px * s.dx + py * s.dy;
      if (along < 0 || along > s.len) continue;
      T = t; b.hit = i; b.hitKind = 1;
    }
    const circle = (cx: number, cy: number, r: number, i: number, kind: 2 | 3) => {
      const rx = b.x - cx, ry = b.y - cy;
      const d2 = rx * rx + ry * ry;
      const lim = r + reach;
      if (d2 > lim * lim) return;
      const t = firstContact(
        ax * ax + ay * ay, 2 * (ax * b.vx + ay * b.vy),
        b.vx * b.vx + b.vy * b.vy + 2 * (ax * rx + ay * ry), 2 * (rx * b.vx + ry * b.vy), d2 - r * r, T,
      );
      if (t < 0 || t >= T) return;
      // Bola no ar passa por cima da caçapa; se cair dentro dela, o pouso resolve.
      if (kind === 3 && b.z + (b.vz + 0.5 * b.az * t) * t > 1.7 * R) return;
      T = t; b.hit = i; b.hitKind = kind;
    };
    for (let i = 0; i < arcs.length; i++) circle(arcs[i].x, arcs[i].y, arcs[i].r + Rc, i, 2);
    for (let i = 0; i < pockets.length; i++) circle(pockets[i].x, pockets[i].y, pockets[i].r, i, 3);
    if (b.hitKind) b.next = b.t + T;
  }

  function schedulePair(i: number, j: number) {
    const k = i < j ? i * n + j : j * n + i;
    const a = bodies[i], b = bodies[j];
    pairT[k] = INF;
    if (gone(a) || gone(b) || (!moving(a) && !moving(b))) return;
    const T = Math.min(a.trans, b.trans) - now;
    if (!(T > 0)) return;
    // As duas bolas já foram avançadas para `now` ou são reavaliadas ali.
    const ta = now - a.t, tb = now - b.t;
    const dvx = a.vx + a.ax * ta - (b.vx + b.ax * tb), dvy = a.vy + a.ay * ta - (b.vy + b.ay * tb);
    const dvz = a.vz + a.az * ta - (b.vz + b.az * tb);
    const px = a.x + (a.vx + 0.5 * a.ax * ta) * ta - (b.x + (b.vx + 0.5 * b.ax * tb) * tb);
    const py = a.y + (a.vy + 0.5 * a.ay * ta) * ta - (b.y + (b.vy + 0.5 * b.ay * tb) * tb);
    const pz = a.z + (a.vz + 0.5 * a.az * ta) * ta - (b.z + (b.vz + 0.5 * b.az * tb) * tb);
    const hx2 = 0.5 * (a.ax - b.ax), hy2 = 0.5 * (a.ay - b.ay), hz2 = 0.5 * (a.az - b.az);
    const Tl = T === INF ? 60 : T;
    const dist2 = px * px + py * py + pz * pz;
    const reach = 2 * R + (Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz) + Math.sqrt(hx2 * hx2 + hy2 * hy2 + hz2 * hz2) * Tl) * Tl;
    if (dist2 > reach * reach) return;
    const t = firstContact(
      hx2 * hx2 + hy2 * hy2 + hz2 * hz2,
      2 * (hx2 * dvx + hy2 * dvy + hz2 * dvz),
      dvx * dvx + dvy * dvy + dvz * dvz + 2 * (hx2 * px + hy2 * py + hz2 * pz),
      2 * (px * dvx + py * dvy + pz * dvz),
      dist2 - 4 * R * R, Tl,
    );
    if (t >= 0) pairT[k] = now + t;
  }

  function touch(i: number) {
    const b = bodies[i];
    setMotion(b, R);
    record(i);
    scheduleStatic(b);
    for (let j = 0; j < n; j++) if (j !== i) schedulePair(i, j);
  }

  if (cue >= 0) touch(cue);
  for (let i = 0; i < n; i++) if (i !== cue) { setMotion(bodies[i], R); record(i); }

  const unfreeze = (b: Body) => {
    if (b.frozenSeg < 0) return;
    if (hx - Rc - Math.abs(b.x) > 1e-3 && hy - Rc - Math.abs(b.y) > 1e-3) b.frozenSeg = -1;
  };
  /** Bolas praticamente encostadas no par que colide. `null` = colisão simples. */
  const clusterAround = (i: number, j: number): number[] | null => {
    const a = bodies[i], b = bodies[j];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const vn = ((a.vx - b.vx) * dx + (a.vy - b.vy) * dy + (a.vz - b.vz) * dz) / d;
    if (vn < CLUSTER_MIN_SPEED) return null;
    const lim = 2 * R + CLUSTER_GAP;
    const list = [i, j];
    for (let k = 0; k < list.length; k++) {
      const p = bodies[list[k]];
      for (let q = 0; q < n; q++) {
        const o = bodies[q];
        if (gone(o) || list.includes(q)) continue;
        const ex = Math.abs(o.x - p.x), ey = Math.abs(o.y - p.y);
        if (ex > lim + 0.02 || ey > lim + 0.02) continue;
        advance(o, now);
        const fx = o.x - p.x, fy = o.y - p.y, fz = o.z - p.z;
        if (fx * fx + fy * fy + fz * fz < lim * lim) list.push(q);
      }
    }
    if (list.length === 2) return null;
    // Bolas avançadas fora do grupo continuam na mesma trajetória; só o relógio delas mudou.
    return list;
  };
  const drop = (i: number, p: number) => {
    const b = bodies[i];
    events.push({ k: 'pocket', t: now, a: b.id, p, s: Math.sqrt(b.vx * b.vx + b.vy * b.vy) });
    b.st = St.Pocket;
    touch(i);
  };
  const escape = (i: number) => {
    events.push({ k: 'out', t: now, a: bodies[i].id, x: bodies[i].x, y: bodies[i].y });
    bodies[i].st = St.Out;
    touch(i);
  };

  const max = opt.maxEvents ?? 30000;
  for (let step = 0; step < max; step++) {
    let best = INF, bi = -1, bj = -1, mode = 0;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (b.next < best) { best = b.next; bi = i; mode = 1; }
      if (b.trans < best) { best = b.trans; bi = i; mode = 2; }
    }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const t = pairT[i * n + j];
      if (t < best) { best = t; bi = i; bj = j; mode = 3; }
    }
    if (best === INF) break;
    now = best;

    if (mode === 3) {
      const a = bodies[bi], b = bodies[bj];
      advance(a, now); advance(b, now);
      unfreeze(a); unfreeze(b);
      const group = clusterAround(bi, bj);
      if (group) {
        const hits: ClusterHit[] = [];
        const bs = group.map((i) => bodies[i]);
        const from = bs.map((q) => ({ x: q.x, y: q.y, z: q.z }));
        const dt = collideCluster(bs, R, mass, hits);
        // Trecho retilíneo cobrindo a duração do contato, para a animação não saltar.
        if (dt > 0) group.forEach((i, k) => {
          const q = bs[k], f = from[k];
          tracks[i].push({
            t: now, st: St.Slide, x: f.x, y: f.y, z: f.z, vx: (q.x - f.x) / dt, vy: (q.y - f.y) / dt, vz: (q.z - f.z) / dt,
            ax: 0, ay: 0, az: 0, wx: q.wx, wy: q.wy, wz: q.wz, lx: 0, ly: 0,
          });
        });
        for (const h of hits) {
          events.push({ k: 'bb', t: now + h.t, a: h.a.id, b: h.b.id, s: h.s, x: (h.a.x + h.b.x) / 2, y: (h.a.y + h.b.y) / 2 });
        }
        now += dt;
        for (const b2 of bs) { b2.t = now; unfreeze(b2); setMotion(b2, R); }
        for (const i of group) touch(i);
        if (opt.stopAtFirstHit && bs.some((q) => q.id === 0)) break;
        continue;
      }
      const s = collideBalls(a, b, R);
      events.push({ k: 'bb', t: now, a: a.id, b: b.id, s, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      // Atualiza o regime das duas antes de agendar, para o par ver velocidades novas.
      setMotion(a, R); setMotion(b, R);
      touch(bi); touch(bj);
      if (opt.stopAtFirstHit && (a.id === 0 || b.id === 0)) break;
    } else if (mode === 2) {
      const b = bodies[bi];
      const was = b.st;
      advance(b, now);
      if (was === St.Air) {
        b.z = R;
        const speed = -b.vz;
        const p = g.pockets.findIndex((q) => (b.x - q.x) * (b.x - q.x) + (b.y - q.y) * (b.y - q.y) < q.r * q.r);
        if (p >= 0) { drop(bi, p); continue; }
        if (Math.abs(b.x) > hx + 0.01 || Math.abs(b.y) > hy + 0.01) { escape(bi); continue; }
        tableBounce(b, R);
        events.push({ k: 'land', t: now, a: b.id, s: speed });
        if (b.vz > 0) b.z = R + 1e-9;
      } else if (was === St.Slide) {
        // Fim do deslizamento: rolamento puro exato.
        b.wx = -b.vy / R; b.wy = b.vx / R;
      } else if (was === St.Roll) {
        b.vx = b.vy = b.wx = b.wy = 0;
      } else if (was === St.Spin) b.wz = 0;
      touch(bi);
    } else {
      const b = bodies[bi];
      const { hitKind, hit } = b;
      advance(b, now);
      if (hitKind === 3) { drop(bi, hit); continue; }
      let nx: number, ny: number, rail: number;
      if (hitKind === 1) {
        const s = g.segments[hit];
        nx = s.nx; ny = s.ny; rail = s.rail;
      } else {
        const c = g.arcs[hit];
        nx = b.x - c.x; ny = b.y - c.y; rail = c.rail;
        const d = Math.sqrt(nx * nx + ny * ny);
        nx /= d; ny /= d;
      }
      // Alto demais para a borracha segurar: a bola pula para fora.
      if (b.st === St.Air && b.z - g.spec.noseH > OVER * R && b.vx * nx + b.vy * ny < -CLIMB) { escape(bi); continue; }
      const was = b.frozenSeg;
      unfreeze(b);
      const s = collideCushion(b, nx, ny, g);
      b.x += nx * 1e-9; b.y += ny * 1e-9;
      events.push({ k: 'bc', t: now, a: b.id, s, rail, frozen: was === rail && b.frozenSeg === rail, x: b.x, y: b.y });
      touch(bi);
    }
    const b = bodies[bi];
    if (!gone(b) && (Math.abs(b.x) > hx + 0.16 || Math.abs(b.y) > hy + 0.16)) escape(bi);
  }

  let duration = 0;
  for (const tr of tracks) if (tr.length) duration = Math.max(duration, tr[tr.length - 1].t);
  const final = bodies.filter((b) => !gone(b)).map((b) => ({ id: b.id, x: b.x, y: b.y }));
  return { ids: bodies.map((b) => b.id), tracks, events, duration, final };
}

export interface Sample { x: number; y: number; z: number; wx: number; wy: number; wz: number; vx: number; vy: number; vz?: number; st: St }

/** Estado de uma bola num instante qualquer. `hint` acelera a leitura sequencial. */
export function sampleTrack(track: Track[], t: number, out: Sample): Sample {
  let lo = 0, hi = track.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (track[m].t <= t) lo = m;
    else hi = m - 1;
  }
  const s = track[lo];
  const dt = s.st === St.Rest || s.st === St.Pocket || s.st === St.Out ? 0 : Math.max(0, t - s.t);
  out.x = s.x + (s.vx + 0.5 * s.ax * dt) * dt;
  out.y = s.y + (s.vy + 0.5 * s.ay * dt) * dt;
  out.z = s.z + (s.vz + 0.5 * s.az * dt) * dt;
  out.vx = s.vx + s.ax * dt;
  out.vy = s.vy + s.ay * dt;
  out.vz = s.vz + s.az * dt;
  out.wx = s.wx + s.lx * dt;
  out.wy = s.wy + s.ly * dt;
  out.wz = s.st === St.Air ? s.wz : decaySpin(s.wz, dt);
  out.st = s.st;
  return out;
}

/** Impressão digital do resultado, para conferir o lockstep entre os pares. */
export function hashBalls(b: BallPos[]): string {
  const f = new Float64Array(b.length * 3);
  b.forEach((p, i) => { f[i * 3] = p.id; f[i * 3 + 1] = p.x; f[i * 3 + 2] = p.y; });
  const u = new Uint8Array(f.buffer);
  let h = 2166136261;
  for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619);
  return (h >>> 0).toString(36);
}
