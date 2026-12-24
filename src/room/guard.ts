/**
 * Alfândega: nada que vem da rede ou do armazenamento entra no jogo como veio. Cada valor é
 * conferido e reconstruído campo a campo; o que não encaixa é recusado.
 */
import type { BallPos, Shot } from '../physics/sim';
import type { Decision, Foul, GameState, Option, Potted, ShotInput, ShotReport, Side } from '../rules';
import type { Aim } from './session';
import { FORMATS, type Cup } from './cup';
import { CLOTH_LIST, CUE_LIST, HALL_LIST } from '../render/look';
import { DEFAULT_CONFIG, type BotLevel, type Chat, type Config, type Intent, type LastShot, type Match, type Member, type Radio, type RadioOp, type Result, type RoomState, type Stats, type Track } from './state';

class Bad extends Error {}
type O = Record<string, unknown>;

const obj = (v: unknown): O => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad('objeto'); return v as O; };
const num = (v: unknown, min = -1e15, max = 1e15): number => { if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Bad('número'); return v; };
const int = (v: unknown, min: number, max: number): number => { const n = num(v, min, max); if (!Number.isInteger(n)) throw new Bad('inteiro'); return n; };
const str = (v: unknown, max: number): string => { if (typeof v !== 'string') throw new Bad('texto'); return v.slice(0, max); };
const id = (v: unknown): string => { if (typeof v !== 'string' || !v || v.length > 60 || !/^[\w:.-]+$/.test(v)) throw new Bad('id'); return v; };
const bool = (v: unknown): boolean => v === true;
const one = <T,>(v: unknown, list: readonly T[]): T => { if (!list.includes(v as T)) throw new Bad('opção'); return v as T; };
const opt = <T,>(v: unknown, fn: (v: unknown) => T): T | null => (v === null || v === undefined ? null : fn(v));
const arr = <T,>(v: unknown, max: number, fn: (v: unknown) => T): T[] => { if (!Array.isArray(v) || v.length > max) throw new Bad('lista'); return v.map(fn); };
const pair = <T,>(v: unknown, fn: (v: unknown) => T): [T, T] => { if (!Array.isArray(v) || v.length !== 2) throw new Bad('par'); return [fn(v[0]), fn(v[1])]; };
/** Campo novo que uma versão anterior do jogo pode não ter. */
const or = <T,>(v: unknown, d: T, fn: (v: unknown) => T): T => { try { return v === undefined ? d : fn(v); } catch { return d; } };

const side = (v: unknown): Side => one(v, [0, 1] as const);
const VID = /^[\w-]{11}$/;
const vid = (v: unknown): string => { if (typeof v !== 'string' || !VID.test(v)) throw new Bad('vídeo'); return v; };

const LEVELS: readonly BotLevel[] = ['iniciante', 'boteco', 'clube', 'profissional', 'baianinho'];
const FOULS: readonly Foul[] = ['scratch', 'cueOff', 'noHit', 'wrongBall', 'noRail', 'ballOff', 'kitchen', 'timeout', 'illegalBreak', 'oppBall', 'jump', 'twoBalls', 'notTarget', 'castigo'];
const OPTIONS: readonly Option[] = ['accept', 'kitchen', 'rebreakSelf', 'rebreakOther', 'rebreak', 'spotEight', 'play', 'passBack', 'repeatBreak'];
const MODES = ['bola8', 'bola9', 'parimpar', 'brasileira'] as const;
const CALLS = ['livre', 'final', 'todas'] as const;
const GUIDES = ['completa', 'parcial', 'desligada'] as const;

const point = (v: unknown) => { const o = obj(v); return { x: num(o.x, -4, 4), y: num(o.y, -4, 4) }; };
const ball = (v: unknown): BallPos => ({ id: int(obj(v).id, 0, 15), ...point(v) });
const balls = (v: unknown): BallPos[] => {
  const l = arr(v, 16, ball);
  if (new Set(l.map((b) => b.id)).size !== l.length) throw new Bad('bola repetida');
  return l;
};

function shot(v: unknown): Shot {
  const o = obj(v);
  const s = { dx: num(o.dx, -1.01, 1.01), dy: num(o.dy, -1.01, 1.01), speed: num(o.speed, 0, 9), a: num(o.a, -1, 1), b: num(o.b, -1, 1), ce: num(o.ce, 0, 1.01), se: num(o.se, 0, 1.01) };
  if (Math.abs(s.dx * s.dx + s.dy * s.dy - 1) > 1e-5 || Math.abs(s.ce * s.ce + s.se * s.se - 1) > 1e-5 || s.speed <= 0) throw new Bad('tacada');
  return s;
}
const input = (v: unknown): ShotInput => {
  const o = obj(v);
  return { shot: shot(o.shot), cue: opt(o.cue, point), pocket: opt(o.pocket, (p) => int(p, 0, 5)), safety: bool(o.safety), push: bool(o.push) };
};

const report = (v: unknown): ShotReport => {
  const o = obj(v);
  const r: ShotReport = {
    by: side(o.by), fouls: arr(o.fouls, 14, (f) => one(f, FOULS)),
    potted: arr(o.potted, 16, (p) => { const q = obj(p); return { id: int(q.id, 0, 15), pocket: int(q.pocket, -1, 5) }; }),
    off: or(o.off, [], (l) => arr(l, 16, (n) => int(n, 1, 15))), spotted: arr(o.spotted, 16, (n) => int(n, 0, 15)), given: arr(o.given, 16, (n) => int(n, 0, 15)),
    points: pair(o.points, (n) => num(n, -1000, 1000)), keptTurn: bool(o.keptTurn),
  };
  for (const k of ['assigned', 'safety', 'push', 'wrongPocket', 'repeated', 'tieBreak'] as const) if (o[k] === true) r[k] = true;
  return r;
};

const decision = (v: unknown): Decision => {
  const o = obj(v);
  return { who: side(o.who), kind: one(o.kind, ['illegalBreak', 'eightOnBreak', 'eightOnBreakFoul', 'breakFoul', 'pushOut', 'snookeredBreak'] as const), options: arr(o.options, 9, (q) => one(q, OPTIONS)) };
};

function game(v: unknown): GameState {
  const o = obj(v);
  const g: GameState = {
    mode: one(o.mode, MODES), call: one(o.call, CALLS), balls: balls(o.balls), turn: side(o.turn), breaker: side(o.breaker),
    phase: one(o.phase, ['break', 'play', 'over'] as const), inHand: opt(o.inHand, (h) => one(h, ['any', 'head', 'half', 'D'] as const)),
    pending: opt(o.pending, decision), canPass: bool(o.canPass), canPush: bool(o.canPush),
    groups: pair(o.groups, (q) => opt(q, (h) => one(h, ['a', 'b'] as const))), fouls: pair(o.fouls, (n) => int(n, 0, 9999)),
    score: pair(o.score, (n) => num(n, -10000, 10000)), stage: one(o.stage, ['start', 'afterVez', 'afterFree', 'mustVez'] as const),
    run: num(o.run, 0, 10000), tie: bool(o.tie),
    potted: arr(o.potted, 200, (p): Potted => { const q = obj(p); return { id: int(q.id, 0, 15), by: side(q.by), ...(q.given === true ? { given: true } : {}) }; }),
    winner: opt(o.winner, side), reason: opt(o.reason, (r) => one(r, ['final', 'finalEarly', 'finalFoul', 'finalPocket', 'finalOff', 'threeFouls', 'points', 'concede', 'walkover'] as const)),
    last: opt(o.last, report), seed: num(o.seed),
  };
  if (g.phase !== 'over' && !g.balls.some((b) => b.id === 0)) throw new Bad('sem branca');
  return g;
}

const stats = (v: unknown): Stats => {
  const o = obj(v);
  return { shots: num(o.shots, 0), potted: num(o.potted, 0), fouls: num(o.fouls, 0), run: num(o.run, 0), best: num(o.best, 0), time: num(o.time, 0) };
};
const noStats = (): Stats => ({ shots: 0, potted: 0, fouls: 0, run: 0, best: 0, time: 0 });

const last = (v: unknown): LastShot => {
  const o = obj(v);
  return { no: int(o.no, 0, 1e6), by: side(o.by), ...(o.who !== undefined ? { who: id(o.who) } : {}), before: balls(o.before), input: input(o.input), at: num(o.at), dur: num(o.dur, 0, 120_000) };
};

const match = (v: unknown): Match => {
  const o = obj(v), team = (t: unknown) => arr(t, 2, id);
  return {
    ...(o.teams !== undefined ? { teams: pair(o.teams, team) } : {}),
    id: id(o.id), players: pair(o.players, id), wins: pair(o.wins, (n) => int(n, 0, 99)), frame: int(o.frame, 1, 999), game: game(o.game),
    shotNo: int(o.shotNo, 0, 1e6), lastShot: opt(o.lastShot, last), deadline: opt(o.deadline, num), pausedAt: opt(o.pausedAt, num),
    stalemate: pair(o.stalemate, bool), extension: pair(o.extension, bool),
    stats: or(o.stats, [noStats(), noStats()] as [Stats, Stats], (s) => pair(s, stats)), turnAt: or(o.turnAt, 0, num),
  };
};

const person = (v: unknown): Member => {
  const o = obj(v);
  const m: Member = { id: id(o.id), nick: str(o.nick, 18), hue: num(o.hue, 0, 360), joined: num(o.joined), online: bool(o.online), lostAt: opt(o.lostAt, num) };
  if (o.bot !== undefined && o.bot !== null) m.bot = one(o.bot, LEVELS);
  if (o.auto !== undefined) m.auto = opt(o.auto, (l) => one(l, LEVELS));
  if (o.cue !== undefined) { const cue = or(o.cue, null, (c) => one(c, CUE_LIST)); if (cue) m.cue = cue; }
  if (o.won !== undefined) m.won = num(o.won, 0, 1e6);
  if (o.played !== undefined) m.played = num(o.played, 0, 1e6);
  return m;
};

function config(v: unknown): Config {
  const o = obj(v), d = DEFAULT_CONFIG;
  return {
    format: or(o.format, d.format, (f) => one(f, FORMATS)), mode: one(o.mode, MODES), call: one(o.call, CALLS), raceTo: one(o.raceTo, [1, 2, 3, 5, 7]), clock: one(o.clock, [0, 30, 45, 60, 90]),
    guide: or(o.guide, d.guide, (g) => one(g, GUIDES)), breakRule: one(o.breakRule, ['winner', 'alternate'] as const),
    radio: one(o.radio, ['todos', 'anfitriao'] as const), botTalk: or(o.botTalk, d.botTalk, bool),
    cloth: or(o.cloth, d.cloth, (c) => one(c, CLOTH_LIST)), hall: or(o.hall, d.hall, (h) => one(h, HALL_LIST)),
  };
}

const track = (v: unknown): Track => {
  const o = obj(v);
  return { id: id(o.id), vid: vid(o.vid), title: str(o.title, 120), by: str(o.by, 18), dur: num(o.dur, 0, 86400), ...(o.from ? { from: id(o.from) } : {}) };
};
const radio = (v: unknown): Radio => {
  const o = obj(v);
  return { queue: arr(o.queue, 100, track), current: opt(o.current, track), startedAt: num(o.startedAt), pausedAt: opt(o.pausedAt, num) };
};
const chat = (v: unknown): Chat => {
  const o = obj(v);
  return { id: id(o.id), by: str(o.by, 60), nick: str(o.nick, 18), hue: num(o.hue, 0, 360), text: str(o.text, 240), at: num(o.at), ...(o.sys === true ? { sys: true } : {}) };
};
const result = (v: unknown): Result => {
  const o = obj(v);
  return { winner: opt(o.winner, id), loser: opt(o.loser, id), reason: str(o.reason, 24), at: num(o.at), wins: pair(o.wins, (n) => int(n, 0, 99)), players: pair(o.players, id), ...(o.winners !== undefined ? { winners: arr(o.winners, 2, id) } : {}) };
};
const cup = (v: unknown): Cup => {
  const o = obj(v);
  const people = arr(o.people, 8, (p) => { const q = obj(p); return { id: id(q.id), nick: str(q.nick, 18), hue: num(q.hue, 0, 360), ...(q.bot ? { bot: one(q.bot, LEVELS) } : {}) }; });
  const n = people.length;
  if (n !== 4 && n !== 8) throw new Bad('chave');
  const rounds = arr(o.rounds, 4, (r) => arr(r, 8, (k) => opt(k, (q) => int(q, 0, n - 1))));
  if (rounds.length !== Math.log2(n) + 1 || rounds.some((r, k) => r.length !== n / 2 ** k)) throw new Bad('chave');
  return { people, rounds };
};

const attempt = <T,>(fn: () => T): T | null => { try { return fn(); } catch { return null; } };

export const cleanState = (v: unknown, code: string): RoomState | null => attempt(() => {
  const o = obj(v);
  if (o.code !== code) throw new Bad('outra sala');
  const s: RoomState = {
    code, epoch: int(o.epoch, 0, 1e9), rev: int(o.rev, 0, 1e12), host: id(o.host), config: config(o.config), members: arr(o.members, 24, person),
    seats: pair(o.seats, (q) => opt(q, id)), mates: o.mates === undefined ? [null, null] : pair(o.mates, (q) => opt(q, id)), cup: opt(o.cup, cup), queue: arr(o.queue, 24, id), phase: one(o.phase, ['lobby', 'playing', 'frameEnd', 'result'] as const),
    match: opt(o.match, match), result: opt(o.result, result), nextAt: opt(o.nextAt, num), rematch: arr(o.rematch, 4, id), radio: radio(o.radio),
    chat: arr(o.chat, 60, chat), seq: int(o.seq, 0, 1e12), banned: or(o.banned, [], (b) => arr(b, 50, id)),
  };
  if (new Set(s.members.map((m) => m.id)).size !== s.members.length) throw new Bad('pessoa repetida');
  if ((s.phase === 'playing' || s.phase === 'frameEnd') && !s.match) throw new Bad('sem partida');
  // Quem tem a vez precisa ser do próprio lado.
  if (s.match?.teams?.some((t, k) => !t.length || !t.includes(s.match!.players[k]))) throw new Bad('dupla');
  if (s.phase === 'result' && !s.result) throw new Bad('sem resultado');
  return s;
});

function radioOp(v: unknown): RadioOp {
  const o = obj(v);
  switch (o.o) {
    case 'add': return { o: 'add', vid: vid(o.vid), title: str(o.title ?? '', 200), ...(o.now === true ? { now: true } : {}) };
    case 'play': case 'remove': case 'skip': case 'ended': return { o: o.o, id: id(o.id) };
    case 'move': return { o: 'move', id: id(o.id), to: int(o.to, -1, 1000) };
    case 'pause': return { o: 'pause', on: bool(o.on) };
    case 'seek': return { o: 'seek', id: id(o.id), pos: num(o.pos, 0, 86400) };
    case 'info': return { o: 'info', id: id(o.id), title: str(o.title ?? '', 200), dur: num(o.dur, 0, 1e7) };
    case 'error': return { o: 'error', id: id(o.id), code: num(o.code) };
    default: throw new Bad('rádio');
  }
}

export const cleanIntent = (v: unknown): Intent | null => attempt((): Intent => {
  const o = obj(v);
  switch (o.t) {
    case 'join': {
      const cue = or(o.cue, null, (c) => one(c, CUE_LIST));
      return { t: 'join', nick: str(o.nick, 60), hue: num(o.hue, -360, 720), ...(cue ? { cue } : {}) };
    }
    case 'leave': case 'stand': case 'start': case 'endcup': case 'concede': case 'extend': case 'rematch': case 'claim': return { t: o.t };
    case 'sit': return { t: 'sit', seat: side(o.seat), ...(o.mate === true ? { mate: true } : {}) };
    case 'queue': case 'stalemate': return { t: o.t, on: bool(o.on) };
    case 'bot': return { t: 'bot', seat: side(o.seat), level: opt(o.level, (l) => one(l, LEVELS)), ...(o.mate === true ? { mate: true } : {}) };
    case 'config': {
      const p = obj(o.patch), out: Partial<Config> = {};
      if (p.format !== undefined) out.format = one(p.format, FORMATS);
      if (p.mode !== undefined) out.mode = one(p.mode, MODES);
      if (p.call !== undefined) out.call = one(p.call, CALLS);
      if (p.raceTo !== undefined) out.raceTo = num(p.raceTo);
      if (p.clock !== undefined) out.clock = num(p.clock);
      if (p.guide !== undefined) out.guide = one(p.guide, GUIDES);
      if (p.breakRule !== undefined) out.breakRule = one(p.breakRule, ['winner', 'alternate'] as const);
      if (p.radio !== undefined) out.radio = one(p.radio, ['todos', 'anfitriao'] as const);
      if (p.botTalk !== undefined) out.botTalk = bool(p.botTalk);
      if (p.cloth !== undefined) out.cloth = one(p.cloth, CLOTH_LIST);
      if (p.hall !== undefined) out.hall = one(p.hall, HALL_LIST);
      return { t: 'config', patch: out };
    }
    case 'shot': return { t: 'shot', match: id(o.match), no: int(o.no, 0, 1e6), input: input(o.input) };
    case 'option': return { t: 'option', match: id(o.match), no: int(o.no, 0, 1e6), opt: one(o.opt, [...OPTIONS, 'pass'] as const) };
    case 'sub': return { t: 'sub', level: one(o.level, LEVELS) };
    case 'chat': return { t: 'chat', text: str(o.text, 400) };
    case 'kick': case 'host': return { t: o.t, id: id(o.id) };
    case 'radio': return { t: 'radio', op: radioOp(o.op) };
    default: throw new Bad('pedido');
  }
});

export const cleanAim = (v: unknown): Aim | null => attempt(() => {
  const o = obj(v);
  const a: Aim = {
    no: int(o.no, 0, 1e6), dx: num(o.dx, -1.01, 1.01), dy: num(o.dy, -1.01, 1.01), a: num(o.a, -1, 1), b: num(o.b, -1, 1), el: num(o.el, 0, 1.6), pw: num(o.pw, 0, 1.01),
    cue: opt(o.cue, (c) => pair(c, (n) => num(n, -4, 4))), pk: opt(o.pk, (p) => int(p, 0, 5)),
  };
  if (Math.abs(a.dx * a.dx + a.dy * a.dy - 1) > 0.02) throw new Bad('mira');
  return a;
});
