/**
 * Estado replicado da sala. Um dos pares é o anfitrião: só ele aplica intenções e
 * distribui o estado inteiro. Qualquer outro tem a cópia completa e pode assumir.
 */
import { applyOption, applyShot, applyTimeout, checkShot, endGame, newGame, other, type CallMode, type GameState, type Mode, type Option, type ShotInput, type Side } from '../rules';
import type { BallPos } from '../physics/sim';
import { CLOTH_LIST, CUE_LIST, HALL_LIST, type Cloth, type Hall, type PlayerCue } from '../render/look';

export type BotLevel = 'iniciante' | 'boteco' | 'clube' | 'profissional' | 'baianinho';
/** Quanto as linhas de mira mostram: tudo, só até o contato, ou nada. */
export type Guide = 'completa' | 'parcial' | 'desligada';

export interface Member {
  id: string;
  nick: string;
  hue: number;
  joined: number;
  online: boolean;
  /** Quando caiu (relógio da sala). */
  lostAt: number | null;
  bot?: BotLevel;
  /** Taco escolhido. */
  cue?: PlayerCue;
  /** Bot jogando no lugar de alguém que caiu. */
  auto?: BotLevel | null;
  /** Partidas vencidas e disputadas nesta mesa. */
  won?: number;
  played?: number;
}

export interface Config {
  mode: Mode;
  call: CallMode;
  raceTo: number;
  clock: number;
  guide: Guide;
  breakRule: 'winner' | 'alternate';
  radio: 'todos' | 'anfitriao';
  /** O bot participa da conversa. */
  botTalk: boolean;
  /** Aparência da mesa e do lugar, igual para todos. */
  cloth: Cloth;
  hall: Hall;
}

export interface LastShot { no: number; by: Side; before: BallPos[]; input: ShotInput; at: number; dur: number }

/** Números da partida atual, por jogador. */
export interface Stats { shots: number; potted: number; fouls: number; run: number; best: number; time: number }
const noStats = (): Stats => ({ shots: 0, potted: 0, fouls: 0, run: 0, best: 0, time: 0 });

export interface Match {
  id: string;
  players: [string, string];
  wins: [number, number];
  frame: number;
  game: GameState;
  shotNo: number;
  lastShot: LastShot | null;
  /** Fim do tempo da tacada; null = sem relógio. */
  deadline: number | null;
  pausedAt: number | null;
  stalemate: [boolean, boolean];
  extension: [boolean, boolean];
  stats: [Stats, Stats];
  /** Desde quando a vez atual está valendo, para o tempo médio. */
  turnAt: number;
}

export interface Result { winner: string | null; loser: string | null; reason: string; at: number; wins: [number, number]; players: [string, string] }

export interface Track { id: string; vid: string; title: string; by: string; from?: string; dur: number }
export interface Radio {
  queue: Track[];
  current: Track | null;
  /** Relógio da sala no instante zero da faixa. */
  startedAt: number;
  pausedAt: number | null;
}

export interface Chat { id: string; by: string; nick: string; hue: number; text: string; at: number; sys?: boolean }

export interface RoomState {
  code: string;
  epoch: number;
  rev: number;
  host: string;
  config: Config;
  members: Member[];
  seats: [string | null, string | null];
  queue: string[];
  phase: 'lobby' | 'playing' | 'frameEnd' | 'result';
  match: Match | null;
  result: Result | null;
  /** Próxima ação automática (novo frame, próximo desafiante). */
  nextAt: number | null;
  rematch: string[];
  radio: Radio;
  chat: Chat[];
  seq: number;
  /** Removidos pelo anfitrião: não voltam com a mesma identidade. */
  banned: string[];
}

export type Intent =
  | { t: 'join'; nick: string; hue: number; cue?: PlayerCue }
  | { t: 'leave' }
  | { t: 'sit'; seat: Side }
  | { t: 'stand' }
  | { t: 'queue'; on: boolean }
  | { t: 'bot'; seat: Side; level: BotLevel | null }
  | { t: 'config'; patch: Partial<Config> }
  | { t: 'start' }
  | { t: 'shot'; match: string; no: number; input: ShotInput }
  | { t: 'option'; match: string; no: number; opt: Option | 'pass' }
  | { t: 'concede' }
  | { t: 'stalemate'; on: boolean }
  | { t: 'extend' }
  | { t: 'rematch' }
  | { t: 'claim' }
  | { t: 'sub'; level: BotLevel }
  | { t: 'chat'; text: string }
  | { t: 'kick'; id: string }
  | { t: 'host'; id: string }
  | { t: 'radio'; op: RadioOp };

export type RadioOp =
  | { o: 'add'; vid: string; title: string; now?: boolean }
  | { o: 'play'; id: string }
  | { o: 'remove'; id: string }
  | { o: 'move'; id: string; to: number }
  | { o: 'skip'; id: string }
  | { o: 'pause'; on: boolean }
  | { o: 'seek'; id: string; pos: number }
  | { o: 'info'; id: string; title: string; dur: number }
  | { o: 'ended'; id: string }
  | { o: 'error'; id: string; code: number };

export const DEFAULT_CONFIG: Config = { mode: 'bola8', call: 'final', raceTo: 1, clock: 60, guide: 'parcial', breakRule: 'alternate', radio: 'todos', botTalk: true, cloth: 'verde', hall: 'boteco' };
export const CLAIM_AFTER = 45_000;
export const AUTO_WO = 180_000;
export const FRAME_PAUSE = 8_000;
export const NEXT_CHALLENGER = 12_000;
const DECISION_TIME = 30_000;
const GONE_AFTER = 90_000;
const MAX_QUEUE = 100;
const MAX_PER_USER = 40;

export function newRoom(code: string, host: string, now: number): RoomState {
  void now;
  return {
    code, epoch: 1, rev: 1, host, config: { ...DEFAULT_CONFIG }, members: [], seats: [null, null], queue: [], phase: 'lobby',
    match: null, result: null, nextAt: null, rematch: [], radio: { queue: [], current: null, startedAt: 0, pausedAt: null }, chat: [], seq: 1, banned: [],
  };
}

export const member = (s: RoomState, id: string | null) => (id ? s.members.find((m) => m.id === id) : undefined);
export const sideOf = (s: RoomState, id: string): Side | null => {
  const p = s.match?.players;
  return p?.[0] === id ? 0 : p?.[1] === id ? 1 : null;
};
const uid = (s: RoomState) => `${s.epoch}.${s.seq++}`;

/** Quem de fato joga por um lado: o bot do assento ou o substituto. */
export const autoLevel = (m: Member | undefined): BotLevel | null => m?.bot ?? m?.auto ?? null;

function say(s: RoomState, text: string, now: number) {
  s.chat.push({ id: uid(s), by: '', nick: '', hue: 0, text, at: now, sys: true });
  if (s.chat.length > 60) s.chat.splice(0, s.chat.length - 60);
}

const clean = (t: unknown, max: number) => String(t ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function resetClock(s: RoomState, from: number) {
  const m = s.match;
  if (!m) return;
  const g = m.game;
  if (g.phase === 'over') { m.deadline = null; return; }
  const c = s.config.clock * 1000;
  m.deadline = c ? from + (g.pending ? Math.max(DECISION_TIME, c) : g.phase === 'break' ? c + 15000 : c) : null;
}

function startMatch(s: RoomState, now: number, seed: number, keepId?: string) {
  const [a, b] = s.seats;
  if (!a || !b) return;
  // Sorteio da primeira saída; vindo da fila, quem ficou na mesa dá a saída.
  const breaker: Side = keepId ? (a === keepId ? 0 : 1) : seed & 1 ? 1 : 0;
  s.match = {
    id: uid(s) + '-' + (seed >>> 0).toString(36), players: [a, b], wins: [0, 0], frame: 1,
    game: newGame(s.config.mode, s.config.call, breaker, seed >>> 0), shotNo: 0, lastShot: null, deadline: null, pausedAt: null,
    stalemate: [false, false], extension: [false, false], stats: [noStats(), noStats()], turnAt: now + 1500,
  };
  s.phase = 'playing';
  s.result = null;
  s.nextAt = null;
  s.rematch = [];
  s.queue = s.queue.filter((q) => q !== a && q !== b);
  resetClock(s, now + 1500);
}

function finishMatch(s: RoomState, winner: Side | null, reason: string, now: number, delay = 0) {
  const m = s.match;
  if (!m) return;
  const w = winner === null ? null : m.players[winner];
  const l = winner === null ? null : m.players[other(winner)];
  s.result = { winner: w, loser: l, reason, at: now + delay, wins: [...m.wins], players: [...m.players] };
  s.phase = 'result';
  m.deadline = null;
  m.pausedAt = null;
  s.rematch = [];
  s.nextAt = null;
  if (w) for (const id of m.players) {
    const q = member(s, id);
    if (!q) continue;
    q.played = (q.played ?? 0) + 1;
    if (id === w) q.won = (q.won ?? 0) + 1;
  }
  if (w) say(s, `${member(s, w)?.nick ?? '?'} venceu ${member(s, l)?.nick ?? '?'}`, now + delay);
  scheduleNext(s, now + delay);
}

function nextInQueue(s: RoomState): string | null {
  return s.queue.find((id) => member(s, id)?.online) ?? null;
}

function scheduleNext(s: RoomState, now: number) {
  if (s.phase === 'result') s.nextAt = nextInQueue(s) ? now + NEXT_CHALLENGER : null;
}

/** Linha de fora: o vencedor fica, o perdedor vai para o fim da fila. */
function rotate(s: RoomState, now: number, seed: number) {
  const challenger = nextInQueue(s);
  if (!challenger || !s.result) return;
  const { winner, loser } = s.result;
  s.queue = s.queue.filter((q) => q !== challenger);
  const keep = winner && member(s, winner) ? winner : null;
  const li = loser && s.seats[1] === loser ? 1 : loser && s.seats[0] === loser ? 0 : s.seats[0] === keep ? 1 : 0;
  const lm = member(s, loser);
  if (lm?.bot) s.members = s.members.filter((m) => m.id !== lm.id);
  else if (lm?.online) s.queue.push(lm.id);
  s.seats[li] = challenger;
  if (!keep) s.seats[1 - li] = null;
  say(s, `${member(s, challenger)?.nick} entrou na mesa`, now);
  if (s.seats[0] && s.seats[1]) startMatch(s, now, seed, keep ?? undefined);
  else { s.phase = 'lobby'; s.match = null; s.result = null; s.nextAt = null; }
}

function afterGame(s: RoomState, now: number, dur: number) {
  const m = s.match!;
  const g = m.game;
  if (g.phase !== 'over' || g.winner === null) return;
  m.wins[g.winner]++;
  if (m.wins[g.winner] >= s.config.raceTo) finishMatch(s, g.winner, g.reason ?? 'final', now, dur);
  else {
    s.phase = 'frameEnd';
    s.nextAt = now + dur + FRAME_PAUSE;
    m.deadline = null;
  }
}

function nextFrame(s: RoomState, now: number, seed: number) {
  const m = s.match!;
  const breaker = s.config.breakRule === 'winner' ? m.game.winner! : other(m.game.breaker);
  m.frame++;
  m.game = newGame(s.config.mode, s.config.call, breaker, seed >>> 0);
  m.shotNo++;
  m.lastShot = null;
  m.stalemate = [false, false];
  m.extension = [false, false];
  m.turnAt = now + 1000;
  s.phase = 'playing';
  s.nextAt = null;
  resetClock(s, now + 1000);
}

function removeMember(s: RoomState, id: string, now: number, why: string) {
  const m = member(s, id);
  if (!m) return;
  const side = sideOf(s, id);
  if (side !== null && (s.phase === 'playing' || s.phase === 'frameEnd')) {
    if (s.phase === 'playing') s.match!.game = endGame(s.match!.game, other(side), 'walkover');
    finishMatch(s, other(side), 'walkover', now);
  }
  s.members = s.members.filter((q) => q.id !== id);
  s.queue = s.queue.filter((q) => q !== id);
  s.rematch = s.rematch.filter((q) => q !== id);
  for (const k of [0, 1] as Side[]) if (s.seats[k] === id) s.seats[k] = null;
  if (!m.bot) say(s, `${m.nick} ${why}`, now);
  if (s.phase === 'result') scheduleNext(s, now);
}

/** Aplica uma intenção no rascunho. Devolve mensagem de erro ou null. */
export function reduce(s: RoomState, from: string, i: Intent, now: number, rand: () => number): string | null {
  const me = member(s, from);
  if (!me && i.t !== 'join') return 'você não está na sala';
  const seed = () => Math.floor(rand() * 4294967296);
  const m = s.match;
  const side = sideOf(s, from);

  switch (i.t) {
    case 'join': {
      const nick = clean(i.nick, 18) || 'Sem nome';
      const hue = Number.isFinite(i.hue) ? Math.abs(Math.round(i.hue)) % 360 : 0;
      const cue = i.cue && CUE_LIST.includes(i.cue) ? { cue: i.cue } : {};
      if (me) {
        me.nick = nick;
        me.hue = hue;
        Object.assign(me, cue);
        if (!me.online) { me.online = true; me.lostAt = null; me.auto = null; say(s, `${nick} voltou`, now); }
        return null;
      }
      if (s.banned.includes(from)) return 'o anfitrião removeu você desta mesa';
      if (s.members.filter((q) => !q.bot).length >= 16) return 'sala cheia';
      s.members.push({ id: from, nick, hue, joined: now, online: true, lostAt: null, ...cue });
      if (s.phase === 'lobby') {
        const free = s.seats[0] === null ? 0 : s.seats[1] === null ? 1 : -1;
        if (free >= 0) s.seats[free as Side] = from;
      }
      say(s, `${nick} entrou`, now);
      return null;
    }
    case 'leave':
      removeMember(s, from, now, 'saiu');
      return null;
    case 'kick':
      if (from !== s.host || i.id === from) return 'só o anfitrião pode remover';
      if (!member(s, i.id)?.bot) s.banned = [...s.banned.filter((q) => q !== i.id), i.id].slice(-50);
      removeMember(s, i.id, now, 'foi removido');
      return null;
    case 'host': {
      const t = member(s, i.id);
      if (from !== s.host || !t || t.bot || !t.online) return 'não é possível transferir';
      s.host = i.id;
      s.epoch++;
      return null;
    }
    case 'sit': {
      if (s.phase !== 'lobby' && s.phase !== 'result') return 'partida em andamento';
      if (s.seats[i.seat] !== null) return 'lugar ocupado';
      const cur = s.seats.indexOf(from);
      if (cur >= 0) s.seats[cur as Side] = null;
      s.seats[i.seat] = from;
      s.queue = s.queue.filter((q) => q !== from);
      if (s.phase === 'result') { s.phase = 'lobby'; s.match = null; s.result = null; s.nextAt = null; }
      return null;
    }
    case 'stand': {
      const k = s.seats.indexOf(from);
      if (k < 0) return null;
      if (s.phase === 'playing' || s.phase === 'frameEnd') return 'desista da partida para levantar';
      s.seats[k as Side] = null;
      if (s.phase === 'result') { s.phase = 'lobby'; s.match = null; s.result = null; s.nextAt = null; }
      return null;
    }
    case 'queue':
      s.queue = s.queue.filter((q) => q !== from);
      if (i.on) {
        if (s.seats.includes(from) && s.phase !== 'result') return 'você já está na mesa';
        const free = s.phase === 'lobby' ? s.seats.indexOf(null) : -1;
        if (free >= 0) s.seats[free as Side] = from;
        else s.queue.push(from);
      }
      if (s.phase === 'result') {
        if (!nextInQueue(s)) s.nextAt = null;
        else s.nextAt ??= now + NEXT_CHALLENGER;
      }
      return null;
    case 'bot': {
      if (from !== s.host && !s.seats.includes(from)) return 'só quem está na mesa pode chamar o bot';
      if (s.phase === 'playing' || s.phase === 'frameEnd') return 'partida em andamento';
      const cur = member(s, s.seats[i.seat]);
      if (cur && !cur.bot) return 'lugar ocupado';
      if (cur) { s.members = s.members.filter((q) => q.id !== cur.id); s.seats[i.seat] = null; }
      if (i.level) {
        const who: Record<BotLevel, [string, number]> = { iniciante: ['Seu Zé', 95], boteco: ['Dona Cida', 330], clube: ['Rui Clube', 160], profissional: ['A Máquina', 210], baianinho: ['Baianinho', 42] };
        if (!Object.hasOwn(who, i.level)) return 'nível inválido';
        const id = 'bot:' + uid(s);
        s.members.push({ id, nick: who[i.level][0], hue: who[i.level][1], joined: now, online: true, lostAt: null, bot: i.level });
        s.seats[i.seat] = id;
      }
      if (s.phase === 'result') { s.phase = 'lobby'; s.match = null; s.result = null; s.nextAt = null; }
      return null;
    }
    case 'config': {
      if (from !== s.host) return 'só o anfitrião muda as regras';
      const p = i.patch;
      const locked = s.phase === 'playing' || s.phase === 'frameEnd';
      const c = { ...s.config };
      if (typeof p.botTalk === 'boolean') c.botTalk = p.botTalk;
      if (p.radio === 'todos' || p.radio === 'anfitriao') c.radio = p.radio;
      if (p.guide && ['completa', 'parcial', 'desligada'].includes(p.guide) && !locked) c.guide = p.guide;
      if (!locked) {
        if (p.mode && ['bola8', 'bola9', 'parimpar', 'brasileira'].includes(p.mode)) c.mode = p.mode;
        if (p.call && ['livre', 'final', 'todas'].includes(p.call)) c.call = p.call;
        if (p.raceTo && [1, 2, 3, 5, 7].includes(p.raceTo)) c.raceTo = p.raceTo;
        if (p.clock !== undefined && [0, 30, 45, 60, 90].includes(p.clock)) c.clock = p.clock;
        if (p.cloth && CLOTH_LIST.includes(p.cloth)) c.cloth = p.cloth;
        if (p.hall && HALL_LIST.includes(p.hall)) c.hall = p.hall;
        if (p.breakRule === 'winner' || p.breakRule === 'alternate') c.breakRule = p.breakRule;
      }
      s.config = c;
      return null;
    }
    case 'start':
      if (s.phase !== 'lobby') return 'já começou';
      if (!s.seats.includes(from) && from !== s.host) return 'só quem está na mesa pode começar';
      if (!s.seats[0] || !s.seats[1]) return 'falta um jogador';
      if (s.seats.some((q) => !member(s, q)?.online)) return 'um jogador está sem conexão';
      startMatch(s, now, seed());
      return null;
    case 'shot': {
      if (!m || s.phase !== 'playing' || i.match !== m.id || i.no !== m.shotNo + 1) return 'tacada fora de hora';
      if (side === null) return 'você está assistindo';
      return playShot(s, side, i.input, now);
    }
    case 'option': {
      if (!m || s.phase !== 'playing' || i.match !== m.id || i.no !== m.shotNo) return 'decisão fora de hora';
      if (side === null) return 'você está assistindo';
      const g = applyOption(m.game, side, i.opt);
      if (!g) return 'opção indisponível';
      m.game = g;
      m.shotNo++;
      m.lastShot = null;
      m.turnAt = now;
      resetClock(s, now);
      return null;
    }
    case 'concede':
      if (!m || side === null || (s.phase !== 'playing' && s.phase !== 'frameEnd')) return 'nada para desistir';
      if (s.phase === 'playing') m.game = endGame(m.game, other(side), 'concede');
      m.wins[other(side)] = s.config.raceTo;
      finishMatch(s, other(side), 'concede', now);
      return null;
    case 'stalemate':
      if (!m || side === null || s.phase !== 'playing') return 'indisponível';
      if (!i.on) {
        // Retirar a própria proposta ou recusar a do outro encerra o assunto.
        const refused = m.stalemate[other(side)];
        if (refused || m.stalemate[side]) say(s, refused ? `${me!.nick} recusou o impasse` : `${me!.nick} retirou o impasse`, now);
        m.stalemate = [false, false];
        return null;
      }
      if (m.stalemate[side]) return null;
      m.stalemate[side] = true;
      if (!m.stalemate[other(side)]) say(s, `${me!.nick} propôs impasse`, now);
      if (autoLevel(member(s, m.players[other(side)]))) m.stalemate[other(side)] = true;
      if (m.stalemate[0] && m.stalemate[1]) {
        // Impasse: quem deu a saída repete.
        m.game = newGame(m.game.mode, m.game.call, m.game.breaker, seed());
        m.shotNo++;
        m.lastShot = null;
        m.stalemate = [false, false];
        m.stats = [noStats(), noStats()];
        m.turnAt = now + 1000;
        say(s, 'Impasse aceito: a mesa foi remontada', now);
        resetClock(s, now + 1000);
      }
      return null;
    case 'extend':
      if (!m || side === null || m.deadline === null || m.game.turn !== side || m.extension[side]) return 'extensão indisponível';
      m.extension[side] = true;
      m.deadline += 30000;
      return null;
    case 'rematch': {
      if (s.phase !== 'result' || !s.seats.includes(from)) return 'indisponível';
      if (nextInQueue(s)) return 'há gente na fila: o próximo desafiante entra';
      if (!s.rematch.includes(from)) s.rematch.push(from);
      const ready = s.seats.every((q) => q && (s.rematch.includes(q) || member(s, q)?.bot));
      if (ready) startMatch(s, now, seed());
      return null;
    }
    case 'claim': {
      if (!m || side === null || (s.phase !== 'playing' && s.phase !== 'frameEnd')) return 'indisponível';
      const o = member(s, m.players[other(side)]);
      if (o?.online || (o?.lostAt && now - o.lostAt < CLAIM_AFTER)) return 'espere mais um pouco';
      walkover(s, side, now);
      return null;
    }
    case 'sub': {
      if (!m || side === null) return 'indisponível';
      const o = member(s, m.players[other(side)]);
      if (!o || o.online || o.bot) return 'o adversário está na mesa';
      o.auto = i.level;
      say(s, `Um bot joga no lugar de ${o.nick} até a volta`, now);
      unpause(s, now);
      return null;
    }
    case 'chat': {
      const text = clean(i.text, 240);
      if (!text) return null;
      if (!me!.bot && s.chat.filter((q) => q.by === from && !q.sys && now - q.at < 8000).length >= 6) return 'calma: espere um pouco para mandar outra mensagem';
      s.chat.push({ id: uid(s), by: from, nick: me!.nick, hue: me!.hue, text, at: now });
      if (s.chat.length > 60) s.chat.splice(0, s.chat.length - 60);
      return null;
    }
    case 'radio':
      return radio(s, from, i.op, now);
  }
}

export function playShot(s: RoomState, side: Side, input: ShotInput, now: number): string | null {
  const m = s.match!;
  if (m.pausedAt !== null) return 'partida pausada';
  if (m.lastShot && now < m.lastShot.at + m.lastShot.dur - 700) return 'as bolas ainda estão rolando';
  const err = checkShot(m.game, side, input);
  if (err) return err;
  const out = applyShot(m.game, input);
  const st = m.stats[side], last = out.state.last;
  st.shots++;
  st.time += Math.max(0, now - m.turnAt);
  if (last?.fouls.length && !last.repeated) st.fouls++;
  // Conta o que valeu: bola caída em falta ou reposta não entra.
  const good = last && !last.fouls.length && !last.repeated ? last.potted.filter((q) => q.id !== 0).length : 0;
  st.potted += good;
  st.run = good ? st.run + good : 0;
  st.best = Math.max(st.best, st.run);
  const dur = out.sim.duration * 1000;
  m.game = out.state;
  m.shotNo++;
  m.lastShot = { no: m.shotNo, by: side, before: out.before, input, at: now, dur };
  m.stalemate = [false, false];
  m.turnAt = now + dur;
  resetClock(s, now + dur);
  afterGame(s, now, dur + 900);
  return null;
}

function walkover(s: RoomState, winner: Side, now: number) {
  const m = s.match!;
  if (s.phase === 'playing') m.game = endGame(m.game, winner, 'walkover');
  m.wins[winner] = s.config.raceTo;
  finishMatch(s, winner, 'walkover', now);
}

function unpause(s: RoomState, now: number) {
  const m = s.match;
  if (!m || m.pausedAt === null) return;
  if (m.deadline !== null) m.deadline += now - m.pausedAt;
  m.turnAt += now - m.pausedAt;
  m.pausedAt = null;
}

function radio(s: RoomState, from: string, op: RadioOp, now: number): string | null {
  const r = s.radio;
  const report = op.o === 'info' || op.o === 'ended' || op.o === 'error';
  // Mesmo com a fila travada, cada um pode desistir do próprio pedido.
  const mine = op.o === 'remove' && r.queue.some((q) => q.id === op.id && q.from === from);
  if (!report && op.o !== 'add' && !mine && s.config.radio === 'anfitriao' && from !== s.host) return 'só o anfitrião controla a rádio';
  const next = () => {
    r.current = r.queue.shift() ?? null;
    r.startedAt = now + 800;
    r.pausedAt = null;
  };
  switch (op.o) {
    case 'add': {
      if (!/^[\w-]{11}$/.test(op.vid)) return 'link inválido';
      if (r.queue.length >= MAX_QUEUE) return 'fila cheia';
      const by = member(s, from)?.nick ?? '';
      if (r.queue.filter((q) => q.from === from).length >= MAX_PER_USER) return `você já tem ${MAX_PER_USER} músicas na fila`;
      const t: Track = { id: uid(s), vid: op.vid, title: clean(op.title, 120), by, from, dur: 0 };
      if (op.now && (s.config.radio === 'todos' || from === s.host)) { r.queue.unshift(t); next(); } else r.queue.push(t);
      if (!r.current) next();
      return null;
    }
    case 'play': {
      const k = r.queue.findIndex((q) => q.id === op.id);
      if (k < 0) return null;
      r.queue.unshift(...r.queue.splice(k, 1));
      next();
      return null;
    }
    case 'remove':
      r.queue = r.queue.filter((q) => q.id !== op.id);
      return null;
    case 'move': {
      const k = r.queue.findIndex((q) => q.id === op.id);
      if (k < 0) return null;
      const [t] = r.queue.splice(k, 1);
      r.queue.splice(Math.max(0, Math.min(r.queue.length, Math.round(op.to) || 0)), 0, t);
      return null;
    }
    case 'skip':
      if (r.current?.id === op.id) next();
      return null;
    case 'ended':
      // Só acaba quem chegou ao fim: um aviso falso não pode pular a música.
      if (r.current?.id === op.id && (from === s.host || (r.current.dur > 0 && (r.pausedAt ?? now) - r.startedAt > r.current.dur * 1000 - 6000))) next();
      return null;
    case 'error':
      if (r.current?.id === op.id && (s.config.radio === 'todos' || from === s.host || r.current.from === from)) {
        say(s, `Vídeo indisponível fora do YouTube, pulando: ${r.current.title || r.current.vid}`, now);
        next();
      }
      return null;
    case 'pause':
      if (!r.current) return null;
      if (op.on) r.pausedAt ??= now;
      else if (r.pausedAt !== null) { r.startedAt += now - r.pausedAt; r.pausedAt = null; }
      return null;
    case 'seek':
      if (r.current?.id !== op.id || !Number.isFinite(op.pos)) return null;
      r.startedAt = (r.pausedAt ?? now) - Math.max(0, Math.min(op.pos, r.current.dur || 86400)) * 1000;
      return null;
    case 'info': {
      const t = r.current?.id === op.id ? r.current : r.queue.find((q) => q.id === op.id);
      if (t) {
        if (!t.title) t.title = clean(op.title, 120);
        if (!t.dur && op.dur > 0 && op.dur < 86400) t.dur = op.dur;
      }
      return null;
    }
  }
}

/** Presença: `online` é o conjunto de jogadores com algum par vivo. Devolve se mudou. */
export function presence(s: RoomState, online: Set<string>, now: number): boolean {
  let changed = false;
  for (const m of s.members) {
    if (m.bot) continue;
    const on = online.has(m.id);
    if (on === m.online) continue;
    changed = true;
    m.online = on;
    if (on) {
      m.lostAt = null;
      m.auto = null;
      say(s, `${m.nick} voltou`, now);
    } else {
      m.lostAt = now;
      say(s, `${m.nick} perdeu a conexão`, now);
    }
  }
  if (changed && s.phase === 'result') scheduleNext(s, now);
  return changed;
}

/** Passagem do tempo no anfitrião. Devolve se mudou. */
export function tick(s: RoomState, now: number, rand: () => number): boolean {
  let changed = false;
  const m = s.match;
  const seed = Math.floor(rand() * 4294967296);
  const gone = s.members.filter((q) => !q.bot && !q.online && q.lostAt !== null);

  if (m && (s.phase === 'playing' || s.phase === 'frameEnd')) {
    const missing = m.players.filter((p) => { const q = member(s, p); return !q || (!q.online && !q.auto); });
    if (missing.length && m.pausedAt === null) { m.pausedAt = now; changed = true; }
    else if (!missing.length && m.pausedAt !== null) { unpause(s, now); changed = true; }
    if (m.pausedAt !== null) {
      const over = missing.filter((p) => { const q = member(s, p); return !q || (q.lostAt !== null && now - q.lostAt > AUTO_WO); });
      if (over.length === 2) { finishMatch(s, null, 'abandoned', now); return true; }
      if (over.length === 1 && missing.length === 1) { walkover(s, m.players[0] === over[0] ? 1 : 0, now); return true; }
    }
  }
  if (m && s.phase === 'playing' && m.pausedAt === null && m.deadline !== null && now > m.deadline + 1200) {
    const late = m.game.pending ? null : m.game.turn;
    if (late !== null) { m.stats[late].fouls++; m.stats[late].run = 0; }
    m.game = applyTimeout(m.game);
    m.turnAt = now;
    m.shotNo++;
    m.lastShot = null;
    resetClock(s, now);
    afterGame(s, now, 1500);
    changed = true;
  }
  if (s.phase === 'frameEnd' && s.nextAt !== null && now >= s.nextAt && m?.pausedAt === null) { nextFrame(s, now, seed); changed = true; }
  if (s.phase === 'result' && s.nextAt !== null && now >= s.nextAt) {
    if (nextInQueue(s)) rotate(s, now, seed);
    else s.nextAt = null;
    changed = true;
  }
  const playing = s.phase === 'playing' || s.phase === 'frameEnd';
  for (const q of gone) {
    if (now - q.lostAt! < GONE_AFTER) continue;
    if (playing && sideOf(s, q.id) !== null) continue;
    removeMember(s, q.id, now, 'saiu por falta de conexão');
    changed = true;
  }
  const r = s.radio;
  if (r.current && r.current.dur > 0 && r.pausedAt === null && now - r.startedAt > r.current.dur * 1000 + 4000) {
    radio(s, s.host, { o: 'ended', id: r.current.id }, now);
    changed = true;
  }
  return changed;
}

/** Qual das duas cópias vale depois de uma queda: a que tem a partida mais adiantada. */
export function newer(a: RoomState, b: RoomState): boolean {
  if (a.match && b.match && a.match.id === b.match.id && a.match.shotNo !== b.match.shotNo && a.epoch !== b.epoch) return a.match.shotNo > b.match.shotNo;
  if (a.epoch !== b.epoch) return a.epoch > b.epoch;
  if (a.host !== b.host) return a.host < b.host;
  return a.rev > b.rev;
}

/** Ordem de sucessão quando o anfitrião some. */
export function successors(s: RoomState): string[] {
  return s.members.filter((m) => !m.bot && m.id !== s.host).sort((a, b) => a.joined - b.joined || (a.id < b.id ? -1 : 1)).map((m) => m.id);
}
