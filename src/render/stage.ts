import * as THREE from 'three';
import type { Mode } from '../rules';
import { tableOf } from '../rules';
import { tableGeometry, type TableGeometry } from '../physics/table';
import { ballTexture, blobTexture, caquinhoTexture, CLOTHS, wallTexture, woodTexture } from './textures';
import { BACK, FRAME } from '../rules/cue';
import { CABINET, ROOM, stepLoose, type Loose, type Solid } from './loose';
import { buildTable } from './table';

export type CamMode = 'mira' | 'topo' | 'livre';
export interface GuideView {
  path: { x: number; y: number }[];
  ghost: { x: number; y: number } | null;
  object: [number, number, number, number] | null;
  after: [number, number, number, number] | null;
  legal: boolean;
}
export interface CueView { x: number; y: number; dx: number; dy: number; el: number; a: number; b: number; pull: number; visible: boolean }

const FLOOR = ROOM.floor;
const P = (x: number, y: number, z: number, o = new THREE.Vector3()) => o.set(x, z, -y);
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

export interface BallObj { id: number; mesh: THREE.Mesh; blob: THREE.Mesh; x: number; y: number; z: number; visible: boolean }

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.03, 30);
  g: TableGeometry = tableGeometry('pool');
  balls = new Map<number, BallObj>();
  /** Posição da caixa de som, para o áudio espacial. */
  readonly radioPos = new THREE.Vector3();

  camMode: CamMode = 'topo';
  yaw = 0; pitch = 0.4; dist = 1.05;
  orbit = { yaw: 0.7, pitch: 0.55, dist: 2.7 };
  topZoom = 1;
  /** Inclinação do taco: a câmera da mira sobe junto para ele não tampar a jogada. */
  cueLift = 0;
  /** Espaço ocupado pela interface, em pixels, para centralizar a mesa no que sobra. */
  inset = { top: 0, right: 0, bottom: 0, left: 0 };
  private camPos = new THREE.Vector3(0, 3, 0.01);
  private camLook = new THREE.Vector3();
  private focus = { x: 0, y: 0, dx: 1, dy: 0 };
  private snap = true;

  private table: THREE.Group | null = null;
  private lamp = new THREE.Group();
  private spots: THREE.SpotLight[] = [];
  private cue = new THREE.Group();
  private guide = new THREE.Group();
  private ribbons: THREE.Mesh[] = [];
  private ghost: THREE.Mesh;
  private targetRing: THREE.Mesh;
  private markers: THREE.Mesh[] = [];
  private handDisc: THREE.Mesh;
  private cone!: THREE.Mesh;
  private dial!: THREE.MeshStandardMaterial;
  private board!: { c: HTMLCanvasElement; t: THREE.CanvasTexture };
  private textures = new Map<string, THREE.Texture>();
  private mode: Mode = 'bola8';
  private key = '';
  private ray = new THREE.Raycaster();
  private quality: 'baixa' | 'media' | 'alta' = 'alta';
  private slow = 0;
  private auto = true;
  private clock = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color('#0d0906');
    this.scene.fog = new THREE.Fog('#0d0906', 4.5, 9);
    this.buildRoom();
    this.buildLights();
    this.buildCue();
    this.scene.add(this.guide);

    const flat = (color: string, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), flat('#fff6df', i === 0 ? 0.75 : 0.6));
      m.renderOrder = 2;
      m.frustumCulled = false;
      this.ribbons.push(m);
      this.guide.add(m);
    }
    this.ghost = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), flat('#fff6df', 0.9));
    this.targetRing = new THREE.Mesh(new THREE.RingGeometry(1.12, 1.28, 48), flat('#ffc845', 0.95));
    this.handDisc = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.5, 48), flat('#fff6df', 0.8));
    for (const m of [this.ghost, this.targetRing, this.handDisc]) {
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 3;
      m.visible = false;
      this.scene.add(m);
    }
    this.setTable('bola8', 'verde');
    this.resize();
  }

  /* -------------------------------------------------------------- cenário */

  private buildRoom() {
    const caq = caquinhoTexture();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 7.4), new THREE.MeshStandardMaterial({ color: '#8d7f78', map: caq.map, roughnessMap: caq.rough, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const wall = (w: number, x: number, z: number, ry: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 3), new THREE.MeshStandardMaterial({ color: '#b5aca0', map: wallTexture(w / 1.4), roughness: 0.75 }));
      m.position.set(x, FLOOR + 1.5, z);
      m.rotation.y = ry;
      m.receiveShadow = true;
      this.scene.add(m);
    };
    wall(9, 0, -3.7, 0);
    wall(9, 0, 3.7, Math.PI);
    wall(7.4, -4.5, 0, Math.PI / 2);
    wall(7.4, 4.5, 0, -Math.PI / 2);

    // Caixa de som com rádio, no canto
    const box = new THREE.Group();
    const wood = new THREE.MeshPhysicalMaterial({ map: woodTexture([120, 62, 28], 3, [1, 1]), roughness: 0.4, clearcoat: 0.5 });
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.05, 0.42), wood);
    cab.position.y = 0.525;
    const grille = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.62), new THREE.MeshStandardMaterial({ color: '#1a1512', roughness: 0.95 }));
    grille.position.set(0, 0.38, 0.2115);
    this.cone = new THREE.Mesh(new THREE.SphereGeometry(0.17, 32, 16, 0, Math.PI * 2, 0, 0.9), new THREE.MeshStandardMaterial({ color: '#4a3b30', roughness: 0.7 }));
    this.cone.rotation.x = Math.PI / 2;
    this.cone.position.set(0, 0.38, 0.12);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.014, 12, 40), new THREE.MeshStandardMaterial({ color: '#b08a45', metalness: 0.9, roughness: 0.35 }));
    rim.position.set(0, 0.38, 0.215);
    this.dial = new THREE.MeshStandardMaterial({ color: '#2a1a08', emissive: '#ffae3d', emissiveIntensity: 0.15, roughness: 0.4 });
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.14), this.dial);
    dial.position.set(0, 0.85, 0.2115);
    for (const x of [-0.2, 0.2]) {
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.03, 20), rim.material);
      k.rotation.x = Math.PI / 2;
      k.position.set(x, 0.72, 0.222);
      box.add(k);
    }
    box.add(cab, grille, this.cone, rim, dial);
    box.traverse((o) => { o.castShadow = true; });
    box.position.set(2.75, FLOOR, -2.75);
    box.rotation.y = -0.62;
    this.radioPos.set(2.75, FLOOR + 0.45, -2.75);
    this.scene.add(box);

    // Lousa da linha de fora
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 512;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    this.board = { c, t };
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.35 }));
    b.position.set(0.2, 1.02, -3.66);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 0.04), wood);
    fr.position.set(0.2, 1.02, -3.685);
    this.scene.add(b, fr);
    this.setBoard('Linha de fora', []);
  }

  setBoard(title: string, lines: string[]) {
    const { c, t } = this.board, g = c.getContext('2d')!;
    g.fillStyle = '#1b2a24';
    g.fillRect(0, 0, 768, 512);
    g.fillStyle = 'rgba(255,255,255,.03)';
    for (let i = 0; i < 9; i++) g.fillRect((i * 137) % 700, (i * 83) % 470, 190, 34);
    g.fillStyle = '#f3ecd6';
    g.font = '700 58px "Bricolage Grotesque Variable", sans-serif';
    g.fillText(title, 44, 86);
    g.fillStyle = '#ffc845';
    g.fillRect(44, 108, 180, 5);
    g.fillStyle = '#e7dfc8';
    g.font = '500 44px "Bricolage Grotesque Variable", sans-serif';
    (lines.length ? lines : ['ninguém esperando']).slice(0, 6).forEach((l, i) => g.fillText(l.slice(0, 28), 44, 178 + i * 58));
    t.needsUpdate = true;
  }

  private buildLights() {
    // Ambiente próprio para os reflexos: sala escura com três luminárias.
    const env = new THREE.Scene();
    env.background = new THREE.Color('#1a120b');
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(16, 13, 9) });
    for (const x of [-0.85, 0, 0.85]) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.24, 24), glow);
      m.position.set(x, 1.5, 0);
      m.rotation.x = Math.PI / 2;
      env.add(m);
    }
    const side = new THREE.MeshBasicMaterial({ color: '#4a3420', side: THREE.BackSide });
    env.add(new THREE.Mesh(new THREE.BoxGeometry(9, 5, 7.4), side));
    const cl = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.6), new THREE.MeshBasicMaterial({ color: '#14693f' }));
    cl.rotation.x = -Math.PI / 2;
    cl.position.y = -0.2;
    env.add(cl);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(env, 0.01).texture;
    this.scene.environmentIntensity = 0.55;
    pm.dispose();

    this.scene.add(new THREE.HemisphereLight('#ffdcae', '#3a1c10', 0.3));
    const shade = new THREE.MeshStandardMaterial({ color: '#14402c', roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide });
    const bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.1, 2) });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 2.2, 12), new THREE.MeshStandardMaterial({ color: '#b08a45', metalness: 0.9, roughness: 0.3 }));
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 1.42;
    this.lamp.add(bar);
    for (const x of [-0.85, 0, 0.85]) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.2, 0.17, 32, 1, true), shade);
      s.position.set(x, 1.3, 0);
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), bulb);
      b.position.set(x, 1.27, 0);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.8, 6), bar.material);
      rod.position.set(x * 0.8, 1.82, 0);
      this.lamp.add(s, b, rod);
      const l = new THREE.SpotLight('#ffe9c9', 3.3, 5.5, 1.12, 0.55, 1.7);
      l.position.set(x, 1.3, 0);
      l.target.position.set(x * 1.02, 0, 0);
      l.shadow.mapSize.set(1024, 1024);
      l.shadow.camera.near = 0.3;
      l.shadow.camera.far = 3.2;
      l.shadow.bias = -0.0004;
      l.shadow.normalBias = 0.004;
      l.shadow.radius = 4;
      this.spots.push(l);
      this.scene.add(l, l.target);
    }
    this.scene.add(this.lamp);
    const amber = new THREE.PointLight('#ff9a3c', 3.2, 5, 1.8);
    amber.position.set(2.5, 0.7, -2.5);
    const teal = new THREE.PointLight('#5fb7c9', 2.2, 6, 1.7);
    teal.position.set(-3.4, 1.2, -2.6);
    this.scene.add(amber, teal);
  }

  private buildCue() {
    const add = (r1: number, r2: number, len: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, 24), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.z = z + len / 2;
      m.castShadow = true;
      this.cue.add(m);
    };
    // O taco se estende para +z local, com a sola na origem.
    add(0.0062, 0.0063, 0.008, 0, new THREE.MeshStandardMaterial({ color: '#2f6f9e', roughness: 0.95 }));
    add(0.0064, 0.0066, 0.022, 0.008, new THREE.MeshStandardMaterial({ color: '#f1ead9', roughness: 0.4 }));
    add(0.0066, 0.0102, 0.72, 0.03, new THREE.MeshPhysicalMaterial({ map: woodTexture([214, 168, 108], 31, [1, 2]), roughness: 0.4, clearcoat: 0.6 }));
    add(0.0103, 0.0106, 0.016, 0.75, new THREE.MeshStandardMaterial({ color: '#c49a4e', metalness: 0.9, roughness: 0.3 }));
    add(0.0106, 0.0122, 0.2, 0.766, new THREE.MeshPhysicalMaterial({ map: woodTexture([88, 20, 16], 33, [1, 2]), roughness: 0.3, clearcoat: 0.8 }));
    add(0.0123, 0.0136, 0.3, 0.966, new THREE.MeshStandardMaterial({ color: '#16211d', roughness: 0.8 }));
    add(0.0137, 0.0143, 0.17, 1.266, new THREE.MeshPhysicalMaterial({ map: woodTexture([88, 20, 16], 34, [1, 2]), roughness: 0.3, clearcoat: 0.8 }));
    this.scene.add(this.cue);
    this.cue.visible = false;
  }

  setTable(mode: Mode, cloth: keyof typeof CLOTHS) {
    const kind = tableOf(mode);
    const key = kind + cloth;
    this.mode = mode;
    if (key === this.key) return;
    this.key = key;
    this.g = tableGeometry(kind);
    if (this.table) {
      this.scene.remove(this.table);
      this.table.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.MeshStandardMaterial).map?.dispose(); (o.material as THREE.Material).dispose(); } });
    }
    this.table = buildTable(this.g, cloth);
    this.scene.add(this.table);
    for (const m of this.markers) this.scene.remove(m);
    this.markers = this.g.pockets.map((p) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(p.r + 0.008, p.r + 0.02, 48), new THREE.MeshBasicMaterial({ color: '#ffc845', transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.copy(P(p.x, p.y, this.g.spec.noseH + 0.012));
      m.renderOrder = 4;
      m.visible = false;
      this.scene.add(m);
      return m;
    });
    for (const id of [...this.balls.keys()]) this.removeBall(id);
    this.clearLoose();
  }

  /* ---------------------------------------------------------------- bolas */

  private blobMat: THREE.MeshBasicMaterial | null = null;
  ball(id: number): BallObj {
    const have = this.balls.get(id);
    const kind = `${this.mode === 'brasileira' ? 's' : 'p'}${id}`;
    if (have && have.mesh.name === kind) return have;
    if (have) this.removeBall(id);
    const R = this.g.spec.R;
    let map = this.textures.get(kind);
    if (!map) { map = ballTexture(this.mode, id); this.textures.set(kind, map); }
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 32), new THREE.MeshPhysicalMaterial({ map, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.35 }));
    mesh.name = kind;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const a = id * 2.4;
    mesh.quaternion.setFromEuler(new THREE.Euler(-0.9 + Math.sin(a) * 0.5, a, Math.cos(a) * 0.4));
    this.blobMat ??= new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.8 });
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(R * 3, R * 3), this.blobMat);
    blob.rotation.x = -Math.PI / 2;
    blob.renderOrder = 1;
    this.scene.add(mesh, blob);
    const b: BallObj = { id, mesh, blob, x: 0, y: 0, z: R, visible: true };
    this.balls.set(id, b);
    return b;
  }

  removeBall(id: number) {
    const b = this.balls.get(id);
    if (!b) return;
    this.scene.remove(b.mesh, b.blob);
    b.mesh.geometry.dispose();
    b.blob.geometry.dispose();
    (b.mesh.material as THREE.Material).dispose();
    this.balls.delete(id);
  }

  place(id: number, x: number, y: number, z = this.g.spec.R, visible = true) {
    const b = this.ball(id);
    b.x = x; b.y = y; b.z = z; b.visible = visible;
    P(x, y, z, b.mesh.position);
    b.mesh.visible = visible;
    const lift = z - this.g.spec.R;
    b.blob.visible = visible && lift < 0.1 && lift > -0.004;
    b.blob.position.set(x, 0.0008, -y);
  }

  private axis = new THREE.Vector3();
  private dq = new THREE.Quaternion();
  spin(id: number, wx: number, wy: number, wz: number, dt: number) {
    const b = this.balls.get(id);
    const w = Math.sqrt(wx * wx + wy * wy + wz * wz);
    if (!b || w < 1e-4) return;
    this.axis.set(wx / w, wz / w, -wy / w);
    b.mesh.quaternion.premultiply(this.dq.setFromAxisAngle(this.axis, w * dt)).normalize();
  }

  /* ---------------------------------------------------- bolas pelo chão */

  private loose: { b: Loose; mesh: THREE.Mesh }[] = [];
  onFloorHit: (speed: number, x: number) => void = () => {};

  /** A bola pulou da mesa: vira um objeto solto, independente da partida. */
  release(id: number, vx: number, vy: number, vz: number) {
    const o = this.ball(id);
    const mesh = new THREE.Mesh(o.mesh.geometry.clone(), (o.mesh.material as THREE.Material).clone());
    mesh.castShadow = true;
    mesh.quaternion.copy(o.mesh.quaternion);
    const R = this.g.spec.R;
    this.loose.push({ b: { x: o.x, y: o.y, z: o.z, vx, vy, vz, R, wx: -vy / R, wy: vx / R, age: 0 }, mesh });
    this.scene.add(mesh);
    this.place(id, o.x, o.y, o.z, false);
  }

  private updateLoose(dt: number) {
    if (!this.loose.length) return;
    const { L, W, noseH } = this.g.spec;
    const solids: Solid[] = [{ x: 0, y: 0, hx: L / 2 + FRAME, hy: W / 2 + FRAME, top: noseH + 0.006 }, CABINET];
    this.loose = this.loose.filter(({ b, mesh }) => {
      stepLoose(b, dt, solids, (v) => { if (v > 0.3) this.onFloorHit(v, b.x); });
      P(b.x, b.y, b.z, mesh.position);
      const w = Math.hypot(b.wx, b.wy);
      if (w > 1e-3) mesh.quaternion.premultiply(this.dq.setFromAxisAngle(this.axis.set(b.wx / w, 0, -b.wy / w), w * dt));
      mesh.scale.setScalar(Math.min(1, Math.max(0.001, (7 - b.age) / 0.35)));
      if (b.age < 7) return true;
      this.dropLoose(mesh);
      return false;
    });
  }
  private dropLoose(mesh: THREE.Mesh) {
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }
  clearLoose() { for (const l of this.loose) this.dropLoose(l.mesh); this.loose = []; }

  /* ----------------------------------------------------- taco, mira, marcas */

  setCue(c: CueView) {
    this.cue.visible = c.visible;
    if (!c.visible) return;
    const R = this.g.spec.R, ce = Math.cos(c.el), se = Math.sin(c.el);
    const rx = c.dy, ry = -c.dx;
    const depth = Math.sqrt(Math.max(0, 1 - c.a * c.a - c.b * c.b));
    // Ponto da sola na bola, recuado ao longo do taco.
    const back = R * depth + 0.004 + c.pull;
    const ux = se * c.dx, uy = se * c.dy, uz = ce;
    const x = c.x + R * (c.a * rx + c.b * ux) - back * ce * c.dx;
    const y = c.y + R * (c.a * ry + c.b * uy) - back * ce * c.dy;
    const z = R + R * c.b * uz + back * se;
    P(x, y, z, this.cue.position);
    this.cue.lookAt(P(x - ce * c.dx, y - ce * c.dy, z + se));
  }

  private ribbon(m: THREE.Mesh, pts: { x: number; y: number }[], w: number, fade: boolean) {
    m.visible = pts.length > 1;
    if (!m.visible) return;
    const pos: number[] = [], idx: number[] = [], col: number[] = [];
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = (-(b.y - a.y) / l) * w, ny = ((b.x - a.x) / l) * w;
      pos.push(p.x + nx, 0.0016, -(p.y + ny), p.x - nx, 0.0016, -(p.y - ny));
      const al = fade ? 1 - i / (pts.length - 1) : 1;
      col.push(1, 1, 1, al, 1, 1, 1, al);
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
    const g = m.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    const mat = m.material as THREE.MeshBasicMaterial;
    mat.vertexColors = true;
    mat.side = THREE.DoubleSide;
  }

  setGuide(v: GuideView | null) {
    this.guide.visible = !!v;
    this.ghost.visible = !!v?.ghost;
    if (!v) return;
    const color = v.legal ? '#fff6df' : '#ff7a5c';
    for (const m of [...this.ribbons, this.ghost]) (m.material as THREE.MeshBasicMaterial).color.set(color);
    this.ribbon(this.ribbons[0], v.path, 0.0017, false);
    const seg = (s: [number, number, number, number] | null) => (s ? Array.from({ length: 9 }, (_, i) => ({ x: s[0] + ((s[2] - s[0]) * i) / 8, y: s[1] + ((s[3] - s[1]) * i) / 8 })) : []);
    this.ribbon(this.ribbons[1], seg(v.object), 0.0024, true);
    this.ribbon(this.ribbons[2], seg(v.after), 0.0013, true);
    if (v.ghost) {
      this.ghost.position.set(v.ghost.x, 0.0018, -v.ghost.y);
      this.ghost.scale.setScalar(this.g.spec.R);
    }
  }

  setTargetRing(id: number | null) {
    const b = id === null ? undefined : this.balls.get(id);
    this.targetRing.visible = !!b?.visible;
    if (!b) return;
    this.targetRing.position.set(b.x, 0.0014, -b.y);
    this.targetRing.scale.setScalar(b.mesh.scale.x * this.g.spec.R);
  }

  setHand(x: number, y: number, on: boolean, ok: boolean) {
    this.handDisc.visible = on;
    this.handDisc.position.set(x, 0.0016, -y);
    this.handDisc.scale.setScalar(this.g.spec.R * (1 + 0.06 * Math.sin(this.clock * 4)));
    (this.handDisc.material as THREE.MeshBasicMaterial).color.set(ok ? '#fff6df' : '#ff5a3c');
  }

  setPockets(show: boolean, chosen: number | null) {
    this.markers.forEach((m, i) => {
      m.visible = show || chosen === i;
      const mat = m.material as THREE.MeshBasicMaterial;
      const on = chosen === i;
      mat.color.set(on ? '#ffc845' : '#fff6df');
      mat.opacity = on ? 0.95 : 0.3 + 0.15 * Math.sin(this.clock * 4);
      m.scale.setScalar(on ? 1.06 : 1);
    });
  }

  /** 0..1: pulsação da caixa de som. */
  pulse(level: number, on: boolean) {
    this.cone.position.z = 0.12 + level * 0.022;
    this.dial.emissiveIntensity = on ? 0.9 + level * 0.8 : 0.12;
  }

  /* --------------------------------------------------------------- câmera */

  setFocus(x: number, y: number, dx: number, dy: number) { this.focus = { x, y, dx, dy }; }
  jump() { this.snap = true; }

  /** Direção horizontal da câmera, para girar a mira no sentido do arrasto. */
  updateCamera(dt: number) {
    this.clock += dt;
    const { L, W } = this.g.spec;
    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    const { inset } = this;
    const fw = Math.max(80, w - inset.left - inset.right), fh = Math.max(80, h - inset.top - inset.bottom);
    let up = 0;
    if (this.camMode === 'topo') {
      const portrait = fw < fh;
      const halfL = L / 2 + FRAME + 0.03, halfW = W / 2 + FRAME + 0.03;
      const t = Math.tan((this.camera.fov * Math.PI) / 360);
      const needW = portrait ? halfW : halfL, needH = portrait ? halfL : halfW;
      const d = Math.max((needH * h) / fh / t, (needW * w) / fw / (t * this.camera.aspect)) / this.topZoom;
      pos.set(0, d, 0);
      up = portrait ? 1 : 2;
    } else if (this.camMode === 'mira') {
      const { x, y, dx, dy } = this.focus;
      const pitch = Math.min(1.35, Math.max(this.pitch, this.cueLift > 0.08 ? this.cueLift + 0.24 : 0));
      const c = Math.cos(pitch) * this.dist, s = Math.sin(pitch) * this.dist;
      P(x - dx * c, y - dy * c, 0.05 + s, pos);
      P(x + dx * 0.32, y + dy * 0.32, 0.02, look);
    } else {
      const o = this.orbit;
      const c = Math.cos(o.pitch) * o.dist;
      pos.set(Math.cos(o.yaw) * c, Math.sin(o.pitch) * o.dist, Math.sin(o.yaw) * c);
    }
    pos.x = THREE.MathUtils.clamp(pos.x, -4.2, 4.2);
    pos.z = THREE.MathUtils.clamp(pos.z, -3.4, 3.4);
    const k = this.camMode === 'mira' ? 16 : 7;
    if (this.snap) { this.camPos.copy(pos); this.camLook.copy(look); this.snap = false; } else {
      for (const a of ['x', 'y', 'z'] as const) {
        this.camPos[a] = damp(this.camPos[a], pos[a], k, dt);
        this.camLook[a] = damp(this.camLook[a], look[a], k, dt);
      }
    }
    this.camera.position.copy(this.camPos);
    if (up) {
      // Vista de cima: comprimento da mesa na horizontal (ou na vertical, em retrato).
      this.camera.up.set(up === 1 ? 1 : 0, 0, up === 1 ? 0 : -1);
      this.camera.position.z += 1e-4;
    } else this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camLook);
    // Desloca a imagem para o centro da área livre.
    const ox = (inset.right - inset.left) / 2, oy = (inset.bottom - inset.top) / 2;
    this.camera.setViewOffset(w, h, ox, oy, w, h);
    this.lamp.visible = this.camPos.y < 1.05;
    this.scene.fog = this.camPos.y > 2.2 ? null : (this.scene.fog ?? new THREE.Fog('#0d0906', 4.5, 9));
  }

  /** Ponto da mesa (na altura do centro das bolas) sob o ponteiro. */
  pick(cx: number, cy: number): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    const hit = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.g.spec.R), new THREE.Vector3());
    return hit ? { x: hit.x, y: -hit.z } : null;
  }

  pickPocket(cx: number, cy: number): number | null {
    const p = this.pick(cx, cy);
    if (!p) return null;
    let best: number | null = null, bd = 0.15;
    this.g.pockets.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  /* --------------------------------------------------------------- quadro */

  setQuality(q: 'auto' | 'baixa' | 'media' | 'alta') {
    this.auto = q === 'auto';
    this.applyQuality(q === 'auto' ? (matchMedia('(pointer: coarse)').matches ? 'media' : 'alta') : q);
  }

  private applyQuality(q: 'baixa' | 'media' | 'alta') {
    this.quality = q;
    this.spots.forEach((s, i) => { s.castShadow = q === 'alta' || (q === 'media' && i === 1); });
    this.renderer.shadowMap.needsUpdate = true;
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    const cap = { baixa: 1, media: 1.5, alta: 2 }[this.quality];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, cap));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 54 : 42;
    this.camera.updateProjectionMatrix();
  }

  render(dt: number) {
    this.updateLoose(dt);
    this.renderer.render(this.scene, this.camera);
    // Qualidade automática: cai um nível se ficar abaixo de ~40 fps por alguns segundos.
    if (!this.auto || document.hidden || dt > 0.25) return;
    this.slow = dt > 0.025 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow > 3 && this.quality !== 'baixa') {
      this.slow = 0;
      this.applyQuality(this.quality === 'alta' ? 'media' : 'baixa');
    }
  }

  get rim() { return BACK + FRAME; }
}
