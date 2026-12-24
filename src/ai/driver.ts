/**
 * Conduz a vez do bot no anfitrião. Tudo anda pelo relógio da sala (que roda num worker e
 * não é estrangulado em segundo plano), sem `setTimeout` solto. Se o cálculo falhar, demorar
 * ou for recusado, sai uma tacada simples: o bot nunca fica parado esperando o tempo acabar.
 */
import type { Option, ShotInput } from '../rules';
import type { BotLevel, Intent, Match, RoomState } from '../room/state';
import { autoLevel, member } from '../room/state';
import type { Aim } from '../room/session';
import { powerOf } from '../rules/cue';
import { simpleShot } from './bot';
import type { BotJob } from './worker';

export interface BotReply { id: number; opt?: Option | 'pass'; shot?: { input: ShotInput } }
interface WorkerLike { postMessage(m: BotJob): void; terminate(): void; onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: ErrorEvent) => void) | null }

export interface BotPort {
  act(who: string, i: Intent): string | null;
  aim(a: Aim): void;
  spawn(): WorkerLike;
  seed(): number;
}

/** Depois disso, desiste do cálculo e joga simples. */
export const THINK_LIMIT = 9000;

interface Job {
  key: string; id: number; at: number; fails: number;
  reply: BotReply | null;
  /** Etapas da tacada já mostradas: 0 pensando, 1 mirando, 2 força puxada. */
  stage: 0 | 1 | 2;
  playAt: number;
}

export class BotDriver {
  private worker: WorkerLike | null = null;
  private job: Job | null = null;
  private seq = 0;

  constructor(private port: BotPort) {}

  /** Chamado a cada batida do relógio. `t` é local; `now` é o relógio da sala. */
  step(s: RoomState | null, now: number, t: number) {
    const turn = botTurn(s, now);
    if (!turn) { if (!s?.match || s.phase !== 'playing') this.job = null; return; }
    const { m, who, level } = turn;
    const key = `${m.id}/${m.shotNo}`;
    if (this.job?.key !== key) {
      this.job = { key, id: ++this.seq, at: t, fails: 0, reply: null, stage: 0, playAt: 0 };
      this.ask(m, level);
      return;
    }
    const j = this.job;
    if (!j.reply) {
      if (t - j.at < THINK_LIMIT) return;
      // Travou: joga o worker fora e resolve aqui mesmo.
      this.drop();
      this.accept({ id: j.id }, t);
    }
    if (t < j.playAt) return this.show(m, j, t);
    this.play(m, who, j, t);
  }

  private ask(m: Match, level: BotLevel) {
    const j = this.job!;
    try {
      if (!this.worker) {
        this.worker = this.port.spawn();
        this.worker.onmessage = (e) => this.accept(e.data as BotReply, Date.now());
        this.worker.onerror = () => { this.drop(); if (this.job) this.accept({ id: this.job.id }, Date.now()); };
      }
      this.worker.postMessage({ id: j.id, game: m.game, level, seed: this.port.seed() });
    } catch { this.accept({ id: j.id }, Date.now()); }
  }

  private accept(r: BotReply, t: number) {
    const j = this.job;
    if (!j || j.id !== r.id || j.reply) return;
    j.reply = r;
    // Um tempinho de gente: olha a mesa, mira, puxa o taco e só então joga.
    j.playAt = Math.max(j.at + 900, t) + (r.opt ? 900 : 1750);
  }

  private inputOf(m: Match, j: Job): ShotInput {
    return j.fails === 0 && j.reply?.shot ? j.reply.shot.input : simpleShot(m.game);
  }

  private show(m: Match, j: Job, t: number) {
    if (j.reply?.opt || m.game.pending) return;
    const left = j.playAt - t;
    const stage = left < 850 ? 2 : left < 1750 ? 1 : 0;
    if (stage <= j.stage) return;
    j.stage = stage as 1 | 2;
    const i = this.inputOf(m, j), h = i.shot;
    this.port.aim({
      no: m.shotNo, dx: h.dx, dy: h.dy, a: h.a, b: h.b, el: Math.asin(h.se), pw: stage === 2 ? powerOf(h.speed, h.se) : 0,
      cue: i.cue ? [i.cue.x, i.cue.y] : null, pk: i.pocket,
    });
  }

  private play(m: Match, who: string, j: Job, t: number) {
    const p = m.game.pending;
    let i: Intent;
    if (p) {
      const wish = j.fails === 0 ? j.reply?.opt : undefined;
      i = { t: 'option', match: m.id, no: m.shotNo, opt: wish ?? p.options[Math.min(j.fails, p.options.length - 1)] };
    } else if (j.reply?.opt && j.fails === 0) i = { t: 'option', match: m.id, no: m.shotNo, opt: j.reply.opt };
    else i = { t: 'shot', match: m.id, no: m.shotNo + 1, input: this.inputOf(m, j) };
    const err = this.port.act(who, i);
    if (err) { j.fails++; j.playAt = t + 700; }
  }

  private drop() { this.worker?.terminate(); this.worker = null; }
  dispose() { this.drop(); this.job = null; }
}

/** De quem é a vez, se for de um bot e a mesa já estiver parada. */
export function botTurn(s: RoomState | null, now: number): { m: Match; who: string; level: BotLevel } | null {
  const m = s?.match;
  if (!s || !m || s.phase !== 'playing' || m.game.phase === 'over' || m.pausedAt !== null) return null;
  const who = m.players[m.game.pending?.who ?? m.game.turn];
  const level = autoLevel(member(s, who));
  if (!level) return null;
  if (m.lastShot && now < m.lastShot.at + m.lastShot.dur + 500) return null;
  return { m, who, level };
}
