import * as THREE from 'three';
import type { Mode } from '../rules';
import { tableOf } from '../rules';
import { tableGeometry, type TableGeometry } from '../physics/table';
import { ballTexture, blobTexture, woodTexture } from './textures';
import { MOODS, neonSign } from './halls';
import type { Cloth, Hall } from './look';
import { BACK, FRAME } from '../rules/cue';
import { Cue, type CueStyle, type CueView } from './cue';
import type { Ear } from '../audio/sfx';
import { CABINET, ROOM, stepLoose, type Loose, type Solid, type Surface } from './loose';
import type { GuideView, Pt } from '../game/guide';
import { addGlow, AimGuide, PULSE, type Glow } from './aimline';
import { buildTable } from './table';

export type CamMode = 'mira' | 'topo' | 'livre' | 'filme';

const FLOOR = ROOM.floor;
const GOOD = '#fff8ea', WRONG = '#ff7a5c';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const P = (x: number, y: number, z: number, o = new THREE.Vector3()) => o.set(x, z, -y);
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export interface BallObj { id: number; glow: Glow; mesh: THREE.Mesh; blob: THREE.Mesh; x: number; y: number; z: number; visible: boolean }

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.03, 30);
  g: TableGeometry = tableGeometry('pool');
  balls = new Map<number, BallObj>();
  /** Posição da caixa de som, para o áudio espacial. */
  readonly radioPos = new THREE.Vector3();

  camMode: CamMode = 'topo';
  pitch = 0.3; dist = 0.66;
  orbit = { yaw: 0.7, pitch: 0.55, dist: 2.7 };
  /** Câmera do replay: olha para (x, y, z) a partir de um lado. */
  film = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0.35, dist: 1.2 };
  /** Zoom e deslocamento da vista de cima (metros). Voltam ao normal a cada tacada. */
  private topZoom = 1;
  private topPan = { x: 0, y: 0 };
  /** Inclinação do taco: a câmera da mira sobe junto para ele não tampar a jogada. */
  cueLift = 0;
  /** Escolhendo o efeito: a câmera chega perto, na altura do taco, para ver a sola no ponto escolhido. */
  closeUp = false;
  private near = 0;
  /** Espaço ocupado pela interface, em pixels, para centralizar a mesa no que sobra. */
  inset = { top: 0, right: 0, bottom: 0, left: 0 };
  /** Colunas de botões dos lados: só a vista de cima desvia delas. */
  side = { left: 0, right: 0 };
  private camPos = new THREE.Vector3(0, 3, 0.01);
  private camLook = new THREE.Vector3();
  private focus = { x: 0, y: 0, dx: 1, dy: 0 };
  /** Distância até a bola visada, suavizada, para as duas caberem no quadro. */
  private reach = 1;
  private far: number | null = null;
  private lift = 0;
  private lastMode: CamMode | null = null;
  /** Passagem entre câmeras: posição e giro partem de onde a imagem estava. */
  private blend: { t: number; pos: THREE.Vector3; quat: THREE.Quaternion } | null = null;
  private snap = true;

  private table: THREE.Group | null = null;
  private lamp = new THREE.Group();
  private spots: THREE.SpotLight[] = [];
  private cue = new Cue();
  private guide = new AimGuide();
  /** Bola visada e há quanto tempo: o pulso começa no alto. */
  private aimed: { id: number; since: number; k: number } | null = null;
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
    this.scene.add(this.cue.group);
    this.scene.add(this.guide.group);

    const flat = (color: string, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
    this.guide.hide();
    this.targetRing = new THREE.Mesh(new THREE.RingGeometry(1.12, 1.28, 48), flat('#ffc845', 0.95));
    this.handDisc = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.5, 48), flat('#fff6df', 0.8));
    for (const m of [this.targetRing, this.handDisc]) {
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 3;
      m.visible = false;
      this.scene.add(m);
    }
    this.setHall('boteco');
    this.setTable('bola8', 'verde');
    this.resize();
  }

  /* -------------------------------------------------------------- cenário */

  private buildRoom() {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 7.4), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const wall = (w: number, x: number, z: number, ry: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 3), new THREE.MeshStandardMaterial({ roughness: 0.75 }));
      this.walls.push({ m: m.material, repeat: w / 1.4 });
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

  private floorMat = new THREE.MeshStandardMaterial();
  private walls: { m: THREE.MeshStandardMaterial; repeat: number }[] = [];
  private sky = new THREE.HemisphereLight();
  private shade = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide });
  private amber = new THREE.PointLight('#fff', 1, 5, 1.8);
  private teal = new THREE.PointLight('#fff', 1, 6, 1.7);
  private neon: THREE.Group | null = null;
  private hall: Hall | null = null;

  /** Troca o salão em volta da mesa. As texturas do anterior são soltas. */
  setHall(h: Hall) {
    if (h === this.hall) return;
    this.hall = h;
    const m = MOODS[h], f = m.floor(), F = this.floorMat;
    F.map?.dispose(); F.roughnessMap?.dispose();
    F.map = f.map; F.roughnessMap = f.rough; F.color.set(f.color); F.roughness = f.roughness; F.needsUpdate = true;
    for (const w of this.walls) { w.m.map?.dispose(); w.m.map = m.wall(w.repeat); w.m.color.set(m.wallColor); w.m.needsUpdate = true; }
    this.amber.color.set(m.warm[0]); this.amber.intensity = m.warm[1];
    this.teal.color.set(m.cool[0]); this.teal.intensity = m.cool[1];
    this.sky.color.set(m.sky); this.sky.groundColor.set(m.ground); this.sky.intensity = m.fill;
    this.shade.color.set(m.shade);
    for (const l of this.spots) l.color.set(m.lamp);
    this.fogColor = m.fog;
    this.scene.background = new THREE.Color(m.fog);
    this.scene.fog?.color.set(m.fog);
    if (m.neon && !this.neon) this.scene.add((this.neon = neonSign(FLOOR)));
    if (this.neon) this.neon.visible = m.neon;
  }
  private fogColor = '#0d0906';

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

    this.scene.add(this.sky);
    const shade = this.shade;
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
    const { amber, teal } = this;
    amber.position.set(2.5, 0.7, -2.5);
    teal.position.set(-3.4, 1.2, -2.6);
    this.scene.add(amber, teal);
  }

  setTable(mode: Mode, cloth: Cloth) {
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
    const mat = new THREE.MeshPhysicalMaterial({ map, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.35 });
    const glow = addGlow(mat);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 32), mat);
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
    const b: BallObj = { id, glow, mesh, blob, x: 0, y: 0, z: R, visible: true };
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
  onFloorHit: (speed: number, x: number, y: number, on: Surface) => void = () => {};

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

  /** Ritmo do tempo na cena: abaixo de 1 na câmera lenta do replay. */
  tempo = 1;

  private updateLoose(dt: number) {
    if (!this.loose.length) return;
    dt *= this.tempo;
    const { L, W, noseH } = this.g.spec;
    const solids: Solid[] = [{ x: 0, y: 0, hx: L / 2 + FRAME, hy: W / 2 + FRAME, top: noseH + 0.006 }, CABINET];
    this.loose = this.loose.filter(({ b, mesh }) => {
      stepLoose(b, dt, solids, (v, on) => { if (v > 0.3) this.onFloorHit(v, b.x, b.y, on); });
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

  setCue(c: CueView) { this.cue.place(c, this.g.spec.R); }
  setCueStyle(k: CueStyle) { this.cue.setStyle(k); }
  /** Manda as texturas para a placa antes da hora, para a troca de vez não engasgar. */
  prepareCue(k: CueStyle) { for (const t of Object.values(this.cue.textures(k))) this.renderer.initTexture(t); }

  setGuide(v: GuideView | null) {
    if (!v) { this.guide.hide(); this.setAimed(null); return; }
    const D = this.g.spec.R * 2, k = v.dim ? 0.55 : 1;
    // Bola errada: o desenho é o mesmo, só o anel e o contorno dela avermelham.
    const tint = v.legal ? GOOD : WRONG;
    this.guide.draw(v.bands, v.target ? [...v.rings, { ...v.target, color: tint }] : v.rings, D, k);
    this.setAimed(v.target?.id ?? null, k, tint);
  }

  private setAimed(id: number | null, k = 1, tint = GOOD) {
    if (this.aimed && this.aimed.id !== id) { const b = this.balls.get(this.aimed.id); if (b) b.glow.on.value = 0; }
    if (id === null) { this.aimed = null; return; }
    if (this.aimed?.id === id) this.aimed.k = k; else this.aimed = { id, since: this.clock, k };
    this.balls.get(id)?.glow.tint.value.set(tint).convertLinearToSRGB();
  }

  /** Contorno que pulsa na bola visada; com movimento reduzido fica aceso e parado. */
  private pulseAimed() {
    const b = this.aimed && this.balls.get(this.aimed.id);
    if (!b || !this.aimed) return;
    b.glow.on.value = this.aimed.k * (calm.matches ? 0.7 : 0.5 + 0.5 * Math.cos(((this.clock - this.aimed.since) / PULSE) * Math.PI * 2));
    const px = (this.g.spec.R / this.camera.position.distanceTo(b.mesh.position) / Math.tan((this.camera.fov * Math.PI) / 360)) * (this.canvas.clientHeight / 2);
    // Contorno com 0,065 do diâmetro, mas nunca mais fino que ~1,6 px.
    b.glow.edge.value = 1 - Math.max(0.13, Math.min(0.4, 1.6 / Math.max(1, px)));
  }

  setTargetRing(id: number | null) {
    const b = id === null ? undefined : this.balls.get(id);
    // Já mirada, ela tem o anel da própria mira.
    this.targetRing.visible = !!b?.visible && this.aimed?.id !== id;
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

  setFocus(x: number, y: number, dx: number, dy: number, target: Pt | null = null) {
    this.focus = { x, y, dx, dy };
    this.far = target ? Math.hypot(target.x - x, target.y - y) : null;
  }
  jump() { this.snap = true; }

  /** Mesa em pé quando a tela está em pé, sem depender de quanto a interface ocupa. */
  private get portrait() { return this.canvas.clientWidth < this.canvas.clientHeight; }

  /** Área livre da vista de cima e quantos metros vale um pixel nela. */
  private topFrame(zoom = this.topZoom) {
    const { L, W } = this.g.spec, w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1, { inset } = this;
    const right = inset.right + this.side.right, left = inset.left + this.side.left;
    const fw = Math.max(80, w - left - right), fh = Math.max(80, h - inset.top - inset.bottom);
    const halfL = L / 2 + FRAME + 0.03, halfW = W / 2 + FRAME + 0.03, p = this.portrait;
    const wpp = Math.max((2 * (p ? halfW : halfL)) / fw, (2 * (p ? halfL : halfW)) / fh) / zoom;
    return { w, h, left, right, wpp, halfL, halfW, cx: left + fw / 2, cy: inset.top + fh / 2 };
  }

  resetTop() { this.topZoom = 1; this.topPan = { x: 0, y: 0 }; }

  /** Aproxima mantendo sob os dedos (ou o cursor) o mesmo ponto da mesa; mover os dedos arrasta o quadro. */
  zoomTop(f: number, from: Pt, to: Pt) {
    const r = this.canvas.getBoundingClientRect(), a = this.topFrame(), z = Math.max(1, Math.min(2.4, this.topZoom * f)), b = this.topFrame(z);
    // Tela para mesa: em pé, cima é +x e direita é -y; deitada, direita é +x e cima é +y.
    const world = (p: Pt, m: number) => { const sx = (p.x - r.left - a.cx) * m, sy = (p.y - r.top - a.cy) * m; return this.portrait ? { x: -sy, y: -sx } : { x: sx, y: -sy }; };
    const p = world(from, a.wpp), q = world(to, b.wpp), mx = a.halfL * (1 - 1 / z), my = a.halfW * (1 - 1 / z);
    this.topPan = { x: THREE.MathUtils.clamp(this.topPan.x + p.x - q.x, -mx, mx), y: THREE.MathUtils.clamp(this.topPan.y + p.y - q.y, -my, my) };
    this.topZoom = z;
  }

  updateCamera(dt: number) {
    this.clock += dt;
    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    const { inset } = this, T = Math.tan((this.camera.fov * Math.PI) / 360);
    let up = 0, right = inset.right, left = inset.left;
    if (this.camMode === 'topo') {
      const f = this.topFrame();
      pos.set(this.topPan.x, (f.wpp * h) / 2 / T, -this.topPan.y);
      look.set(this.topPan.x, 0, -this.topPan.y);
      up = this.portrait ? 1 : 2;
      right = f.right;
      left = f.left;
    } else if (this.camMode === 'mira') {
      const { x, y, dx, dy } = this.focus;
      this.lift = damp(this.lift, this.cueLift > 0.08 ? this.cueLift + 0.2 : 0, 6, dt);
      this.reach = damp(this.reach, this.far ?? 1, 7, dt);
      // Em pé sobra altura: um pouco mais de cima mostra mais mesa e menos parede.
      this.near = damp(this.near, this.closeUp ? 1 : 0, 9, dt);
      const n = this.near;
      const pitch = Math.min(1.35, Math.max(lerp(this.pitch + (w < h ? 0.1 : 0), 0.15, n), this.lift)), dist = lerp(this.dist * (w < h ? 1.12 : 1), w < h ? 0.5 : 0.4, n);
      const back = Math.cos(pitch) * dist, z = 0.05 + Math.sin(pitch) * dist;
      P(x - dx * back, y - dy * back, z, pos);
      // Branca um pouco abaixo do meio. Se a bola visada for sair por cima, a câmera olha mais para longe.
      const free = Math.max(0.3, (h - inset.top - inset.bottom) / h), R = this.g.spec.R;
      const near = Math.atan2(z - R, back), away = Math.atan2(z - R * 2, back + this.reach);
      let down = near - Math.atan(0.24 * free * T);
      down = lerp(Math.max(near - Math.atan(0.74 * free * T), Math.min(down, away + Math.atan(0.8 * free * T))), near, n);
      P(x - dx * (back - Math.cos(down)), y - dy * (back - Math.cos(down)), z - Math.sin(down), look);
    } else if (this.camMode === 'filme') {
      const f = this.film, c = Math.cos(f.pitch) * f.dist * (w < h ? 1.45 : 1);
      P(f.x + Math.cos(f.yaw) * c, f.y + Math.sin(f.yaw) * c, f.z + Math.sin(f.pitch) * f.dist * (w < h ? 1.45 : 1), pos);
      P(f.x, f.y, f.z, look);
    } else {
      const o = this.orbit;
      // Em pé, a mesa é larga demais para a tela: recua.
      const d = o.dist * (w < h ? 1.3 : 1), c = Math.cos(o.pitch) * d;
      pos.set(Math.cos(o.yaw) * c, Math.sin(o.pitch) * d, Math.sin(o.yaw) * c);
    }
    pos.x = THREE.MathUtils.clamp(pos.x, -4.2, 4.2);
    pos.z = THREE.MathUtils.clamp(pos.z, -3.4, 3.4);
    // Trocar de câmera nunca corta nem rola a imagem de uma vez: passa de uma à outra.
    if (this.lastMode !== this.camMode) {
      if (this.lastMode && !this.snap) this.blend = { t: 0, pos: this.camera.position.clone(), quat: this.camera.quaternion.clone() };
      this.lastMode = this.camMode;
      this.snap = true;
    }
    const k = this.camMode === 'mira' ? 18 : this.camMode === 'filme' ? 4.5 : 9;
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
    let ox = (right - left) / 2, oy = (inset.bottom - inset.top) / 2;
    const b = this.blend;
    if (b) {
      b.t = calm.matches ? 1 : Math.min(1, b.t + dt / 0.42);
      const e = b.t * b.t * (3 - 2 * b.t);
      this.camera.position.lerpVectors(b.pos, this.camera.position, e);
      this.camera.quaternion.slerpQuaternions(b.quat, this.camera.quaternion.clone(), e);
      if (b.t >= 1) this.blend = null;
    }
    // Desloca a imagem para o centro da área livre, sem degrau.
    if (this.offset) { ox = this.offset.x = damp(this.offset.x, ox, 9, dt); oy = this.offset.y = damp(this.offset.y, oy, 9, dt); } else this.offset = { x: ox, y: oy };
    this.camera.setViewOffset(w, h, ox, oy, w, h);
    this.camera.updateMatrixWorld();
    this.lamp.visible = this.camera.position.y < 1.05;
    this.scene.fog = this.camera.position.y > 2.2 ? null : (this.scene.fog ?? new THREE.Fog(this.fogColor, 4.5, 9));
  }
  private offset: Pt | null = null;

  private heard = new THREE.Vector3();
  /** Lado (−1 a 1) e distância em metros de um ponto da mesa, para o som vir de lá. */
  hear(x: number, y: number): Ear {
    const v = P(x, y, 0, this.heard), d = this.camera.position.distanceTo(v);
    v.applyMatrix4(this.camera.matrixWorldInverse);
    // De cima a pessoa está "em cima" da mesa: abre o estéreo pelo quanto o ponto foge do centro.
    return { pan: THREE.MathUtils.clamp((v.x / Math.max(0.6, d)) * 1.5, -0.85, 0.85), dist: this.camMode === 'topo' ? 1.9 : d };
  }

  private spot = new THREE.Vector3();
  /** Onde uma bola aparece na tela (px da janela) e o raio dela em pixels. */
  project(x: number, y: number): Pt & { px: number } {
    const r = this.canvas.getBoundingClientRect(), v = P(x, y, this.g.spec.R, this.spot);
    const px = (this.g.spec.R / this.camera.position.distanceTo(v) / Math.tan((this.camera.fov * Math.PI) / 360)) * (r.height / 2);
    v.project(this.camera);
    // Atrás da câmera: fora de alcance.
    if (v.z > 1) return { x: -1e5, y: -1e5, px };
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, px };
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
    this.guide.frame(dt);
    this.pulseAimed();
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
