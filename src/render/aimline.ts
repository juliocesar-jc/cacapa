/**
 * Linhas de mira. Cada traço é uma fita deitada no pano com largura constante na tela:
 * núcleo nítido, halo suave, pontas que se dissolvem e um brilho que corre no sentido do jogo.
 */
import * as THREE from 'three';

export interface Pt { x: number; y: number }

const VERT = /* glsl */ `
  attribute vec2 side;
  attribute float along;
  uniform float px, view, taper, len;
  varying float v, s;
  void main() {
    v = side.x == 0.0 && side.y == 0.0 ? 0.0 : sign(uv.x);
    s = along;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    // Meia largura em metros para dar "px" pixels nesta distância.
    float w = px * -mv.z * 2.0 / (projectionMatrix[1][1] * view);
    w *= mix(1.0, 0.35, taper * smoothstep(0.0, 1.0, along / max(len, 1e-4)));
    vec3 p = position + vec3(side.x, 0.0, -side.y) * w;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;

const FRAG = /* glsl */ `
  uniform vec3 color;
  uniform float opacity, len, head, tail, dash, time;
  varying float v, s;
  void main() {
    float d = abs(v);
    float core = 1.0 - smoothstep(0.20, 0.34, d);
    float halo = exp(-d * d * 6.0) * (1.0 - smoothstep(0.7, 1.0, d)) * 0.30;
    float a = smoothstep(0.0, head, s) * (1.0 - smoothstep(len - tail, len, s));
    if (dash > 0.0) { float k = abs(fract(s / dash) - 0.5); a *= smoothstep(0.30, 0.22, k); }
    // Pulso que percorre a linha, bem discreto.
    float f = fract((s - time * 0.35) / 0.55);
    float run = smoothstep(0.0, 0.5, f) * smoothstep(1.0, 0.5, f);
    vec3 c = mix(color, vec3(1.0), core * (0.25 + 0.35 * run));
    gl_FragColor = vec4(c, (core * (0.72 + 0.28 * run) + halo) * a * opacity);
    #include <colorspace_fragment>
  }`;

export interface LineStyle { px: number; opacity: number; head: number; tail: number; taper: boolean; dash?: number }

export class AimLine {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor() {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { color: { value: new THREE.Color() }, opacity: { value: 1 }, len: { value: 1 }, head: { value: 0.02 }, tail: { value: 0.1 }, dash: { value: 0 }, time: { value: 0 }, px: { value: 4 }, view: { value: 800 }, taper: { value: 0 } },
    }));
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  hide() { this.mesh.visible = false; }

  draw(pts: Pt[], color: string, st: LineStyle) {
    this.mesh.visible = pts.length > 1;
    if (!this.mesh.visible) return;
    const pos: number[] = [], side: number[] = [], uv: number[] = [], along: number[] = [], idx: number[] = [];
    let s = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const ux = p.x - a.x, uy = p.y - a.y, lu = Math.hypot(ux, uy), wx = b.x - p.x, wy = b.y - p.y, lw = Math.hypot(wx, wy);
      s += lu;
      let tx = (lu ? ux / lu : 0) + (lw ? wx / lw : 0), ty = (lu ? uy / lu : 0) + (lw ? wy / lw : 0);
      let t = Math.hypot(tx, ty);
      if (t < 0.2) { tx = lu ? ux / lu : wx / lw; ty = lu ? uy / lu : wy / lw; t = 1; }
      tx /= t; ty /= t;
      for (const k of [1, -1]) {
        pos.push(p.x, 0.0016, -p.y);
        side.push(-ty * k, tx * k);
        uv.push(k, 0);
        along.push(s);
      }
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
    const g = this.mesh.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('side', new THREE.Float32BufferAttribute(side, 2));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    g.setIndex(idx);
    const u = this.mesh.material.uniforms;
    u.color.value.set(color);
    u.opacity.value = st.opacity;
    u.len.value = s;
    u.head.value = Math.min(st.head, s * 0.4) + 1e-4;
    u.tail.value = Math.min(st.tail, s) + 1e-4;
    u.px.value = st.px;
    u.taper.value = st.taper ? 1 : 0;
    u.dash.value = st.dash ?? 0;
  }

  frame(time: number, viewHeight: number) {
    const u = this.mesh.material.uniforms;
    u.time.value = time;
    u.view.value = viewHeight;
  }
}

/** Disco no pano: bola fantasma (miolo leve e aro) ou anel de destaque em volta de uma bola. */
export class AimDisc {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  constructor(ghost: boolean) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { color: { value: new THREE.Color() }, opacity: { value: 1 } },
      vertexShader: 'varying vec2 q; void main() { q = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: ghost
        ? `uniform vec3 color; uniform float opacity; varying vec2 q;
           void main() {
             float r = length(q) * 1.18, w = fwidth(r) * 1.2 + 0.012;
             float ring = 1.0 - smoothstep(0.035, 0.035 + w, abs(r - 0.955));
             float fill = (1.0 - smoothstep(0.93, 0.95, r)) * (0.05 + 0.20 * r * r);
             float glow = exp(-abs(r - 0.955) * 14.0) * 0.22 * (1.0 - smoothstep(1.1, 1.18, r));
             gl_FragColor = vec4(color, max(ring * 0.95, fill + glow) * opacity);
             #include <colorspace_fragment>
           }`
        : `uniform vec3 color; uniform float opacity; varying vec2 q;
           void main() {
             float r = length(q) * 1.7;
             float a = smoothstep(0.75, 1.02, r) * exp(-max(0.0, r - 1.02) * 5.0) * (1.0 - smoothstep(1.55, 1.7, r));
             gl_FragColor = vec4(color, a * 0.75 * opacity);
             #include <colorspace_fragment>
           }`,
    }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.scale = ghost ? 1.18 : 1.7;
  }
  private scale: number;

  show(p: Pt | null, R: number, color: string, opacity: number) {
    this.mesh.visible = !!p;
    if (!p) return;
    this.mesh.position.set(p.x, 0.0018, -p.y);
    this.mesh.scale.setScalar(R * this.scale);
    this.mesh.material.uniforms.color.value.set(color);
    this.mesh.material.uniforms.opacity.value = opacity;
  }
}
