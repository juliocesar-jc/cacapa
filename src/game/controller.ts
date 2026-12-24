/**
 * Mesa em jogo: liga o estado replicado à cena. A regra já está resolvida quando a tacada
 * começa; aqui a animação corre primeiro e o placar só muda quando as bolas param.
 */
import { effect, signal } from '@preact/signals';
import { sampleTrack, simulate, St, type BallPos, type Sample, type Shot, type SimEvent, type SimResult } from '../physics/sim';
import {
  applyShot, cueFloor, defaultCue, geo, legalTargets, maxElevation, needsPocket, newGame, tableOf, validCue, type GameState, type Mode, type ShotInput, type Side,
} from '../rules';
import type { Session } from '../room/session';
import { settings } from '../room/profile';
import { sfx } from '../audio/sfx';
import { radioLevel, radioPlaying, setListener } from '../radio/player';
import { Stage, type CamMode, type GuideView } from '../render/stage';

export const speedOf = (p: number) => 0.12 + 8.3 * Math.pow(p, 1.7);
const STRIKE = 0.1;

export interface View { match: string; shotNo: number; game: GameState; animating: boolean; players: [string, string] }

interface Anim {
  no: number; sim: SimResult; events: SimEvent[]; next: number; start: number; t: number; shot: Shot; by: Side;
  falls: Map<number, { t: number; x: number; y: number; vx: number; vy: number; z: number; vz: number; pocket: number }>;
  /** Saíram da mesa: quem as desenha agora é o chão da sala. */
  gone: Set<number>;
  power: number; local: boolean;
}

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
  readonly pocket = signal<number | null>(null);
  readonly safety = signal(false);
  readonly push = signal(false);
  readonly placing = signal(false);
  readonly badSpot = signal(false);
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
  private drag: { id: number; x: number; y: number; sx: number; sy: number; t: number; kind: 'aim' | 'cue' | 'orbit'; moved: boolean } | null = null;
  private pinch = 0;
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
    this.stage.onFloorHit = (v, x) => sfx.floor(v, x);
    this.bind(canvas);
    this.off.push(effect(() => {
      this.stage.setQuality(settings.value.quality);
    }));
    this.off.push(effect(() => { void settings.value.cloth; this.preview = ''; if (this.mode) this.stage.setTable(this.mode, settings.value.cloth); this.redrawAll(); }));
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
    return v.players[0] === this.session.id ? 0 : v.players[1] === this.session.id ? 1 : null;
  }
  /** Posso mirar e tacar agora? */
  get myTurn(): boolean {
    const v = this.view.value, s = this.session.state.value;
    return !!v && !v.animating && !!s && s.phase === 'playing' && v.game.phase !== 'over' && !v.game.pending && v.game.turn === this.mySide && s.match?.pausedAt === null;
  }
  get elevation() { return Math.max(this.elev.value, this.minElev.value); }

  private shot(p: number): Shot {
    const { a, b } = this.tip.value, el = this.elevation;
    const l = Math.sqrt(this.dx * this.dx + this.dy * this.dy);
    return { dx: this.dx / l, dy: this.dy / l, speed: speedOf(p), a, b, ce: Math.cos(el), se: Math.sin(el) };
  }

  /* --------------------------------------------------- estado -> mesa */

  private sync() {
    const s = this.session.state.value;
    const m = s?.match;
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
      this.view.value = { match: m.id, shotNo: m.shotNo, game: prev, animating: true, players: m.players };
      this.startAnim(l!.no, l!.before, l!.input.shot, l!.by, late, false);
      return;
    }
    this.settle();
  }

  private ensureTable(mode: Mode) {
    if (this.mode !== mode) {
      this.mode = mode;
      this.stage.setTable(mode, settings.value.cloth);
    }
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
    if (first) { this.watchCam = 'topo'; this.aimCam = 'mira'; }
    if (mine) this.setCam(m.game.inHand && m.game.phase !== 'break' ? 'topo' : this.aimCam, false);
    else if (this.wasMine || first) this.setCam(this.watchCam, false);
    if (mine && !this.wasMine) sfx.ui('turn');
    this.wasMine = mine;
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
    if (user) { if (this.myTurn) this.aimCam = c; else this.watchCam = c; }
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
      shot, by, falls: new Map(), gone: new Set(), power: Math.pow(Math.max(0, (shot.speed - 0.12) / 8.3), 1 / 1.7), local,
    };
    this.pull = 0.02 + this.anim.power * 0.2;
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
    if (this.cam.value === 'mira' && pref !== 'fica') {
      if (pref === 'topo') this.cam.value = 'topo';
      else {
        this.stage.orbit = { yaw: Math.atan2(shot.dy, -shot.dx), pitch: 0.42, dist: 2.35 };
        this.cam.value = 'livre';
      }
    }
  }

  private event(a: Anim, e: SimEvent, silent: boolean) {
    if (e.k === 'pocket' || e.k === 'out') {
      const i = a.sim.ids.indexOf(e.a);
      const s = sampleTrack(a.sim.tracks[i], Math.max(0, e.t - 1e-6), this.sample);
      if (e.k === 'out') {
        // Saiu da mesa: segue pelo chão da sala como objeto solto.
        a.gone.add(e.a);
        this.stage.place(e.a, s.x, s.y, s.z, false);
        if (!silent) this.stage.release(e.a, s.vx, s.vy, 0.6);
      } else a.falls.set(e.a, { t: e.t, x: s.x, y: s.y, vx: s.vx, vy: s.vy, z: s.z, vz: 0, pocket: e.p });
      this.down.value = [...this.down.value, e.a];
    }
    if (silent) return;
    const pan = (x: number, y: number) => (this.cam.value === 'topo' ? x : (x * -this.dy + y * this.dx) * -1.4);
    if (e.k === 'bb') sfx.click(e.s, pan(e.x, e.y));
    else if (e.k === 'bc') sfx.rail(e.s, pan(e.x, e.y));
    else if (e.k === 'pocket') { const p = this.stage.g.pockets[e.p]; sfx.pocket(e.s, pan(p.x, p.y)); }
    else if (e.k === 'cue') sfx.cue(e.s, pan(this.cue.x, this.cue.y));
    else if (e.k === 'land') sfx.land(e.s, 0);
  }

  private play(dt: number) {
    const a = this.anim!;
    const t = performance.now() / 1000 - a.start;
    const from = Math.max(0, a.t);
    a.t = t;
    while (a.next < a.events.length && a.events[a.next].t <= t) this.event(a, a.events[a.next++], false);
    const R = this.stage.g.spec.R;
    a.sim.ids.forEach((id, i) => {
      if (a.gone.has(id)) return;
      const f = a.falls.get(id);
      if (f) {
        const q = t - f.t;
        let x = f.x + f.vx * q, y = f.y + f.vy * q;
        const z = f.z + f.vz * q - 4.9 * q * q;
        // Fica dentro do copo da caçapa enquanto cai.
        const p = this.stage.g.pockets[f.pocket], ex = x - p.x, ey = y - p.y, d = Math.hypot(ex, ey), lim = p.r - R;
        if (d > lim && lim > 0) { x = p.x + (ex / d) * lim; y = p.y + (ey / d) * lim; }
        this.stage.place(id, x, y, z, z > -0.12);
        this.stage.spin(id, -f.vy / R, f.vx / R, 0, dt);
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
    });
    // Taco: avança até a bola e some.
    const k = t < 0 ? 1 + t / STRIKE : 1;
    const pull = t < 0 ? this.pull * (1 - k * k) : -Math.min(0.045, t * 0.5);
    const c = a.sim.tracks[a.sim.ids.indexOf(0)][0];
    this.stage.setCue({ x: c.x, y: c.y, dx: a.shot.dx, dy: a.shot.dy, el: Math.asin(a.shot.se), a: a.shot.a, b: a.shot.b, pull, visible: t < 0.22 });

    const m = this.session.state.value?.match;
    // O anfitrião recusou (tempo esgotado no mesmo instante, por exemplo): desfaz já.
    if (a.local && !this.session.shotPending && m && m.shotNo < a.no) {
      this.refused += dt;
      if (this.refused > 1) { this.refused = 0; this.anim = null; this.settle(); return; }
    } else this.refused = 0;
    if (t > a.sim.duration + 0.25) {
      if (m && m.shotNo >= a.no) { this.anim = null; this.finish(a.no); }
      else if (!this.session.shotPending && a.local) { this.anim = null; this.settle(); }
      else if (!m) this.anim = null;
    }
  }

  private refused = 0;

  private finish(no: number) {
    const m = this.session.state.value?.match;
    const v = this.view.value;
    if (!m || !v) return;
    if (m.shotNo > no) this.view.value = { ...v, shotNo: no, animating: false };
    const same = m.shotNo === no;
    if (same) {
      this.settle();
      const l = m.game.last;
      if (l?.fouls.length) sfx.ui('foul');
      if (m.game.phase === 'over') sfx.ui('win');
    }
  }

  /* ---------------------------------------------------------------- mira */

  /**
   * Linhas de mira, conforme a regra da sala:
   *  - completa: caminho inteiro (com tabelas), saída da bola visada e da branca;
   *  - parcial: só até a primeira bola ou tabela, com um toque curto na bola visada;
   *  - desligada: nada; a mira é o próprio taco.
   */
  private updateGuide(g: GameState, shot: Shot, balls: BallPos[], mine: boolean) {
    const rule = this.session.state.value?.config.guide ?? 'parcial';
    if (rule === 'desligada') {
      this.target.value = null;
      this.stage.setGuide(null);
      return;
    }
    const full = rule === 'completa';
    const R = geo(g.mode).spec.R;
    const sim = simulate(tableOf(g.mode), balls, shot, { stopAtFirstHit: true, maxEvents: 60 });
    const tr = sim.tracks[sim.ids.indexOf(0)];
    const hit = sim.events.find((e) => e.k === 'bb');
    const rail = full ? undefined : sim.events.find((e) => e.k === 'bc' && e.a === 0 && !e.frozen && (!hit || e.t < hit.t));
    const o = this.sample;
    const end = rail ? rail.t : hit ? hit.t : Math.min(sim.duration, 6);
    const limit = full ? (hit ? 99 : 2.6) : 1.15;
    const path: { x: number; y: number }[] = [];
    let len = 0;
    for (let i = 0; i < tr.length && tr[i].t <= end && len < limit; i++) {
      const t1 = Math.min(end, tr[i + 1]?.t ?? end);
      const n = tr[i].st === St.Slide || tr[i].st === St.Air ? 14 : full ? 3 : 8;
      for (let k = i ? 1 : 0; k <= n; k++) {
        // Instante levemente antes do contato, para não ler o trecho seguinte.
        sampleTrack(tr, Math.min(tr[i].t + ((t1 - tr[i].t) * k) / n, t1 - 1e-9), o);
        const p = { x: o.x, y: o.y }, q = path[path.length - 1];
        const d = q ? Math.hypot(p.x - q.x, p.y - q.y) : 1;
        if (d < 1e-5) continue;
        if (q) len += d;
        path.push(p);
        if (len >= limit) break;
      }
    }
    // A linha sai da borda da branca, não do meio dela.
    while (path.length > 2 && Math.hypot(path[1].x - this.cue.x, path[1].y - this.cue.y) < R * 1.15) path.splice(1, 1);
    if (path.length > 1) {
      const a = path[0], b = path[1], d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > R * 1.15) path[0] = { x: a.x + ((b.x - a.x) / d) * R * 1.1, y: a.y + ((b.y - a.y) / d) * R * 1.1 };
    }
    const seen = !!hit && !rail && len < limit;
    const first = seen && hit?.k === 'bb' ? (hit.a === 0 ? hit.b : hit.a) : null;
    this.target.value = first;
    const legal = first === null || this.push.value || legalTargets(g).includes(first);
    let object: GuideView['object'] = null, after: GuideView['after'] = null, ghost: GuideView['ghost'] = null, target: GuideView['target'] = null;
    let aimed: number | null = null;
    if (hit && first !== null) {
      sampleTrack(tr, hit.t - 1e-9, o);
      ghost = { x: o.x, y: o.y };
      const oi = sim.ids.indexOf(first);
      const ob = sampleTrack(sim.tracks[oi], hit.t + 1e-9, blank());
      target = { x: ob.x, y: ob.y };
      // Contato em grupo: a velocidade final aparece no último trecho.
      const lastO = sim.tracks[oi][sim.tracks[oi].length - 1], lastC = tr[tr.length - 1];
      const vx = lastO.vx || ob.vx, vy = lastO.vy || ob.vy, v = Math.hypot(vx, vy);
      if (v > 1e-4) {
        const ux = vx / v, uy = vy / v, l = full ? 0.55 : 0.11;
        object = [{ x: ob.x + ux * R, y: ob.y + uy * R }, { x: ob.x + ux * (R + l), y: ob.y + uy * (R + l) }];
        let bd = 0.12;
        this.stage.g.pockets.forEach((p, i) => {
          const rx = p.mx - ob.x, ry = p.my - ob.y, al = rx * ux + ry * uy, off = Math.abs(rx * uy - ry * ux);
          if (al > 0 && off < bd) { bd = off; aimed = i; }
        });
      }
      const cv = Math.hypot(lastC.vx, lastC.vy);
      if (full && cv > 0.02) {
        const l = Math.min(0.24, 0.05 + cv * 0.1), ux = lastC.vx / cv, uy = lastC.vy / cv;
        after = [{ x: ghost.x + ux * R, y: ghost.y + uy * R }, { x: ghost.x + ux * (R + l), y: ghost.y + uy * (R + l) }];
      }
      // A linha termina na borda da bola fantasma.
      const q = path[path.length - 1], p = path[path.length - 2];
      if (q && p) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d > R * 1.2) path[path.length - 1] = { x: q.x - ((q.x - p.x) / d) * R, y: q.y - ((q.y - p.y) / d) * R }; }
    }
    // Só a mira completa escolhe a caçapa sozinha.
    if (mine && full && needsPocket(g) && !this.pocketManual) this.pocket.value = aimed;
    this.stage.setGuide({ path, open: !seen, ghost, target, object, after, legal, dim: !mine });
  }

  /* --------------------------------------------------------------- quadro */

  private frame(dt: number) {
    this.sync();
    const v = this.view.value;
    if (this.anim) this.play(dt);
    else if (v) this.idle(v, dt);
    else {
      this.stage.setCue({ x: 0, y: 0, dx: 1, dy: 0, el: 0, a: 0, b: 0, pull: 0, visible: false });
      if (!this.drag) this.stage.orbit.yaw += dt * 0.045;
    }
    for (const [id, t] of this.spawn) {
      const n = t + dt, b = this.balls.find((q) => q.id === id);
      if (n > 0.35 || !b) { this.spawn.delete(id); if (b) this.stage.place(id, b.x, b.y); continue; }
      this.spawn.set(id, n);
      this.stage.place(id, b.x, b.y, this.stage.g.spec.R + 0.22 * (1 - n / 0.35) ** 2);
    }
    this.stage.camMode = this.cam.value;
    this.stage.setFocus(this.cue.x, this.cue.y, this.smooth.dx, this.smooth.dy);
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
    if (left <= 5 && left > 0 && left !== this.lastTick) { this.lastTick = left; sfx.ui('tick'); }
  }

  private idle(v: View, dt: number) {
    const g = v.game;
    const mine = this.myTurn;
    const s = this.smooth;
    const active = this.session.state.value?.phase === 'playing' && g.phase !== 'over';
    if (mine) {
      const step = (this.keys.has('shift') ? 0.05 : 0.6) * dt;
      if (this.keys.has('arrowleft')) this.rotate(step);
      if (this.keys.has('arrowright')) this.rotate(-step);
      const t = this.tip.value, k = dt * 0.8;
      const ka = (this.keys.has('d') ? k : 0) - (this.keys.has('a') ? k : 0), kb = (this.keys.has('w') ? k : 0) - (this.keys.has('s') ? k : 0);
      if (ka || kb) this.setTip(t.a + ka, t.b + kb);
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
        this.updateGuide(g, this.shot(Math.max(0.06, this.power.value || 0.4)), this.balls, true);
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
          this.updateGuide(g, { dx: s.dx, dy: s.dy, speed: speedOf(Math.max(0.1, s.pw || 0.4)), a: s.a, b: s.b, ce: c, se: Math.sqrt(1 - c * c) }, this.balls, false);
          this.guideDirty = false;
        }
      } else if (this.guideDirty || !active) { this.stage.setGuide(null); this.guideDirty = !active; }
    }
    const show = active && !g.pending;
    // Nunca desenha o taco dentro da mesa, nem durante a suavização da mira dos outros.
    if (show) s.el = Math.max(s.el, cueFloor({ ...g, balls: this.balls }, s, this.cue));
    this.stage.cueLift = this.cam.value === 'mira' && show ? s.el : 0;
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
      cv.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) { this.drag = null; this.placing.value = false; this.pinch = this.spread(); return; }
      let kind: 'aim' | 'cue' | 'orbit' = this.cam.value === 'livre' || !this.myTurn || e.button === 2 ? 'orbit' : 'aim';
      const p = this.stage.pick(e.clientX, e.clientY);
      const g = this.view.value?.game;
      if (p && this.myTurn && g?.inHand && Math.hypot(p.x - this.cue.x, p.y - this.cue.y) < this.stage.g.spec.R * (e.pointerType === 'touch' ? 3.4 : 2)) { kind = 'cue'; this.placing.value = true; }
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), kind, moved: false };
      if (kind === 'aim' && this.cam.value === 'topo' && !this.overPocket(e.clientX, e.clientY)) this.aimAt(e.clientX, e.clientY, false);
    });
    on(cv, 'pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (p) { p.x = e.clientX; p.y = e.clientY; }
      if (this.pointers.size === 2) {
        const s = this.spread();
        if (this.pinch) this.zoom(this.pinch / s);
        this.pinch = s;
        return;
      }
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const mx = e.clientX - d.x, my = e.clientY - d.y;
      d.x = e.clientX; d.y = e.clientY;
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) d.moved = true;
      const k = settings.value.sensitivity;
      if (d.kind === 'cue') this.moveCue(e.clientX, e.clientY);
      else if (d.kind === 'aim') {
        if (this.cam.value === 'topo') { if (d.moved) this.aimAt(e.clientX, e.clientY, false); }
        else {
          this.rotate(-mx * 0.0021 * k * (e.shiftKey ? 0.12 : 1));
          this.stage.pitch = Math.max(0.1, Math.min(1.25, this.stage.pitch + my * 0.004));
        }
      } else if (this.cam.value === 'livre') {
        this.stage.orbit.yaw += mx * 0.006;
        this.stage.orbit.pitch = Math.max(0.08, Math.min(1.45, this.stage.orbit.pitch + my * 0.005));
      } else if (this.cam.value === 'mira') this.stage.pitch = Math.max(0.1, Math.min(1.25, this.stage.pitch + my * 0.004));
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.pinch = 0;
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      if (d.kind === 'cue') { this.placing.value = false; this.badSpot.value = false; this.guideDirty = true; return; }
      if (!d.moved && performance.now() - d.t < 400 && this.myTurn && e.button !== 2) {
        const g = this.view.value!.game;
        const pk = needsPocket(g) && !this.safety.value ? this.stage.pickPocket(e.clientX, e.clientY) : null;
        if (pk !== null) this.choosePocket(pk);
        else this.aimAt(e.clientX, e.clientY, true);
      }
    };
    on(cv, 'pointerup', up);
    on(cv, 'pointercancel', up);
    on(cv, 'contextmenu', (e) => e.preventDefault());
    on(cv, 'wheel', (e) => {
      e.preventDefault();
      if (e.shiftKey && this.myTurn) this.rotate((e.deltaY || e.deltaX) * -0.00004);
      else this.zoom(Math.exp(e.deltaY * 0.0011));
    }, { passive: false });

    const typing = (e: Event) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '');
    const modal = () => !!document.querySelector('dialog[open]');
    on(window, 'keydown', (e) => {
      if (typing(e) || modal() || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) {
        // Espaço num botão focado continua acionando o botão.
        if (k === ' ' && (e.target as HTMLElement)?.tagName === 'BUTTON') return;
        e.preventDefault();
      }
      this.keys.add(k);
      if (k === ' ' && !e.repeat && this.myTurn) { this.spaceHeld = true; this.chargeT = 0; this.charging.value = true; }
      if (k === 'escape' && this.spaceHeld) { this.spaceHeld = false; this.charging.value = false; this.setPower(0); }
      if (k === '1') this.setCam('mira');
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
    on(window, 'blur', () => { this.keys.clear(); if (this.spaceHeld) { this.spaceHeld = false; this.charging.value = false; this.setPower(0); } });
  }

  private overPocket(x: number, y: number) {
    const g = this.view.value?.game;
    return !!g && needsPocket(g) && !this.safety.value && this.stage.pickPocket(x, y) !== null;
  }
  private spread() { const [a, b] = [...this.pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; }

  zoom(f: number) {
    const st = this.stage, c = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    if (this.cam.value === 'mira') st.dist = c(st.dist * f, 0.42, 2);
    else if (this.cam.value === 'topo') st.topZoom = c(st.topZoom / f, 1, 1.9);
    else st.orbit.dist = c(st.orbit.dist * f, 1, 3.6);
  }

  private aimAt(cx: number, cy: number, snap: boolean) {
    const p = this.stage.pick(cx, cy);
    if (!p) return;
    const R = this.stage.g.spec.R;
    const b = snap ? this.balls.find((q) => q.id !== 0 && Math.hypot(q.x - p.x, q.y - p.y) < R * 1.5) : undefined;
    const t = b ?? p;
    if (Math.hypot(t.x - this.cue.x, t.y - this.cue.y) > R) this.setDir(t.x - this.cue.x, t.y - this.cue.y);
  }

  private moveCue(cx: number, cy: number) {
    const p = this.stage.pick(cx, cy);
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
