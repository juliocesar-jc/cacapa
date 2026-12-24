/**
 * Mesa em jogo: liga o estado replicado à cena. A regra já está resolvida quando a tacada
 * começa; aqui a animação corre primeiro e o placar só muda quando as bolas param.
 */
import { effect, signal } from '@preact/signals';
import { sampleTrack, simulate, St, type BallPos, type Sample, type Shot, type SimEvent, type SimResult } from '../physics/sim';
import {
  applyShot, cueFloor, defaultCue, legalTargets, maxElevation, needsPocket, newGame, tableOf, validCue, type GameState, type Mode, type ShotInput, type Side,
} from '../rules';
import { powerOf, speedOf } from '../rules/cue';
import type { Session } from '../room/session';
import { profile, settings } from '../room/profile';
import { sfx, type Ear } from '../audio/sfx';
import { radioLevel, radioPlaying, setListener } from '../radio/player';
import { member, sideOf, type Match } from '../room/state';
import type { Cloth, CueStyle, Hall } from '../render/look';
import { trickOf, type Trick } from '../ai/magic';
import { cutOf, makeClip, pace, type Clip, type Cut } from './clip';
import { Stage, type CamMode } from '../render/stage';
import { stepFall, type Falling } from './fall';
import { aimGuide } from './guide';
import { buzz, strike } from './haptics';
import { gain, Release, Speed } from './steer';

const STRIKE = 0.1;

/** Durante a tacada, quem aparece no lado que tacou é quem tacou, não o parceiro que vem depois. */
const shooters = (m: Match): [string, string] => { const l = m.lastShot, p: [string, string] = [...m.players]; if (l?.who) p[l.by] = l.who; return p; };
export interface View { match: string; shotNo: number; game: GameState; animating: boolean; players: [string, string] }

interface Anim {
  no: number; sim: SimResult; events: SimEvent[]; next: number; start: number; t: number; shot: Shot; by: Side;
  falls: Map<number, Falling & { at: number }>;
  /** Saíram da mesa: quem as desenha agora é o chão da sala. */
  gone: Set<number>;
  power: number; local: boolean;
  /** Replay: montagem e taco de quem jogou. */
  film?: { cut: Cut; cue: CueStyle };
}

type Kind = 'aim' | 'cue' | 'orbit';
/** Distância que separa um toque de um arrasto, em pixels. */
const DEG = Math.PI / 180;
const DEAD = { touch: 6, mouse: 3 };
const blank = (): Sample => ({ x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, st: St.Rest });

export class Controller {
  readonly stage: Stage;
  readonly view = signal<View | null>(null);
  /** Bolas caídas durante a animação atual. */
  readonly down = signal<number[]>([]);
  readonly cam = signal<CamMode>('topo');
  readonly power = signal(0);
  readonly charging = signal(false);
  readonly tip = signal({ a: 0, b: 0 });
  readonly elev = signal(0);
  readonly minElev = signal(0);
  /** Painel de efeito aberto: a câmera chega perto da branca. */
  readonly spinning = signal(false);
  private tipKeys = 0;
  /** Partida cujos tacos já estão prontos. */
  private cuesFor = '';
  readonly pocket = signal<number | null>(null);
  readonly safety = signal(false);
  readonly push = signal(false);
  readonly placing = signal(false);
  readonly badSpot = signal(false);
  /** A pessoa está girando a mira agora: a interface sai da frente. */
  readonly aiming = signal(false);
  /** Força sendo puxada: a mesa não aceita outro dedo. */
  readonly pulling = signal(false);
  /** Já mirou alguma vez nesta visita: a dica inicial não volta. */
  readonly learned = signal(false);
  /** Lance sendo revisto. A partida de verdade espera atrás. */
  readonly film = signal<Clip | null>(null);
  readonly filmSlow = signal(true);
  readonly filmEnded = signal(false);
  private back: { balls: BallPos[]; dx: number; dy: number; cam: CamMode; shotNo: number | undefined; cups: number[] } | null = null;
  /** Primeira bola na linha de mira. */
  readonly target = signal<number | null>(null);

  private dx = 1;
  private dy = 0;
  private cue: { x: number; y: number } = { x: 0, y: 0 };
  private balls: BallPos[] = [];
  private anim: Anim | null = null;
  private guideDirty = true;
  private pocketManual = false;
  private aimCam: CamMode = 'mira';
  private watchCam: CamMode = 'topo';
  private wasMine = false;
  private preview = '';
  private raf = 0;
  private last = 0;
  private sample = blank();
  private pointers = new Map<number, { x: number; y: number }>();
  private drag: { id: number; x: number; y: number; sx: number; sy: number; t: number; kind: Kind; moved: boolean; touch: boolean; right: boolean; ox: number; oy: number } | null = null;
  private pinch: { d: number; x: number; y: number } | null = null;
  private speed = new Speed();
  private release = new Release();
  /** Giro curto e animado até a bola tocada. */
  private glide: { from: number; by: number; t: number } | null = null;
  private held = { left: 0, right: 0 };
  private keys = new Set<string>();
  private smooth = { dx: 1, dy: 0, a: 0, b: 0, el: 0, pw: 0 };
  private chargeT = 0;
  private spaceHeld = false;
  private pull = 0;
  private spawn = new Map<number, number>();
  private off: (() => void)[] = [];
  private lastTick = 0;

  constructor(canvas: HTMLCanvasElement, private session: Session) {

    this.stage = new Stage(canvas);
    this.stage.onFloorHit = (v, x, y, on) => sfx.floor(v, this.ear(x, y), on);
    this.bind(canvas);
    this.off.push(effect(() => {
      this.stage.setQuality(settings.value.quality);
    }));
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (t - this.last) / 1000 || 0.016);
      this.last = t;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private mode: Mode | null = null;

  /** Troca de sala (ou volta para a tela inicial) sem recriar a cena. */
  setSession(s: Session) {
    this.film.value = null;
    this.reel.value = [];
    this.back = null;
    this.session = s;
    this.view.value = null;
    this.anim = null;
    this.preview = '';
    this.down.value = [];
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.stage.renderer.dispose();
  }

  /* ------------------------------------------------------------- consultas */

  get mySide(): Side | null {
    const v = this.view.value;
    if (!v) return null;
    const s = this.session.state.value;
    if (s?.match?.teams && s.match.id === v.match) return sideOf(s, this.session.id);
    return v.players[0] === this.session.id ? 0 : v.players[1] === this.session.id ? 1 : null;
  }
  /** Nas duplas: é o meu lado e sou eu que estou com o taco? */
  get holding(): boolean { const k = this.mySide; return k !== null && this.view.value!.players[k] === this.session.id; }
  /** Posso mirar e tacar agora? */
  get myTurn(): boolean {
    const v = this.view.value, s = this.session.state.value;
    return !this.film.value && !!v && !v.animating && !!s && s.phase === 'playing' && v.game.phase !== 'over' && !v.game.pending && v.game.turn === this.mySide && this.holding && s.match?.pausedAt === null;
  }
  get elevation() { return Math.max(this.elev.value, this.minElev.value); }

  private shot(p: number): Shot {
    const { a, b } = this.tip.value, el = this.elevation;
    const l = Math.sqrt(this.dx * this.dx + this.dy * this.dy);
    return { dx: this.dx / l, dy: this.dy / l, speed: speedOf(p, Math.sin(el)), a, b, ce: Math.cos(el), se: Math.sin(el) };
  }

  /* --------------------------------------------------- estado -> mesa */

  private sync() {
    const s = this.session.state.value;
    const m = s?.match;
    if (this.film.value) {
      // O que acontecer na mesa espera o replay fechar. Só o relógio da minha vez interrompe.
      const w = this.waiting();
      if (w === 'minha' && m?.deadline && m.deadline - this.session.now() < 20_000) this.closeFilm(); else return;
    }
    if (!s || !m) {
      if (this.view.value) { this.view.value = null; this.anim = null; this.preview = ''; }
      this.showPreview(s?.config.mode ?? 'bola8');
      return;
    }
    const v = this.view.value;
    if (this.anim) return;
    if (v && v.match === m.id && v.shotNo === m.shotNo && !v.animating) {
      if (v.game !== m.game) this.view.value = { ...v, game: m.game };
      return;
    }
    const l = m.lastShot;
    const fresh = l && l.no === m.shotNo;
    const next = v && v.match === m.id && m.shotNo === v.shotNo + 1;
    const elapsed = l ? this.session.now() - l.at : Infinity;
    if (fresh && (next || (l && elapsed < l.dur))) {
      this.ensureTable(m.game.mode);
      const late = next ? 0 : Math.max(0, elapsed / 1000);
      const prev = v && v.match === m.id ? v.game : { ...m.game, phase: 'play' as const, last: null, winner: null, pending: null };
      this.view.value = { match: m.id, shotNo: m.shotNo, game: prev, animating: true, players: shooters(m) };
      this.startAnim(l!.no, l!.before, l!.input.shot, l!.by, late, false);
      return;
    }
    this.settle();
  }

  private look = '';
  private ensureTable(mode: Mode, cloth?: Cloth, hall?: Hall) {
    const c = this.session.state.value?.config;
    cloth ??= c?.cloth ?? settings.value.cloth;
    hall ??= c?.hall ?? settings.value.hall;
    const look = `${mode}/${cloth}/${hall}`;
    if (this.look === look) return;
    this.look = look;
    this.mode = mode;
    this.preview = '';
    this.stage.setHall(hall);
    this.stage.setTable(mode, cloth);
    this.redrawAll();
  }

  private showPreview(mode: Mode) {
    this.ensureTable(mode);
    if (this.preview === mode) return;
    this.preview = mode;
    this.setBalls(newGame(mode, 'final', 0, 12).balls);
    this.stage.setGuide(null);
    this.stage.setPockets(false, null);
    this.stage.setHand(0, 0, false, true);
    this.stage.setTargetRing(null);
    this.cam.value = 'livre';
    this.wasMine = false;
  }

  /** Assume o estado oficial, com as bolas paradas. */
  private settle() {
    const m = this.session.state.value?.match;
    if (!m) return;
    this.ensureTable(m.game.mode);
    const v = this.view.value;
    const first = !v || v.match !== m.id;
    const respot = new Set(this.down.value.filter((id) => m.game.balls.some((b) => b.id === id)));
    this.preview = '';
    this.setBalls(m.game.balls);
    for (const id of respot) this.spawn.set(id, 0);
    this.down.value = [];
    this.view.value = { match: m.id, shotNo: m.shotNo, game: m.game, animating: false, players: m.players };
    this.session.aim = null;
    this.power.value = 0;
    this.tip.value = { a: 0, b: 0 };
    this.elev.value = 0;
    this.pocket.value = null;
    this.pocketManual = false;
    this.safety.value = this.push.value = false;
    this.aimAtDefault(m.game);
    this.guideDirty = true;
    const mine = this.myTurn;
    if (first) this.cups.fill(0);
    if (first) { this.watchCam = 'topo'; this.aimCam = 'mira'; }
    if (mine) this.setCam(m.game.inHand && m.game.phase !== 'break' ? 'topo' : this.aimCam, false);
    else if (this.wasMine || first) this.setCam(this.watchCam, false);
    if (mine && !this.wasMine) { sfx.ui('turn'); buzz('turn'); }
    this.wasMine = mine;
    this.stage.resetTop();
    this.regrab();
  }

  private setBalls(balls: BallPos[]) {
    this.balls = balls.map((b) => ({ ...b }));
    const keep = new Set(balls.map((b) => b.id));
    for (const id of [...this.stage.balls.keys()]) if (!keep.has(id)) this.stage.removeBall(id);
    for (const b of balls) this.stage.place(b.id, b.x, b.y);
    const c = balls.find((b) => b.id === 0);
    if (c) this.cue = { x: c.x, y: c.y };
  }
  private redrawAll() { for (const b of this.balls) this.stage.place(b.id, b.x, b.y); this.guideDirty = true; }

  private aimAtDefault(g: GameState) {
    const c = this.cue;
    const legal = legalTargets(g);
    let best: BallPos | null = null, bd = Infinity;
    for (const b of g.balls) {
      if (!legal.includes(b.id)) continue;
      const d = Math.hypot(b.x - c.x, b.y - c.y);
      if (d < bd) { bd = d; best = b; }
    }
    if (g.phase === 'break') best = g.balls.filter((b) => legal.includes(b.id)).reduce((a, b) => (b.x < a.x ? b : a));
    if (best) this.setDir(best.x - c.x, best.y - c.y);
    Object.assign(this.smooth, { dx: this.dx, dy: this.dy, a: 0, b: 0, el: 0, pw: 0 });
  }

  private setDir(x: number, y: number) {
    const l = Math.hypot(x, y);
    if (l < 1e-6) return;
    this.dx = x / l;
    this.dy = y / l;
    this.guideDirty = true;
  }

  rotate(rad: number) {
    if (!this.myTurn) return;
    const c = Math.cos(rad), s = Math.sin(rad);
    this.setDir(this.dx * c - this.dy * s, this.dx * s + this.dy * c);
  }
  setTip(a: number, b: number) {
    const l = Math.hypot(a, b), k = l > 0.5 ? 0.5 / l : 1;
    this.tip.value = { a: a * k, b: b * k };
    this.guideDirty = true;
  }
  setElev(v: number) {
    const m = this.view.value;
    this.elev.value = Math.max(0, Math.min(m ? maxElevation(m.game.mode, this.minElev.value) : 1.2, v));
    this.guideDirty = true;
  }
  setPower(v: number) { this.power.value = Math.max(0, Math.min(1, v)); this.guideDirty = true; }
  setPush(on: boolean) { this.push.value = on; this.guideDirty = true; }
  choosePocket(i: number) { this.pocket.value = i; this.pocketManual = true; }

  setCam(c: CamMode, user = true) {
    if (c === 'livre' && this.cam.value === 'mira') {
      // Sai da mira para a órbita pelo mesmo lado.
      this.stage.orbit = { yaw: Math.atan2(this.dy, -this.dx), pitch: 0.5, dist: 2.7 };
    }
    this.cam.value = c;
    if (this.film.value) return;
    if (user) { if (this.myTurn) this.aimCam = c; else this.watchCam = c; }
  }

  /* --------------------------------------------------------------- replay */

  /** Mostra um lance gravado. No meio de uma partida, só com as bolas paradas. */
  showFilm(clip: Clip): boolean {
    if (this.anim && !this.anim.film) return false;
    const again = !!this.film.value;
    if (!again) this.back = { balls: this.balls.map((b) => ({ ...b })), dx: this.dx, dy: this.dy, cam: this.cam.value, shotNo: this.session.state.value?.match?.shotNo, cups: [...this.cups] };
    this.anim = null;
    this.film.value = clip;
    this.filmEnded.value = false;
    this.ensureTable(clip.mode, clip.cloth, clip.hall);
    this.stage.clearLoose();
    this.stage.prepareCue(clip.cue);
    this.startAnim(-1, clip.balls, clip.shot, 0, 0, false);
    const cut = cutOf(this.anim!.sim);
    this.anim!.film = { cut, cue: clip.cue };
    this.anim!.t = -0.55;
    if (!again) this.cam.value = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'topo' : 'filme';
    this.direct(0, true);
    return true;
  }

  /** O que a partida de verdade está esperando enquanto o replay toca. */
  waiting(): 'minha' | 'andou' | null {
    const s = this.session.state.value, m = s?.match;
    if (!this.back || !m || s.phase !== 'playing') return null;
    if (m.shotNo !== this.back.shotNo) return 'andou';
    return m.pausedAt === null && m.players[m.game.pending?.who ?? m.game.turn] === this.session.id && m.players[1] !== 'mesa' ? 'minha' : null;
  }

  closeFilm() {
    const b = this.back;
    if (!this.film.value) return;
    this.film.value = null;
    this.anim = null;
    this.back = null;
    this.filmEnded.value = false;
    this.stage.clearLoose();
    this.preview = '';
    this.down.value = [];
    this.stage.tempo = 1;
    if (!b) return;
    this.cam.value = b.cam;
    this.cups = b.cups;
    const g = this.session.state.value?.match?.game;
    if (!g) return;
    this.ensureTable(g.mode);
    this.setBalls(b.balls);
    this.setDir(b.dx, b.dy);
    this.guideDirty = true;
  }

  /** Câmera do replay: acompanha a branca até o contato e a bola da jogada até a caçapa. */
  private direct(dt: number, cut = false) {
    const a = this.anim;
    if (!a?.film) return;
    const { hit, hero } = a.film.cut, f = this.stage.film, s = this.sample;
    const at = (id: number, t: number) => { const k = a.sim.ids.indexOf(id); return k < 0 ? null : sampleTrack(a.sim.tracks[k], Math.max(0, t), s); };
    const c0 = a.sim.tracks[a.sim.ids.indexOf(0)][0];
    const t = Math.max(0, a.t), before = !hit || t < hit.t - 0.02;
    const who = before ? 0 : hero, live = this.stage.balls.get(who), q = at(who, t);
    if (!q) return;
    const px = live?.x ?? q.x, py = live?.y ?? q.y;
    // Destino: o contato, depois a caçapa ou onde a bola para.
    const pot = a.sim.events.find((e) => e.k === 'pocket' && e.a === who), end = pot?.k === 'pocket' ? this.stage.g.pockets[pot.p] : a.sim.final.find((b) => b.id === who);
    const gx = before && hit ? hit.x : end?.x ?? px, gy = before && hit ? hit.y : end?.y ?? py;
    const far = Math.hypot(gx - px, gy - py);
    const x = px + (gx - px) * 0.38, y = py + (gy - py) * 0.38;
    const ang = before ? Math.atan2(-a.shot.dy, -a.shot.dx) : far > 0.05 ? Math.atan2(py - gy, px - gx) : f.yaw;
    // Um pouco de lado, para ver o trajeto em vez de só as costas da bola; o lado é o do meio da sala.
    const side = Math.sign(c0.x * a.shot.dy - c0.y * a.shot.dx) || 1;
    let d = ang + side * (before ? 0.42 : 0.55) - f.yaw;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    const k = cut ? 1 : 1 - Math.exp(-2.4 * dt), k2 = cut ? 1 : 1 - Math.exp(-6 * dt);
    f.yaw += d * k;
    f.x += (x - f.x) * k2; f.y += (y - f.y) * k2; f.z = 0.02;
    f.dist += (Math.min(2.3, 0.62 + far * 0.95) - f.dist) * k;
    f.pitch += ((before ? 0.36 : 0.42) - f.pitch) * k;
  }

  /* --------------------------------------------------------------- tacada */

  shoot(): string | null {
    const v = this.view.value;
    if (!v || !this.myTurn) return null;
    const p = this.power.value;
    if (p < 0.02) { this.setPower(0); return null; }
    const g = v.game;
    const input: ShotInput = {
      shot: this.shot(p), cue: g.inHand ? { ...this.cue } : null, pocket: needsPocket(g) && !this.safety.value ? this.pocket.value : null,
      safety: this.safety.value, push: this.push.value && g.canPush,
    };
    if (needsPocket(g) && !input.safety && input.pocket === null) { this.setPower(0); return 'Escolha a caçapa: clique em uma delas na mesa.'; }
    if (g.inHand && !validCue(g, this.cue.x, this.cue.y)) { this.setPower(0); return 'A branca não pode ficar aí.'; }
    const { before } = applyShot(g, input);
    strike(p);
    this.view.value = { ...v, shotNo: v.shotNo + 1, animating: true };
    this.startAnim(v.shotNo + 1, before, input.shot, g.turn, 0, true);
    const err = this.session.shoot(input);
    if (err) { this.anim = null; this.settle(); }
    return null; // o erro já apareceu como aviso
  }

  private startAnim(no: number, before: BallPos[], shot: Shot, by: Side, late: number, local: boolean) {
    const sim = simulate(tableOf(this.mode!), before, shot);
    this.setBalls(before);
    this.spawn.clear();
    this.down.value = [];
    this.anim = {
      no, sim, events: [...sim.events].sort((a, b) => a.t - b.t), next: 0, start: performance.now() / 1000 + (late ? -late : STRIKE), t: late ? late : -STRIKE,
      shot, by, falls: new Map(), gone: new Set(), power: powerOf(shot.speed, shot.se), local,
    };
    this.pull = 0.02 + this.anim.power * 0.2;
    this.glide = null;
    this.aiming.value = false;
    this.setDir(shot.dx, shot.dy);
    this.stage.setGuide(null);
    this.stage.setPockets(false, null);
    this.stage.setHand(0, 0, false, true);
    this.stage.setTargetRing(null);
    this.power.value = 0;
    if (late) {
      while (this.anim.next < this.anim.events.length && this.anim.events[this.anim.next].t < late) this.event(this.anim, this.anim.events[this.anim.next++], true);
    }
    const pref = settings.value.shotCam;
    if (this.film.value) return;
    if (this.cam.value === 'mira' && pref !== 'fica') {
      if (pref === 'topo') this.cam.value = 'topo';
      else {
        this.stage.orbit = { yaw: Math.atan2(shot.dy, -shot.dx), pitch: 0.42, dist: 2.35 };
        this.cam.value = 'livre';
      }
    }
  }

  private event(a: Anim, e: SimEvent, silent: boolean, since = 0) {
    if (e.k === 'pocket' || e.k === 'out') {
      const i = a.sim.ids.indexOf(e.a);
      const s = sampleTrack(a.sim.tracks[i], Math.max(0, e.t - 1e-6), this.sample);
      if (e.k === 'out') {
        // Saiu da mesa: segue pelo chão da sala como objeto solto.
        a.gone.add(e.a);
        this.stage.place(e.a, s.x, s.y, s.z, false);
        if (!silent) this.stage.release(e.a, s.vx, s.vy, Math.max(0.5, s.vz ?? 0));
      } else a.falls.set(e.a, { at: e.t, x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz ?? 0, wx: s.wx, wy: s.wy, wz: s.wz, pocket: e.p, age: 0, done: false, hits: 0 });
      this.down.value = [...this.down.value, e.a];
      if (!silent && a.local && e.k === 'pocket' && e.a !== 0) buzz('pocket');
    }
    if (silent) return;
    const pan = (x: number, y: number) => this.ear(x, y);
    // Vários toques cabem no mesmo quadro: cada um sai no seu instante, e a saída estala em vez de dar um baque só.
    const after = Math.max(0, e.t - since);
    if (e.k === 'bb') sfx.click(e.s, pan(e.x, e.y), after);
    else if (e.k === 'bc') sfx.rail(e.s, pan(e.x, e.y), after);
    else if (e.k === 'cue') sfx.cue(e.s, pan(this.cue.x, this.cue.y));
    else if (e.k === 'land') { const s = sampleTrack(a.sim.tracks[a.sim.ids.indexOf(e.a)], e.t, this.sample); sfx.land(e.s, pan(s.x, s.y), after); }
  }

  /** De onde o som vem, vista da câmera atual. */
  private ear(x: number, y: number): Ear { return this.stage.hear(x, y); }

  /** Cada lado joga com um taco, e cada bot tem o seu. */
  private cueStyle(side: Side): CueStyle {
    const s = this.session.state.value;
    const m = s && member(s, this.view.value?.players[side] ?? null);
    return m?.bot ?? m?.cue ?? (side ? 'petroleo' : 'vinho');
  }

  private play(dt: number) {
    const a = this.anim!;
    const t = a.film ? a.t + dt * pace(a.film.cut, a.t, this.filmSlow.value) : performance.now() / 1000 - a.start;
    const from = Math.max(0, a.t);
    a.t = t;
    while (a.next < a.events.length && a.events[a.next].t <= t) this.event(a, a.events[a.next++], false, from);
    let flow = 0, fx = 0, fy = 0;
    a.sim.ids.forEach((id, i) => {
      if (a.gone.has(id)) return;
      const f = a.falls.get(id);
      if (f) {
        if (f.done) return;
        stepFall(f, Math.max(0, t - Math.max(from, f.at)), this.stage.g, (v) => sfx.liner(v, this.ear(f.x, f.y)));
        this.stage.place(id, f.x, f.y, f.z, !f.done);
        if (f.done) sfx.cup(this.cups[f.pocket]++, this.ear(f.x, f.y));
        this.stage.spin(id, f.wx, f.wy, f.wz, dt);
        return;
      }
      // Integra a rotação em passos curtos para o giro não "pular" em bolas rápidas.
      const n = Math.max(1, Math.min(8, Math.ceil(dt / 0.004)));
      const step = (Math.max(0, t) - from) / n;
      const s = this.sample;
      for (let k = 0; k < n; k++) {
        sampleTrack(a.sim.tracks[i], from + step * (k + 0.5), s);
        this.stage.spin(id, s.wx, s.wy, s.wz, step);
      }
      sampleTrack(a.sim.tracks[i], Math.max(0, t), s);
      this.stage.place(id, s.x, s.y, s.z);
      if (s.st === St.Slide || s.st === St.Roll) { const v = Math.hypot(s.vx, s.vy); flow += v; fx += s.x * v; fy += s.y * v; }
    });
    sfx.roll(flow, flow ? this.ear(fx / flow, fy / flow) : undefined);
    // Taco: avança até a bola e some.
    this.stage.setCueStyle(a.film?.cue ?? this.cueStyle(a.by));
    const k = t < 0 ? Math.max(0, 1 + t / STRIKE) : 1;
    const pull = t < 0 ? this.pull * (1 - k * k) : -Math.min(0.045, t * 0.5);
    const c = a.sim.tracks[a.sim.ids.indexOf(0)][0];
    this.stage.setCue({ x: c.x, y: c.y, dx: a.shot.dx, dy: a.shot.dy, el: Math.asin(a.shot.se), a: a.shot.a, b: a.shot.b, pull, visible: t < 0.22 });
    if (a.film) {
      this.stage.tempo = pace(a.film.cut, t, this.filmSlow.value);
      this.direct(dt);
      if (t > a.film.cut.end + 0.3 && [...a.falls.values()].every((f) => f.done)) { this.anim = null; this.filmEnded.value = true; }
      return;
    }

    const m = this.session.state.value?.match;
    // O anfitrião recusou (tempo esgotado no mesmo instante, por exemplo): desfaz já.
    if (a.local && !this.session.shotPending && m && m.shotNo < a.no) {
      this.refused += dt;
      if (this.refused > 1) { this.refused = 0; this.anim = null; this.settle(); return; }
    } else this.refused = 0;
    if (t > a.sim.duration + 0.25 && [...a.falls.values()].every((f) => f.done)) {
      if (m && m.shotNo >= a.no) { this.record(a); this.anim = null; this.finish(a.no, a.by); }
      else if (!this.session.shotPending && a.local) { this.anim = null; this.settle(); }
      else if (!m) this.anim = null;
    }
  }

  /** Últimas jogadas da mesa, da mais nova para a mais antiga. */
  readonly reel = signal<{ no: number; clip: Clip; trick: Trick | null; by: string; ok: boolean }[]>([]);
  private record(a: Anim) {
    const s = this.session.state.value, c = s?.config, v = this.view.value;
    if (!s || !c || !v) return;
    const clip = makeClip({ mode: this.mode!, cloth: c.cloth, hall: c.hall, cue: this.cueStyle(a.by), who: member(s, v.players[a.by])?.nick ?? '', balls: a.sim.ids.map((id, i) => ({ id, x: a.sim.tracks[i][0].x, y: a.sim.tracks[i][0].y })), shot: a.shot }, a.sim);
    this.reel.value = [{ no: a.no, clip, trick: trickOf(a.sim, this.stage.g), by: v.players[a.by], ok: s.match?.shotNo === a.no && !s.match.game.last?.fouls.length }, ...this.reel.value].slice(0, 12);
  }

  private refused = 0;
  /** Quantas bolas já estão em cada caçapa: a próxima bate nelas. */
  private cups = [0, 0, 0, 0, 0, 0];

  private finish(no: number, by: Side) {
    const m = this.session.state.value?.match;
    const v = this.view.value;
    if (!m || !v) return;
    if (m.shotNo > no) this.view.value = { ...v, shotNo: no, animating: false };
    const same = m.shotNo === no;
    if (same) {
      this.settle();
      const l = m.game.last;
      if (l?.fouls.length) { sfx.ui('foul'); if (by === this.mySide) buzz('foul'); }
      if (m.game.phase === 'over') { sfx.ui('win'); if (m.game.winner === this.mySide) buzz('win'); }
    }
  }

  /* ---------------------------------------------------------------- mira */

  /** Linhas de mira, conforme a regra da sala (o que cada uma mostra está em guide.ts). */
  private updateGuide(g: GameState, shot: Shot, balls: BallPos[], mine: boolean) {
    const rule = this.session.state.value?.config.guide ?? 'parcial';
    if (rule === 'desligada') {
      this.target.value = null;
      this.stage.setGuide(null);
      return;
    }
    const full = rule === 'completa';
    const v = aimGuide(tableOf(g.mode), balls, shot, full);
    // Um toque leve quando a mira pega outra bola boa de jogar, só com a mão na mira.
    const legal = v.first === null || this.push.value || legalTargets(g).includes(v.first);
    if (mine && this.aiming.value && v.first !== null && legal && v.first !== this.target.value) buzz('target');
    this.target.value = v.first;
    // Só a mira completa escolhe a caçapa sozinha.
    if (mine && full && needsPocket(g) && !this.pocketManual) this.pocket.value = v.pocket;
    this.stage.setGuide({ ...v, legal, dim: !mine });
  }

  /* --------------------------------------------------------------- quadro */

  private frame(dt: number) {
    this.sync();
    const v = this.view.value;
    if (this.anim) this.play(dt);
    else sfx.roll(0);
    if (this.anim || this.film.value) { /* a jogada já cuidou da cena */ } else if (v) this.idle(v, dt);
    else {
      // Na preparação, o taco escolhido fica apontado para o triângulo.
      this.stage.setCueStyle(profile.value.cue);
      this.stage.setCue({ x: this.cue.x, y: this.cue.y, dx: 1, dy: 0, el: 0.1, a: 0, b: 0, pull: 0.03, visible: true });
      if (!this.drag) this.stage.orbit.yaw += dt * 0.045;
    }
    for (const [id, t] of this.spawn) {
      const n = t + dt, b = this.balls.find((q) => q.id === id);
      if (n > 0.35 || !b) { this.spawn.delete(id); if (b) this.stage.place(id, b.x, b.y); continue; }
      this.spawn.set(id, n);
      this.stage.place(id, b.x, b.y, this.stage.g.spec.R + 0.22 * (1 - n / 0.35) ** 2);
    }
    this.stage.camMode = this.cam.value;
    // Com a branca na mão a câmera espera: se fosse atrás, a bola fugiria do dedo.
    if (!this.placing.value) this.stage.setFocus(this.cue.x, this.cue.y, this.smooth.dx, this.smooth.dy, this.aimed());
    this.stage.updateCamera(dt);
    this.stage.pulse(radioLevel(), radioPlaying());
    setListener(this.stage.camera, this.stage.radioPos);
    this.stage.render(dt);
    this.countdown();
  }

  private countdown() {
    const m = this.session.state.value?.match;
    if (!this.myTurn || !m?.deadline || m.pausedAt !== null) return;
    const left = Math.ceil((m.deadline - this.session.now()) / 1000);
    if (left <= 10 && left > 0 && left !== this.lastTick) { if (left === 10) buzz('hurry'); if (left <= 5) sfx.ui('tick'); this.lastTick = left; }
  }

  private idle(v: View, dt: number) {
    const g = v.game;
    const mine = this.myTurn;
    const s = this.smooth;
    const active = this.session.state.value?.phase === 'playing' && g.phase !== 'over';
    if (mine) {
      this.turnByKeys(dt);
      this.turnByGlide(dt);
      const t = this.tip.value, k = dt * 0.8;
      const ka = (this.keys.has('d') ? k : 0) - (this.keys.has('a') ? k : 0), kb = (this.keys.has('w') ? k : 0) - (this.keys.has('s') ? k : 0);
      if (ka || kb) { this.setTip(t.a + ka, t.b + kb); this.tipKeys = 0.9; } else this.tipKeys -= dt;
      if (this.keys.has('e')) this.setElev(this.elevation + dt * 0.5);
      if (this.keys.has('q')) this.setElev(this.elevation - dt * 0.5);
      if (this.spaceHeld) {
        this.chargeT += dt;
        const p = (this.chargeT / 1.5) % 2;
        this.setPower(p < 1 ? p : 2 - p);
      }
      Object.assign(s, { dx: this.dx, dy: this.dy, a: this.tip.value.a, b: this.tip.value.b, pw: this.power.value });
      if (this.guideDirty) {
        this.minElev.value = cueFloor({ ...g, balls: this.balls }, { dx: this.dx, dy: this.dy, b: this.tip.value.b }, this.cue);
        this.updateGuide(g, this.shot(Math.max(0.4, this.power.value)), this.balls, true);
        this.guideDirty = false;
        this.dirtyNet = true;
      }
      s.el = this.elevation;
      if (this.dirtyNet || performance.now() - this.sentAt > 900) {
        this.dirtyNet = false;
        this.sentAt = performance.now();
        this.session.sendAim({
          no: v.shotNo, dx: this.dx, dy: this.dy, a: s.a, b: s.b, el: s.el, pw: s.pw,
          cue: g.inHand ? [this.cue.x, this.cue.y] : null, pk: needsPocket(g) ? this.pocket.value : null,
        });
      }
    } else {
      // Mira de quem está jogando, suavizada.
      const r = this.session.aim;
      if (r && r.aim.no === v.shotNo && active) {
        const a = r.aim, k = 1 - Math.exp(-12 * dt);
        const px = s.dx, py = s.dy;
        s.dx += (a.dx - s.dx) * k; s.dy += (a.dy - s.dy) * k;
        const l = Math.hypot(s.dx, s.dy) || 1;
        s.dx /= l; s.dy /= l;
        s.a += (a.a - s.a) * k; s.b += (a.b - s.b) * k; s.el += (a.el - s.el) * k; s.pw += (a.pw - s.pw) * k;
        if (a.cue && g.inHand) {
          const c = this.balls.find((b) => b.id === 0);
          if (c) {
            c.x += (a.cue[0] - c.x) * k; c.y += (a.cue[1] - c.y) * k;
            this.cue = { x: c.x, y: c.y };
            this.stage.place(0, c.x, c.y);
          }
        }
        this.dx = s.dx; this.dy = s.dy;
        this.pocket.value = a.pk;
        if (Math.abs(px - s.dx) + Math.abs(py - s.dy) > 1e-6 || this.guideDirty) {
          const c = Math.cos(s.el);
          this.updateGuide(g, { dx: s.dx, dy: s.dy, speed: speedOf(Math.max(0.4, s.pw), Math.sin(s.el)), a: s.a, b: s.b, ce: c, se: Math.sqrt(1 - c * c) }, this.balls, false);
          this.guideDirty = false;
        }
      } else if (this.guideDirty || !active) { this.stage.setGuide(null); this.guideDirty = !active; }
    }
    const show = active && !g.pending;
    // Nunca desenha o taco dentro da mesa, nem durante a suavização da mira dos outros.
    if (show) s.el = Math.max(s.el, cueFloor({ ...g, balls: this.balls }, s, this.cue));
    this.stage.cueLift = this.cam.value === 'mira' && show ? s.el : 0;
    this.stage.closeUp = mine && this.power.value === 0 && (this.spinning.value || this.tipKeys > 0);
    if (this.cuesFor !== v.match) { this.cuesFor = v.match; for (const k of [0, 1] as const) this.stage.prepareCue(this.cueStyle(k)); }
    this.stage.setCueStyle(this.cueStyle(g.turn));
    this.stage.setCue({ x: this.cue.x, y: this.cue.y, dx: s.dx, dy: s.dy, el: s.el, a: s.a, b: s.b, pull: 0.012 + s.pw * 0.22, visible: show && !this.placing.value });
    this.stage.setHand(this.cue.x, this.cue.y, mine && !!g.inHand, !this.badSpot.value);
    this.stage.setPockets(mine && needsPocket(g) && !this.safety.value, show && needsPocket(g) ? this.pocket.value : null);
    const legal = legalTargets(g);
    this.stage.setTargetRing(show && legal.length === 1 && g.phase !== 'break' ? legal[0] : null);
  }
  private dirtyNet = false;
  private sentAt = 0;

  /* -------------------------------------------------------------- entrada */

  private bind(cv: HTMLCanvasElement) {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, k: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o);
      this.off.push(() => t.removeEventListener(k, f as EventListener, o));
    };
    const ro = new ResizeObserver(() => this.stage.resize());
    ro.observe(cv);
    this.off.push(() => ro.disconnect());

    on(cv, 'pointerdown', (e) => {
      // Enquanto uma mão puxa a força, a outra não estraga a mira.
      if (this.pulling.value) return;
      cv.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2 && !this.drag?.moved) { this.drag = null; this.placing.value = false; this.pinch = this.spread(); return; }
      if (this.pointers.size > 1) return;
      this.grab(e.pointerId, e.clientX, e.clientY, e.pointerType === 'touch', e.button === 2);
    });
    on(cv, 'pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (p) { p.x = e.clientX; p.y = e.clientY; }
      if (this.pinch) {
        if (this.pointers.size !== 2) return;
        const s = this.spread(), o = this.pinch;
        this.pinch = s;
        if (this.cam.value === 'topo') this.stage.zoomTop(s.d / o.d, o, s);
        else { this.zoom(o.d / s.d); this.tilt((s.y - o.y) * 0.5); }
        return;
      }
      const d = this.drag;
      if (!d || d.id !== e.pointerId || this.pulling.value) return;
      if (!d.moved) {
        const far = Math.hypot(e.clientX - d.sx, e.clientY - d.sy), dead = d.kind === 'cue' ? 2 : d.touch ? DEAD.touch : DEAD.mouse;
        if (far < dead) return;
        // Conta a partir daqui: a zona morta não vira um pulo.
        d.moved = true;
        d.x = e.clientX; d.y = e.clientY;
        this.speed.reset(e.timeStamp);
        this.release.reset();
        if (d.kind === 'aim' && !d.right) { this.aiming.value = true; this.learned.value = true; }
        if (d.kind !== 'cue') return;
      }
      const mx = e.clientX - d.x, my = e.clientY - d.y;
      d.x = e.clientX; d.y = e.clientY;
      if (d.kind === 'cue') this.moveCue(d, e.clientX, e.clientY);
      else if (d.kind === 'orbit' || d.right) this.tilt(my, mx);
      else this.steer(d, mx, my, e);
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pinch) {
        this.pinch = null;
        // O dedo que ficou assume, sem salto.
        const [id, p] = [...this.pointers][0] ?? [];
        if (id !== undefined && p) this.grab(id, p.x, p.y, true, false, true);
        return;
      }
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      this.aiming.value = false;
      if (d.kind === 'cue') { this.placing.value = false; this.badSpot.value = false; this.guideDirty = true; return; }
      if (d.moved) {
        const back = d.touch && d.kind === 'aim' ? this.release.undo(e.timeStamp) : null;
        if (back !== null) this.setDir(Math.cos(back), Math.sin(back));
      } else if (e.type === 'pointerup' && performance.now() - d.t < 400 && this.myTurn && !d.right) this.tap(e.clientX, e.clientY, d.touch);
    };
    on(cv, 'pointerup', up);
    on(cv, 'pointercancel', up);
    on(window, 'orientationchange' as keyof WindowEventMap, () => this.dropGesture());
    on(cv, 'contextmenu', (e) => e.preventDefault());
    on(cv, 'wheel', (e) => {
      e.preventDefault();
      if (e.shiftKey && this.myTurn) { const n = (e.deltaY || e.deltaX) / (e.deltaMode ? 3 : 100); this.rotate(-Math.max(-3, Math.min(3, n)) * 0.04 * DEG); return; }
      const f = Math.exp(e.deltaY * (e.deltaMode ? 0.036 : 0.0011));
      if (this.cam.value === 'topo') { const p = { x: e.clientX, y: e.clientY }; this.stage.zoomTop(1 / f, p, p); } else this.zoom(f);
    }, { passive: false });

    const typing = (e: Event) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '');
    const modal = () => !!document.querySelector('dialog[open]:not(.leaving)');
    on(window, 'keydown', (e) => {
      if (typing(e) || modal() || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) {
        // Espaço num botão focado continua acionando o botão.
        if (k === ' ' && (e.target as HTMLElement)?.tagName === 'BUTTON') return;
        e.preventDefault();
      }
      this.keys.add(k);
      if (!e.repeat && this.myTurn && (k === 'arrowleft' || k === 'arrowright')) this.rotate((k === 'arrowleft' ? 1 : -1) * (e.shiftKey ? 0.01 : 0.05) * DEG);
      if (k === ' ' && !e.repeat && this.myTurn) { this.spaceHeld = true; this.chargeT = 0; this.charging.value = true; }
      if (k === 'escape' && this.spaceHeld) { this.spaceHeld = false; this.charging.value = false; this.setPower(0); }
      if (k === '1') this.setCam(this.film.value ? 'filme' : 'mira');
      if (k === '2') this.setCam('topo');
      if (k === '3') this.setCam('livre');
    });
    on(window, 'keyup', (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === ' ' && this.spaceHeld) {
        this.spaceHeld = false;
        this.charging.value = false;
        const err = this.shoot();
        if (err) this.session.onError(err);
      }
    });
    on(window, 'blur', () => { this.keys.clear(); this.dropGesture(); if (this.spaceHeld) { this.spaceHeld = false; this.charging.value = false; this.setPower(0); } });
  }

  /** Começa um gesto de um dedo (ou do mouse) e decide o que ele controla. Encostar nunca muda nada. */
  private grab(id: number, x: number, y: number, touch: boolean, right: boolean, rest = false) {
    this.glide = null;
    let kind: Kind = this.cam.value === 'livre' || !this.myTurn ? 'orbit' : 'aim', ox = 0, oy = 0;
    const g = this.view.value?.game;
    if (!right && !rest && this.myTurn && g?.inHand) {
      const c = this.stage.project(this.cue.x, this.cue.y);
      const near = Math.max(touch ? 32 : 14, c.px * 1.3);
      if (Math.hypot(c.x - x, c.y - y) < near) { kind = 'cue'; this.placing.value = true; ox = c.x - x; oy = c.y - y; }
    }
    this.drag = { id, x, y, sx: x, sy: y, t: rest ? 0 : performance.now(), kind, moved: false, touch, right, ox, oy };
  }

  /** A vez mudou com o dedo na tela: o gesto recomeça do zero, já com a função certa. */
  private regrab() {
    const d = this.drag;
    this.placing.value = false;
    this.aiming.value = false;
    if (d) this.grab(d.id, d.x, d.y, d.touch, d.right, true);
  }

  dropGesture() {
    this.drag = null;
    this.pinch = null;
    this.pointers.clear();
    this.placing.value = false;
    this.aiming.value = false;
  }

  /** Arrasto relativo: a mira anda com o movimento, não com o lugar do dedo. */
  private steer(d: { touch: boolean }, mx: number, my: number, e: PointerEvent) {
    const s = settings.value.sensitivity, curve = d.touch ? 'touch' : 'mouse', v = this.speed.add(Math.hypot(mx, my), e.timeStamp);
    let px = -mx, top: number | undefined;
    if (this.cam.value === 'topo') {
      // De cima, o que vale é o movimento em volta da branca; rápido, a mira acompanha o dedo.
      const c = this.stage.project(this.cue.x, this.cue.y), rx = e.clientX - c.x, ry = e.clientY - c.y, l = Math.max(40, Math.hypot(rx, ry));
      px = (ry * mx - rx * my) / l;
      top = 57.3 / l;
    }
    this.rotate(px * (e.shiftKey ? 0.012 * DEG : gain(curve, v, s, top)));
    this.release.add(e.timeStamp, e.clientX, e.clientY, Math.atan2(this.dy, this.dx));
  }

  /** Régua de ajuste fino. Devolve quanto girou, em graus. */
  fine(px: number, v: number): number {
    const a = px * gain('wheel', v);
    this.rotate(a);
    return a / DEG;
  }

  private tilt(my: number, mx = 0) {
    const st = this.stage, c = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    if (this.cam.value === 'livre') { st.orbit.yaw += mx * 0.006; st.orbit.pitch = c(st.orbit.pitch + my * 0.005, 0.08, 1.45); }
    else if (this.cam.value === 'mira') st.pitch = c(st.pitch + my * 0.004, 0.16, 1.1);
  }

  /** Toque sem arrastar: escolhe caçapa ou aponta para a bola tocada. No pano vazio não faz nada. */
  private tap(x: number, y: number, touch: boolean) {
    const g = this.view.value!.game;
    const pk = needsPocket(g) && !this.safety.value ? this.stage.pickPocket(x, y) : null;
    if (pk !== null) { this.choosePocket(pk); buzz('notch'); return; }
    let best: BallPos | null = null, bd = Infinity;
    for (const b of this.balls) {
      if (b.id === 0) continue;
      const s = this.stage.project(b.x, b.y), d = Math.hypot(s.x - x, s.y - y);
      if (d < Math.max(touch ? 24 : 12, s.px * 1.15) && d < bd) { bd = d; best = b; }
    }
    if (!best) return;
    const now = Math.atan2(this.dy, this.dx), to = Math.atan2(best.y - this.cue.y, best.x - this.cue.x);
    let by = to - now;
    by -= Math.round(by / (Math.PI * 2)) * Math.PI * 2;
    // Atrás do taco, uma bola fora do campo da mira é toque sem querer.
    if (this.cam.value === 'mira' && Math.abs(by) > 75 * DEG) return;
    this.learned.value = true;
    this.glide = { from: now, by, t: 0 };
  }

  private turnByGlide(dt: number) {
    const g = this.glide;
    if (!g) return;
    g.t = Math.min(1, g.t + dt / 0.18);
    const a = g.from + g.by * (1 - (1 - g.t) ** 3);
    this.setDir(Math.cos(a), Math.sin(a));
    if (g.t >= 1) this.glide = null;
  }

  /** Um toque na seta dá um passo mínimo; segurar acelera. */
  private turnByKeys(dt: number) {
    const slow = this.keys.has('shift');
    for (const [k, dir] of [['left', 1], ['right', -1]] as const) {
      this.held[k] = this.keys.has('arrow' + k) ? this.held[k] + dt : 0;
      const t = this.held[k] - 0.25;
      if (t > 0) this.rotate(dir * (slow ? 0.5 : Math.min(24, 2 + 18 * t * t)) * DEG * dt);
    }
  }

  /** Bola visada, para a câmera caber as duas no quadro. */
  private aimed() {
    const id = this.target.value;
    return id === null || !this.view.value || this.anim ? null : this.balls.find((b) => b.id === id) ?? null;
  }

  private spread() { const [a, b] = [...this.pointers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  zoom(f: number) {
    const st = this.stage, c = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    if (this.cam.value === 'mira') st.dist = c(st.dist * f, 0.4, 1.8);
    else if (this.cam.value === 'livre') st.orbit.dist = c(st.orbit.dist * f, 1, 3.6);
  }

  private moveCue(d: { sx: number; sy: number; ox: number; oy: number; touch: boolean }, cx: number, cy: number) {
    // No toque, a branca sobe aos poucos até ficar 56 px acima do dedo, para dar para vê-la.
    const k = d.touch ? Math.min(1, Math.hypot(cx - d.sx, cy - d.sy) / 70) : 0;
    const p = this.stage.pick(cx + d.ox * (1 - k), cy + d.oy * (1 - k) - 56 * k);
    const g = this.view.value?.game;
    if (!p || !g?.inHand) return;
    const { L, W } = this.stage.g.spec, rc = this.stage.g.contactR;
    let x = Math.max(-L / 2 + rc, Math.min(L / 2 - rc, p.x)), y = Math.max(-W / 2 + rc, Math.min(W / 2 - rc, p.y));
    const G = this.stage.g;
    if (g.inHand === 'head') x = Math.min(x, G.headX);
    if (g.inHand === 'half') x = Math.min(x, 0);
    if (g.inHand === 'D') {
      x = Math.min(x, G.headX);
      const ex = x - G.headX, d = Math.hypot(ex, y);
      if (d > G.dRadius) { x = G.headX + (ex / d) * G.dRadius; y = (y / d) * G.dRadius; }
    }
    const ok = validCue(g, x, y);
    this.badSpot.value = !ok;
    if (!ok) return;
    this.cue = { x, y };
    const c = this.balls.find((b) => b.id === 0);
    if (c) { c.x = x; c.y = y; }
    this.stage.place(0, x, y);
    this.guideDirty = true;
  }

  resetCue() {
    const g = this.view.value?.game;
    if (g?.inHand) { this.cue = defaultCue(g, g.inHand); }
  }
}
