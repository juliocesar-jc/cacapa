/**
 * Mira no pano, no estilo da sinuca do GTA 6: faixas translúcidas com 0,6 da largura da bola e duas
 * bordas claras, anéis do tamanho da bola nos contatos e um contorno que pulsa na bola visada.
 * Medidas em diâmetros (D), tiradas de quadros do jogo; o desenho e o código são próprios.
 */
import * as THREE from 'three';
import type { Band, Fade, Pt } from '../game/guide';

/** Branco levemente quente. */
const WARM = '#fff8ea';
const HALF = 0.3, EDGE = 0.055, RING = 0.095, FAN = Math.tan((12 * Math.PI) / 180), MARGIN = 0.16;
/** Período do pulso da bola visada, em segundos. */
export const PULSE = 1.25;
const RINGS = 8;

/** Mistura meio aditiva: a cor do pano aparece por baixo e a faixa parece luz, não tinta. */
const blend = {
  transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
} as const;
const END = /* glsl */ `
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  a *= opacity;
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * 0.72);`;

const FADES: Record<Fade, number> = { rise: 0, hold: 1, melt: 2, late: 3 };

export class AimBand {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor(rings: THREE.IUniform<THREE.Vector3[]>, opacity: THREE.IUniform<number>) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      ...blend,
      uniforms: { color: { value: new THREE.Color(WARM) }, opacity, rings, len: { value: 1 }, kind: { value: 0 }, D: { value: 0.057 } },
      vertexShader: /* glsl */ `
        attribute vec3 band;
        varying vec3 q; varying vec2 w;
        void main() { q = band; w = vec2(position.x, -position.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // q: distância ao eixo, meia largura e distância ao começo, tudo em D.
      fragmentShader: /* glsl */ `
        uniform vec3 color, rings[${RINGS}];
        uniform float opacity, len, kind, D;
        varying vec3 q; varying vec2 w;
        void main() {
          float x = abs(q.x), px = max(fwidth(q.x), 1e-5);
          float inside = 1.0 - smoothstep(q.y - px * 0.5, q.y + px * 0.5, x);
          float e = max(${EDGE}, px * 1.35);
          float edge = smoothstep(q.y - e - px * 0.5, q.y - e + px * 0.5, x);
          float t = clamp(q.z / len, 0.0, 1.0), f, b;
          if (kind < 0.5) { f = 0.04 + 0.34 * pow(t, 1.5); b = 0.10 + 0.70 * pow(t, 1.3); }
          else if (kind < 1.5) { f = 0.26; b = 0.66; }
          else if (kind < 2.5) { f = 0.26 * (1.0 - t); b = 0.75 * (1.0 - t); }
          else { float k = 1.0 - smoothstep(0.35, 1.0, t); f = 0.26 * k; b = 0.70 * k; }
          float a = mix(f, b, edge) * inside;
          // As faixas encostam nos anéis sem passar por cima deles.
          for (int i = 0; i < ${RINGS}; i++) {
            float r = distance(w, rings[i].xy), p = max(fwidth(r), 1e-6);
            a *= rings[i].z > 0.0 ? smoothstep(rings[i].z - p, rings[i].z, r) : 1.0;
          }
          if (a < 0.002) discard;
          ${END}
        }`,
    }));
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  hide() { this.mesh.visible = false; }

  draw({ pts, fade, fan }: Band, D: number) {
    this.mesh.visible = pts.length > 1;
    if (!this.mesh.visible) return;
    const pos: number[] = [], band: number[] = [], idx: number[] = [];
    let s = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      s += Math.hypot(p.x - a.x, p.y - a.y);
      const tx = b.x - a.x, ty = b.y - a.y, l = Math.hypot(tx, ty) || 1;
      const h = HALF + (fan ? (s / D) * FAN : 0), m = (h + MARGIN) * D;
      for (const k of [1, -1]) {
        pos.push(p.x - (ty / l) * k * m, 0.0016, -(p.y + (tx / l) * k * m));
        band.push(k * (h + MARGIN), h, s / D);
      }
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
    const g = this.mesh.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('band', new THREE.Float32BufferAttribute(band, 3));
    g.setIndex(idx);
    const u = this.mesh.material.uniforms;
    u.len.value = Math.max(s / D, 1e-4);
    u.kind.value = FADES[fade];
    u.D.value = D;
  }
}

/** Anel com miolo translúcido, do diâmetro da bola. */
export class AimRing {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  constructor(opacity: THREE.IUniform<number>) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.ShaderMaterial({
      ...blend,
      uniforms: { color: { value: new THREE.Color(WARM) }, opacity },
      vertexShader: 'varying vec2 q; void main() { q = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 color; uniform float opacity; varying vec2 q;
        void main() {
          float r = length(q), px = max(fwidth(r), 1e-5), k = max(${RING}, px * 1.5);
          float disc = 1.0 - smoothstep(0.5 - px * 0.5, 0.5 + px * 0.5, r);
          float ring = smoothstep(0.5 - k - px * 0.5, 0.5 - k + px * 0.5, r);
          float a = disc * mix(0.32, 0.88, ring);
          if (a < 0.002) discard;
          ${END}
        }`,
    }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }
  show(p: Pt, D: number, color: string) {
    this.mesh.visible = true;
    this.mesh.position.set(p.x, 0.0016, -p.y);
    this.mesh.scale.setScalar(D);
    this.mesh.material.uniforms.color.value.set(color);
  }
}

/** Guarda o conjunto de faixas e anéis, criando mais só quando precisa. */
export class AimGuide {
  readonly group = new THREE.Group();
  private bands: AimBand[] = [];
  private discs: AimRing[] = [];
  private opacity = { value: 0 };
  private rings = { value: Array.from({ length: RINGS }, () => new THREE.Vector3()) };
  private goal = 0;

  hide() { this.group.visible = false; this.opacity.value = 0; }

  draw(bands: Band[], rings: (Pt & { color?: string })[], D: number, strength: number) {
    this.group.visible = true;
    this.goal = strength;
    this.rings.value.forEach((v, i) => { const r = rings[i]; if (r) v.set(r.x, r.y, D / 2); else v.setScalar(0); });
    while (this.bands.length < bands.length) { const b = new AimBand(this.rings, this.opacity); this.bands.push(b); this.group.add(b.mesh); }
    this.bands.forEach((b, i) => { if (bands[i]) b.draw(bands[i], D); else b.hide(); });
    while (this.discs.length < Math.min(RINGS, rings.length)) { const d = new AimRing(this.opacity); this.discs.push(d); this.group.add(d.mesh); }
    this.discs.forEach((d, i) => { if (rings[i]) d.show(rings[i], D, rings[i].color ?? WARM); else d.mesh.visible = false; });
  }

  /** Surge rápido, sem piscar. */
  frame(dt: number) { this.opacity.value += (this.goal - this.opacity.value) * (1 - Math.exp(-dt * 28)); }
}

/* ------------------------------------------------------- realce da bola */

export interface Glow { on: { value: number }; edge: { value: number }; tint: { value: THREE.Color } }

/** Prepara o material da bola para o contorno: fica por dentro da silhueta, com um véu que deixa a bola fosca. */
export function addGlow(m: THREE.MeshPhysicalMaterial): Glow {
  const u: Glow = { on: { value: 0 }, edge: { value: 0.87 }, tint: { value: new THREE.Color(WARM) } };
  m.onBeforeCompile = (s) => {
    s.uniforms.glowOn = u.on; s.uniforms.glowEdge = u.edge; s.uniforms.glowTint = u.tint;
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'uniform float glowOn, glowEdge; uniform vec3 glowTint;\nvoid main() {')
      // Número e listra borram sob o véu.
      .replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'texture2D( map, vMapUv, glowOn * 4.5 )'))
      .replace('#include <colorspace_fragment>', /* glsl */ `#include <colorspace_fragment>
        if (glowOn > 0.0) {
          float gn = dot(normalize(vNormal), normalize(vViewPosition)), gs = sqrt(max(0.0, 1.0 - gn * gn));
          float ga = max(0.24, 0.9 * smoothstep(glowEdge - 0.02, glowEdge + 0.02, gs)) * glowOn;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, glowTint, ga);
        }`);
  };
  m.customProgramCacheKey = () => 'bola-com-realce';
  return u;
}
