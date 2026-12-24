/**
 * O taco: torneado em peças, com madeira clara de veio comprido, pontas de marchetaria, anéis de
 * latão e punho de linha. A medida de cada trecho segue `cueRadius`, a mesma conta que impede o
 * taco de atravessar a tabela, então o que se vê é o que a regra usa.
 */
import * as THREE from 'three';
import { CUE_LENGTH, cueRadius } from '../rules/cue';

export interface CueView { x: number; y: number; dx: number; dy: number; el: number; a: number; b: number; pull: number; visible: boolean }

/** Raio da sola, em metros. O painel de efeito desenha a marca neste tamanho. */
export const TIP_R = cueRadius(0);

/**
 * Onde fica a ponta da sola e para onde o taco segue (eixos da mesa, z para cima).
 * O eixo do taco passa exatamente pelo ponto (a, b) da bola, medido em raios.
 */
export function cuePose(c: Omit<CueView, 'visible'>, R: number) {
  const ce = Math.cos(c.el), se = Math.sin(c.el);
  const depth = Math.sqrt(Math.max(0, 1 - c.a * c.a - c.b * c.b));
  const back = R * depth + c.pull;
  return {
    x: c.x + R * (c.a * c.dy + c.b * se * c.dx) - back * ce * c.dx,
    y: c.y + R * (-c.a * c.dx + c.b * se * c.dy) - back * ce * c.dy,
    z: R + R * c.b * ce + back * se,
    /** Da sola para o punho. */
    ux: -ce * c.dx, uy: -ce * c.dy, uz: se,
  };
}

type RGB = readonly [number, number, number];
interface Style { dark: RGB; veneers: readonly string[]; point: RGB; wrap: string; fleck: string; metal: string }
/** Um taco por jogador: dá para saber de quem é a tacada só de olhar. */
const STYLES = {
  vinho: { dark: [74, 22, 18], veneers: ['#e9d7ae', '#1d1512', '#c8973f'], point: [214, 170, 112], wrap: '#17201c', fleck: '#d9d2bd', metal: '#d2a552' },
  petroleo: { dark: [14, 46, 56], veneers: ['#efe4c8', '#0c1c22', '#d2693a'], point: [222, 186, 132], wrap: '#101517', fleck: '#8fb7bd', metal: '#c9ccca' },
  iniciante: { dark: [150, 98, 52], veneers: ['#7a4a22'], point: [196, 146, 88], wrap: '#5a3b24', fleck: '#a98a63', metal: '#a08a66' },
  boteco: { dark: [58, 30, 17], veneers: ['#e3c25a', '#2c6b45'], point: [186, 120, 62], wrap: '#2a1a12', fleck: '#c9b07c', metal: '#b98a3c' },
  clube: { dark: [22, 58, 40], veneers: ['#f1e7cf', '#d0a94f'], point: [226, 192, 140], wrap: '#13211a', fleck: '#e4dcc4', metal: '#d8b25c' },
  profissional: { dark: [20, 21, 24], veneers: ['#d9dde0', '#c22f2a'], point: [52, 55, 62], wrap: '#0c0d0f', fleck: '#6f767d', metal: '#dfe3e6' },
  baianinho: { dark: [24, 18, 14], veneers: ['#f3c63c', '#1f8a52', '#f3ead2'], point: [232, 174, 58], wrap: '#1b1510', fleck: '#f0c753', metal: '#f2c24a' },
} satisfies Record<string, Style>;
export type CueStyle = keyof typeof STYLES;

const rand = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const rgb = (c: RGB, k = 1) => `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))).join(' ')})`;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}
function texture(c: HTMLCanvasElement, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 16;
  return t;
}

/** Veio ao longo do taco: fios compridos, quase paralelos. */
function grain(g: CanvasRenderingContext2D, w: number, h: number, base: RGB, seed: number, n: number, force: number) {
  const r = rand(seed);
  g.fillStyle = rgb(base);
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, l = h * (0.25 + r() * 0.9), sway = (r() - 0.5) * w * 0.03;
    g.strokeStyle = r() < 0.72 ? rgb(base, 0.62) : rgb(base, 1.16);
    g.globalAlpha = force * (0.25 + r() * 0.75);
    g.lineWidth = 0.6 + r() * r() * 3.2;
    for (const ox of [-w, 0, w]) {
      g.beginPath();
      g.moveTo(x + ox, y - l / 2);
      g.bezierCurveTo(x + ox + sway, y - l / 6, x + ox - sway, y + l / 6, x + ox + sway * 0.4, y + l / 2);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

/** Haste: madeira clara, poros curtos e o pó de giz que sobra perto da sola. */
function shaftTexture() {
  const w = 512, h = 2048, [c, g] = canvas(w, h), base: RGB = [229, 200, 150], r = rand(41);
  grain(g, w, h, base, 31, 150, 0.2);
  g.fillStyle = rgb(base, 0.6);
  for (let i = 0; i < 900; i++) { g.globalAlpha = 0.1 + r() * 0.2; g.fillRect(r() * w, r() * h, 1.2, 8 + r() * 34); }
  g.globalAlpha = 1;
  // v = 0 (a sola) fica no pé do desenho.
  const dust = g.createLinearGradient(0, h, 0, h * 0.8);
  dust.addColorStop(0, 'rgba(70,132,170,.42)');
  dust.addColorStop(1, 'rgba(70,132,170,0)');
  g.fillStyle = dust;
  g.fillRect(0, h * 0.8, w, h * 0.2);
  return texture(c);
}

/** Pontas de marchetaria: lâminas finas em volta de um miolo claro, afinando em direção à sola. */
function pointsTexture(s: Style) {
  const w = 1024, h = 1024, [c, g] = canvas(w, h);
  grain(g, w, h, s.dark, 57, 170, 0.34);
  const [wood, wg] = canvas(w, h);
  grain(wg, w, h, s.point, 71, 150, 0.3);
  const tri = (x: number, half: number, top: number) => { g.beginPath(); g.moveTo(x - half, -4); g.lineTo(x, top); g.lineTo(x + half, -4); g.closePath(); };
  for (let i = 0; i < 4; i++) {
    const long = i % 2 === 0, x = ((i + 0.5) * w) / 4, len = h * (long ? 0.95 : 0.72), half = w * 0.108;
    s.veneers.forEach((v, k) => { g.fillStyle = v; tri(x, half - k * 11, len - k * 62); g.fill(); });
    const n = s.veneers.length;
    g.save();
    tri(x, half - n * 11, len - n * 62);
    g.clip();
    g.drawImage(wood, 0, 0);
    g.restore();
    // Losango na base de cada ponta curta.
    if (!long) { g.fillStyle = s.veneers[0]; g.beginPath(); g.moveTo(x, 40); g.lineTo(x + 26, 130); g.lineTo(x, 220); g.lineTo(x - 26, 130); g.closePath(); g.fill(); }
  }
  return texture(c);
}

function wrapTextures(s: Style) {
  const w = 512, h = 1024, [c, g] = canvas(w, h), [d, b] = canvas(w, h), r = rand(91);
  g.fillStyle = s.wrap; g.fillRect(0, 0, w, h);
  g.fillStyle = s.fleck;
  for (let i = 0; i < 5200; i++) { g.globalAlpha = 0.2 + r() * 0.6; g.fillRect(r() * w, Math.floor(r() * 128) * 8 + 2, 3 + r() * 9, 4); }
  g.globalAlpha = 1;
  // Voltas da linha, bem juntas.
  for (let y = 0; y < h; y += 8) { const l = b.createLinearGradient(0, y, 0, y + 8); l.addColorStop(0, '#000'); l.addColorStop(0.5, '#fff'); l.addColorStop(1, '#000'); b.fillStyle = l; b.fillRect(0, y, w, 8); g.fillStyle = 'rgba(0,0,0,.32)'; g.fillRect(0, y, w, 1.6); }
  return [texture(c), texture(d, false)] as const;
}

/** Punho final: madeira escura com losangos de madrepérola entre dois frisos. */
function buttTexture(s: Style) {
  const w = 1024, h = 768, [c, g] = canvas(w, h);
  grain(g, w, h, s.dark, 113, 150, 0.34);
  for (let i = 0; i < 6; i++) {
    const x = ((i + 0.5) * w) / 6;
    const dia = (k: number, f: string | CanvasGradient) => { g.fillStyle = f; g.beginPath(); g.moveTo(x, h / 2 - 190 * k); g.lineTo(x + 58 * k, h / 2); g.lineTo(x, h / 2 + 190 * k); g.lineTo(x - 58 * k, h / 2); g.closePath(); g.fill(); };
    dia(1, s.veneers[0]);
    dia(0.82, rgb(s.dark, 0.6));
    const pearl = g.createLinearGradient(x - 40, h / 2 - 90, x + 40, h / 2 + 90);
    pearl.addColorStop(0, '#fdfaf0'); pearl.addColorStop(0.45, '#cfe2df'); pearl.addColorStop(0.7, '#f0d9d6'); pearl.addColorStop(1, '#fffdf4');
    dia(0.55, pearl);
  }
  for (const y of [46, h - 66]) for (let i = 0; i < 24; i++) { g.fillStyle = i % 2 ? s.veneers[0] : s.veneers[s.veneers.length - 1]; g.fillRect((i * w) / 24, y, w / 24 - 6, 20); }
  return texture(c);
}

/** Trechos do taco, em metros a partir da sola. */
const JOINT = 0.36, WRAP = 0.8, SLEEVE = 1.13, BUMPER = CUE_LENGTH - 0.022;

/** Peça torneada de `from` a `to`; `extra` é o quanto ela salta para fora do perfil. */
function turned(from: number, to: number, mat: THREE.Material, extra = 0, cap = false) {
  const n = Math.max(1, Math.ceil((to - from) / 0.05)), pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) { const s = from + ((to - from) * i) / n; pts.push(new THREE.Vector2(cueRadius(s) + extra, s)); }
  if (cap) for (let i = 1; i <= 6; i++) { const q = (i / 6) * (Math.PI / 2), r = cueRadius(to); pts.push(new THREE.Vector2(Math.max(0, r * Math.cos(q)), to + 0.008 * Math.sin(q))); }
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), mat);
  m.rotation.x = Math.PI / 2;
  m.castShadow = true;
  return m;
}

export class Cue {
  readonly group = new THREE.Group();
  private forearm = new THREE.MeshPhysicalMaterial({ roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.08 });
  private wrap = new THREE.MeshStandardMaterial({ roughness: 0.86, bumpScale: 0.6 });
  private butt = new THREE.MeshPhysicalMaterial({ roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.08 });
  private metal = new THREE.MeshStandardMaterial({ metalness: 0.95, roughness: 0.22 });
  private style: CueStyle | null = null;
  private made = new Map<CueStyle, { points: THREE.Texture; wrap: THREE.Texture; bump: THREE.Texture; butt: THREE.Texture }>();

  constructor() {
    const std = (color: string, roughness: number) => new THREE.MeshStandardMaterial({ color, roughness });
    const black = new THREE.MeshPhysicalMaterial({ color: '#12100e', roughness: 0.25, clearcoat: 1 });
    // Sola de couro com giz, arredondada: a ponta do arco está na origem.
    const r = TIP_R, dome = 0.0024, tip: THREE.Vector2[] = [];
    for (let i = 0; i <= 8; i++) { const q = (i / 8) * (Math.PI / 2); tip.push(new THREE.Vector2(r * Math.sin(q), dome * (1 - Math.cos(q)))); }
    // O couro abre um pouco com o uso.
    tip.push(new THREE.Vector2(r * 1.09, 0.0044), new THREE.Vector2(r * 1.09, 0.0068), new THREE.Vector2(r * 1.02, 0.0088));
    const leather = new THREE.Mesh(new THREE.LatheGeometry(tip, 32), std('#3d8fc4', 0.96));
    leather.rotation.x = Math.PI / 2;
    leather.castShadow = true;
    this.group.add(
      leather,
      turned(0.0088, 0.0102, std('#241a14', 0.7)),
      turned(0.0102, 0.03, new THREE.MeshPhysicalMaterial({ color: '#f3ecdc', roughness: 0.22, clearcoat: 0.8 })),
      turned(0.03, 0.0318, black, 0.00004),
      turned(0.0318, JOINT, new THREE.MeshPhysicalMaterial({ map: shaftTexture(), roughness: 0.34, clearcoat: 0.55, clearcoatRoughness: 0.2 })),
      turned(JOINT, JOINT + 0.004, this.metal, 0.00025),
      turned(JOINT + 0.004, JOINT + 0.016, black, 0.0001),
      turned(JOINT + 0.016, JOINT + 0.02, this.metal, 0.00025),
      turned(JOINT + 0.02, WRAP, this.forearm),
      turned(WRAP, WRAP + 0.005, this.metal, 0.0003),
      turned(WRAP + 0.005, SLEEVE, this.wrap, 0.00015),
      turned(SLEEVE, SLEEVE + 0.005, this.metal, 0.0003),
      turned(SLEEVE + 0.005, BUMPER - 0.006, this.butt),
      turned(BUMPER - 0.006, BUMPER, this.metal, 0.0002),
      turned(BUMPER, BUMPER + 0.014, std('#15120f', 0.92), 0, true),
    );
    this.group.visible = false;
    this.setStyle('vinho');
  }

  setStyle(k: CueStyle) {
    if (k === this.style) return;
    this.style = k;
    const s: Style = STYLES[k];
    const t = this.textures(k);
    this.forearm.map = t.points; this.wrap.map = t.wrap; this.wrap.bumpMap = t.bump; this.butt.map = t.butt;
    this.metal.color.set(s.metal);
    for (const m of [this.forearm, this.wrap, this.butt]) m.needsUpdate = true;
  }

  /** Texturas de um taco, feitas uma vez só. */
  textures(k: CueStyle) {
    let t = this.made.get(k);
    if (!t) { const s: Style = STYLES[k], [wrap, bump] = wrapTextures(s); t = { points: pointsTexture(s), wrap, bump, butt: buttTexture(s) }; this.made.set(k, t); }
    return t;
  }

  private to = new THREE.Vector3();
  place(c: CueView, R: number) {
    this.group.visible = c.visible;
    if (!c.visible) return;
    const p = cuePose(c, R);
    this.group.position.set(p.x, p.z, -p.y);
    this.group.lookAt(this.to.set(p.x + p.ux, p.z + p.uz, -(p.y + p.uy)));
  }
}
