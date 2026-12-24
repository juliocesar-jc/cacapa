/**
 * Regras dos quatro jogos, como função pura: (estado, tacada) -> novo estado.
 *
 * Fontes: WPA Rules of Play 2025-09-15 (bola 8 e bola 9), CBBS "Regras da Sinuca" 2012
 * (sinuca brasileira) e regulamento municipal de "Par ou Ímpar". As poucas adaptações
 * necessárias para um jogo sem árbitro estão descritas no README.
 */
import { simulate, type BallPos, type Shot, type SimResult } from '../physics/sim';
import { sinucaSpots } from '../physics/table';
import {
  crossedHeadString, defaultCue, finalBall, geo, groupOf, jumpedOver, rackRows, readFacts, rng, seesBothSides,
  shuffle, spotNearPocket, spotOnLine, spotSinuca, validCue, type Facts,
} from './common';
import { minElevation, STEEPEST, topSpeed } from './cue';
import { other, tableOf, type CallMode, type EndReason, type Foul, type GameState, type Group, type Mode, type Option, type ShotInput, type ShotReport, type Side } from './types';

export * from './types';
export { validCue, defaultCue, groupOf, finalBall, geo, inHandArea } from './common';

export function newGame(mode: Mode, call: CallMode, breaker: Side, seed: number): GameState {
  const s: GameState = {
    mode, call, balls: [], turn: breaker, breaker, phase: 'break', inHand: 'head', pending: null, canPass: false,
    canPush: false, groups: [null, null], fouls: [0, 0], score: [0, 0], stage: 'start', run: 0, tie: false,
    potted: [], winner: null, reason: null, last: null, seed,
  };
  const r = rng(seed);
  if (mode === 'bola8') {
    const a = shuffle([1, 2, 3, 4, 5, 6, 7], r), b = shuffle([9, 10, 11, 12, 13, 14, 15], r);
    // Quinas de grupos diferentes; bola 8 no centro da terceira fileira.
    const corner = shuffle([a.pop()!, b.pop()!], r);
    const rest = shuffle([...a, ...b], r);
    const t = () => rest.pop()!;
    s.balls = rackRows(mode, [[t()], [t(), t()], [t(), 8, t()], [t(), t(), t(), t()], [corner[0], t(), t(), t(), corner[1]]], r);
  } else if (mode === 'parimpar') {
    const rest = shuffle([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], r);
    const t = () => rest.pop()!;
    s.balls = rackRows(mode, [[t()], [t(), t()], [t(), 1, t()], [t(), t(), t(), t()], [t(), t(), t(), t(), t()]], r);
    s.inHand = 'half';
  } else if (mode === 'bola9') {
    const rest = shuffle([2, 3, 4, 5, 6, 7, 8], r);
    const t = () => rest.pop()!;
    s.balls = rackRows(mode, [[1], [t(), t()], [t(), 9, t()], [t(), t()], [t()]], r);
    // WPA 2025: a 9 fica na marca; o losango inteiro recua duas fileiras.
    const nine = s.balls.find((b) => b.id === 9)!;
    const dx = geo(mode).footX - nine.x;
    for (const b of s.balls) b.x += dx;
  } else {
    s.balls = sinucaSpots(geo(mode)).map((p, id) => ({ id, ...p })).slice(1);
    s.inHand = 'D';
  }
  s.balls.unshift({ id: 0, ...defaultCue(s, s.inHand!) });
  return s;
}

const has = (s: GameState, id: number) => s.balls.some((b) => b.id === id);
export const remaining = (s: GameState, g: Group) => s.balls.filter((b) => groupOf(s.mode, b.id) === g).map((b) => b.id);
export const lowest = (s: GameState) => s.balls.reduce((m, b) => (b.id > 0 && b.id < m ? b.id : m), 99);

/** O jogador já limpou o próprio grupo e está na bola decisiva? */
export function onFinal(s: GameState, side: Side): boolean {
  const g = s.groups[side];
  return !!g && remaining(s, g).length === 0;
}

/** Bolas que a branca pode tocar primeiro. */
export function legalTargets(s: GameState): number[] {
  const ids = s.balls.filter((b) => b.id > 0).map((b) => b.id);
  if (s.mode === 'bola9') return [lowest(s)];
  if (s.mode === 'brasileira') {
    if (s.phase === 'break' || s.stage === 'mustVez') return [lowest(s)];
    return ids;
  }
  if (s.phase === 'break') return ids;
  const g = s.groups[s.turn], f = finalBall(s.mode);
  if (!g) return ids.filter((i) => i !== f);
  const mine = remaining(s, g);
  return mine.length ? mine : [f];
}

export function needsPocket(s: GameState): boolean {
  if (s.phase === 'break' || s.pending || s.phase === 'over') return false;
  if (s.mode !== 'bola8' && s.mode !== 'parimpar') return false;
  if (s.call === 'todas') return true;
  return s.call === 'final' && onFinal(s, s.turn);
}

/** Elevação máxima do taco: onde salto é proibido, a mesa não deixa pular. */
/** Onde pular bola é proibido, o taco só inclina além do limite se a tabela obrigar. */
export const maxElevation = (m: Mode, min = 0) => Math.max(m === 'parimpar' ? 0.35 : STEEPEST, min);
/** Menor inclinação do taco para esta tacada, com a branca em `cue`. */
export function cueFloor(s: GameState, shot: Pick<Shot, 'dx' | 'dy' | 'b'>, cue?: { x: number; y: number } | null): number {
  const c = cue ?? s.balls.find((b) => b.id === 0);
  return c ? minElevation(geo(s.mode), s.balls, c.x, c.y, shot.dx, shot.dy, shot.b) : 0;
}

export function checkShot(s: GameState, side: Side, i: ShotInput): string | null {
  if (s.phase === 'over') return 'partida encerrada';
  if (s.turn !== side) return 'não é a sua vez';
  if (s.pending) return 'há uma decisão pendente';
  const h = i.shot;
  const nums = [h.dx, h.dy, h.speed, h.a, h.b, h.ce, h.se];
  if (!nums.every(Number.isFinite)) return 'tacada inválida';
  if (Math.abs(h.dx * h.dx + h.dy * h.dy - 1) > 1e-6 || Math.abs(h.ce * h.ce + h.se * h.se - 1) > 1e-6) return 'tacada inválida';
  if (h.speed <= 0 || h.speed > topSpeed(h.se) + 0.02 || h.a * h.a + h.b * h.b > 0.2605 || h.se < 0 || h.ce < 0) return 'tacada inválida';
  if (s.inHand && i.cue && !validCue(s, i.cue.x, i.cue.y)) return 'posição da branca inválida';
  const floor = cueFloor(s, h, s.inHand ? i.cue : null);
  if (h.se > Math.sin(maxElevation(s.mode, floor)) + 0.01) return 'elevação não permitida';
  if (h.se < Math.sin(floor) - 0.02) return 'o taco não pode atravessar a mesa';
  if (needsPocket(s) && !i.safety && i.pocket === null) return 'cante a caçapa';
  return null;
}

const clone = (s: GameState): GameState => structuredClone(s);

function finish(s: GameState, winner: Side, reason: EndReason) {
  s.phase = 'over';
  s.winner = winner;
  s.reason = reason;
  s.pending = null;
  s.inHand = null;
  s.canPass = s.canPush = false;
}

/** Garante a branca na mesa quando ela volta "na mão". */
function giveInHand(s: GameState, area: GameState['inHand']) {
  s.inHand = area;
  if (!area) return;
  const c = s.balls.find((b) => b.id === 0);
  if (c && validCue(s, c.x, c.y)) return;
  const p = defaultCue(s, area);
  if (c) { c.x = p.x; c.y = p.y; } else s.balls.unshift({ id: 0, ...p });
}

function rerack(s: GameState, breaker: Side): GameState {
  return { ...newGame(s.mode, s.call, breaker, (Math.imul(s.seed, 48271) + 11) >>> 0), last: s.last };
}

export interface ShotOutcome { state: GameState; sim: SimResult; before: BallPos[] }

export function applyShot(prev: GameState, input: ShotInput): ShotOutcome {
  const s = clone(prev);
  if (s.inHand && input.cue) {
    const c = s.balls.find((b) => b.id === 0)!;
    c.x = input.cue.x;
    c.y = input.cue.y;
  }
  const before = s.balls.map((b) => ({ ...b }));
  const sim = simulate(tableOf(s.mode), s.balls, input.shot);
  const f = readFacts(sim);
  const report: ShotReport = { by: s.turn, fouls: [], potted: f.potted, off: f.off.map((q) => q.id), spotted: [], given: [], points: [0, 0], keptTurn: false };
  if (input.safety) report.safety = true;
  if (input.push && s.canPush) report.push = true;
  const wasInHand = s.inHand;
  s.balls = sim.final.map((b) => ({ ...b }));
  s.last = report;
  s.inHand = null;
  s.canPass = false;
  if (f.scratch) report.fouls.push('scratch');
  if (f.cueOff) report.fouls.push('cueOff');

  const ctx: Ctx = { prev, s, f, report, sim, before, input, me: prev.turn, opp: other(prev.turn), wasHead: wasInHand === 'head' };
  if (s.mode === 'bola8') eight(ctx);
  else if (s.mode === 'bola9') nine(ctx);
  else if (s.mode === 'parimpar') evenOdd(ctx);
  else brasileira(ctx);

  if (s.phase !== 'over' && !s.balls.some((b) => b.id === 0)) giveInHand(s, s.inHand ?? 'any');
  report.keptTurn = s.phase !== 'over' && s.turn === ctx.me && !s.pending;
  return { state: s, sim, before };
}

interface Ctx {
  prev: GameState; s: GameState; f: Facts; report: ShotReport; sim: SimResult; before: BallPos[];
  input: ShotInput; me: Side; opp: Side; wasHead: boolean;
}

function kitchenFoul(c: Ctx): boolean {
  // Branca na mão atrás da linha: tem de cruzá-la antes de tocar bola que também esteja atrás.
  if (!c.wasHead) return false;
  const h = geo(c.s.mode).headX;
  const first = c.before.find((b) => b.id === c.f.firstHit);
  return !!first && first.x < h && !crossedHeadString(c.sim, h);
}

/* ------------------------------------------------------------------ bola 8 */

function eight(c: Ctx) {
  const { prev, s, f, report, me, opp } = c;
  const F = report.fouls;
  const cueGone = f.scratch || f.cueOff;
  for (const p of f.potted) if (p.id !== 8) s.potted.push({ id: p.id, by: me });
  const pot8 = f.potted.some((p) => p.id === 8), off8 = f.off.some((q) => q.id === 8);

  if (prev.phase === 'break') {
    if (f.firstHit === null) F.push('noHit');
    if (f.off.length) F.push('ballOff');
    const illegal = f.potted.length === 0 && f.objectsToRail < 4;
    if (pot8 || off8) {
      if (F.length) {
        s.turn = opp;
        s.pending = { who: opp, kind: 'eightOnBreakFoul', options: ['spotEight', 'rebreak'] };
      } else s.pending = { who: me, kind: 'eightOnBreak', options: ['spotEight', 'rebreak'] };
      return;
    }
    if (illegal) {
      F.push('illegalBreak');
      s.turn = opp;
      s.pending = { who: opp, kind: 'illegalBreak', options: [cueGone ? 'kitchen' : 'accept', 'rebreakSelf', 'rebreakOther'] };
      return;
    }
    s.phase = 'play';
    if (F.length) {
      s.turn = opp;
      if (cueGone) giveInHand(s, 'head');
      else s.pending = { who: opp, kind: 'breakFoul', options: ['accept', 'kitchen'] };
      return;
    }
    if (!f.potted.length) s.turn = opp;
    return;
  }

  const mine = prev.groups[me];
  const final = onFinal(prev, me);
  if (f.firstHit === null) F.push('noHit');
  else if (!legalTargets(prev).includes(f.firstHit)) F.push('wrongBall');
  else if (kitchenFoul(c)) F.push('kitchen');
  if (f.firstHit !== null && !f.railAfterHit) F.push('noRail');
  if (f.off.length) F.push('ballOff');

  if (off8) return finish(s, opp, 'finalOff');
  if (pot8) {
    if (!final) return finish(s, opp, 'finalEarly');
    if (F.length) return finish(s, opp, 'finalFoul');
    const p = f.potted.find((q) => q.id === 8)!.pocket;
    if (report.safety || (needsPocket(prev) && c.input.pocket !== p)) return finish(s, opp, 'finalPocket');
    return finish(s, me, 'final');
  }
  if (F.length) {
    s.fouls[me]++;
    s.turn = opp;
    giveInHand(s, 'any');
    return;
  }
  s.fouls[me] = 0;
  const called = prev.call === 'todas' ? f.potted.filter((p) => p.pocket === c.input.pocket) : f.potted;
  let keep = false;
  if (!report.safety) {
    if (!mine) {
      const g = called.length ? groupOf('bola8', called[0].id) : null;
      if (g) {
        s.groups[me] = g;
        s.groups[opp] = g === 'a' ? 'b' : 'a';
        report.assigned = true;
        keep = true;
      }
    } else keep = called.some((p) => groupOf('bola8', p.id) === mine);
    if (!keep && f.potted.some((p) => !mine || groupOf('bola8', p.id) === mine)) report.wrongPocket = prev.call === 'todas';
  }
  if (!keep) s.turn = opp;
}

/* ------------------------------------------------------------------ bola 9 */

function nine(c: Ctx) {
  const { prev, s, f, report, me, opp } = c;
  const F = report.fouls;
  const isBreak = prev.phase === 'break';
  const push = !!report.push;
  for (const p of f.potted) if (p.id !== 9) s.potted.push({ id: p.id, by: me });
  s.phase = 'play';
  s.canPush = false;

  if (!push) {
    if (f.firstHit === null) F.push('noHit');
    else if (f.firstHit !== lowest(prev)) F.push('wrongBall');
    if (isBreak) {
      if (!f.potted.length && f.objectsToRail < 4) F.push('illegalBreak');
    } else if (f.firstHit !== null && !f.railAfterHit) F.push('noRail');
  }
  if (f.off.length) F.push('ballOff');

  const pot9 = f.potted.some((p) => p.id === 9);
  if (pot9 && !F.length && !push) return finish(s, me, 'final');
  if (pot9 || f.off.some((q) => q.id === 9)) { spotOnLine('bola9', s.balls, 9); report.spotted.push(9); }

  if (F.length) {
    s.fouls[me]++;
    s.turn = opp;
    if (s.fouls[me] >= 3) return finish(s, opp, 'threeFouls');
    giveInHand(s, 'any');
    return;
  }
  if (push) {
    s.turn = opp;
    s.pending = { who: opp, kind: 'pushOut', options: ['play', 'passBack'] };
    return;
  }
  s.fouls[me] = 0;
  if (!f.potted.length) s.turn = opp;
  s.canPush = isBreak;
}

/* -------------------------------------------------------------- par ou ímpar */

function evenOdd(c: Ctx) {
  const { prev, s, f, report, me, opp } = c;
  const F = report.fouls;
  const m = s.mode;
  const mine = prev.groups[me];
  const final = onFinal(prev, me);
  const isBreak = prev.phase === 'break';
  s.phase = 'play';
  for (const p of f.potted) if (p.id !== 1) s.potted.push({ id: p.id, by: me });

  let gift = 0;
  const direct = !f.railBeforeHit;
  if (F.length) gift = 1;
  if (f.firstHit === null) { F.push('noHit'); gift = Math.max(gift, 1); }
  else if (!isBreak && !legalTargets(prev).includes(f.firstHit)) { F.push('wrongBall'); gift = Math.max(gift, direct ? 2 : 1); }
  if (f.off.length) { F.push('ballOff'); gift = Math.max(gift, 1); }
  if (!isBreak && jumpedOver(c.sim, c.before, geo(m).spec.R)) { F.push('jump'); gift = Math.max(gift, 1); }
  const theirs = mine ? f.potted.filter((p) => p.id !== 1 && groupOf(m, p.id) !== mine) : [];
  if (theirs.length) {
    F.push('oppBall');
    // A bola que caiu já conta na penalidade (2 direto, 1 via tabela).
    gift = Math.max(gift, (direct ? 2 : 1) - theirs.length);
  }
  // Regulamento, 3.5: a bola jogada fora volta a um palmo da caçapa mais próxima de onde saiu, inclusive a 1.
  for (const q of f.off) { spotNearPocket(m, s.balls, q.id, q); report.spotted.push(q.id); }

  if (f.potted.some((p) => p.id === 1)) {
    if (isBreak) { spotOnLine(m, s.balls, 1); report.spotted.push(1); }
    else if (!final) return finish(s, opp, 'finalEarly');
    else if (F.length) return finish(s, opp, 'finalFoul');
    else {
      const p = f.potted.find((q) => q.id === 1)!.pocket;
      if (needsPocket(prev) && c.input.pocket !== p) return finish(s, opp, 'finalPocket');
      return finish(s, me, 'final');
    }
  }

  if (F.length) {
    s.fouls[me]++;
    if (mine) {
      const list = remaining(s, s.groups[opp]!).sort((x, y) => x - y).slice(0, gift);
      s.balls = s.balls.filter((b) => !list.includes(b.id));
      for (const id of list) s.potted.push({ id, by: opp, given: true });
      report.given = list;
    }
    s.turn = opp;
    if (f.scratch || f.cueOff) giveInHand(s, 'half');
    return;
  }
  s.fouls[me] = 0;
  const called = prev.call === 'todas' && !isBreak ? f.potted.filter((p) => p.pocket === c.input.pocket) : f.potted;
  let keep = false;
  if (!mine) {
    const first = called.find((p) => p.id !== 1);
    if (first) {
      const g = groupOf(m, first.id)!;
      s.groups[me] = g;
      s.groups[opp] = g === 'a' ? 'b' : 'a';
      report.assigned = true;
      keep = true;
    }
  } else if (!report.safety) keep = called.some((p) => groupOf(m, p.id) === mine);
  if (!keep) s.turn = opp;
}

/* --------------------------------------------------------- sinuca brasileira */

function brasileira(c: Ctx) {
  const { prev, s, f, report, me, opp } = c;
  const F = report.fouls;
  const vez = lowest(prev);
  const potted = f.potted.map((p) => p.id);
  const target = f.firstHit;

  if (prev.phase === 'break') {
    // Saída: joga-se a bola 1 (ou a 7 na complementar); repete sem penalidade se cair ou houver falta.
    if (target === null) F.push('noHit');
    else if (target !== vez) F.push('wrongBall');
    if (f.off.length) F.push('ballOff');
    if (F.length || potted.length) {
      const again = prev.tie ? tieBreak(prev, me) : newGame(s.mode, s.call, me, s.seed);
      Object.assign(s, again, { score: prev.score, last: report });
      report.repeated = true;
      return;
    }
    s.phase = 'play';
    s.stage = 'start';
    s.turn = opp;
    if (!seesBothSides(s.mode, s.balls, vez)) {
      s.pending = { who: opp, kind: 'snookeredBreak', options: ['play', 'repeatBreak'] };
    }
    return;
  }

  const stage = prev.stage;
  if (target === null) F.push('noHit');
  else {
    if (stage === 'mustVez' && target !== vez) F.push('wrongBall');
    if (jumpedOver(c.sim, c.before, geo(s.mode).spec.R, [target])) F.push('jump');
  }
  if (f.off.length) F.push('ballOff');
  if (potted.length > 1) F.push('twoBalls');
  else if (potted.length === 1 && target !== null && potted[0] !== target) F.push('notTarget');

  // A bola da vez logo após converter outra vez conta como colorida se cair, como da vez se não cair.
  const asColour = target !== null && (target !== vez || stage === 'afterVez');
  const isFree = target === vez || stage === 'afterVez';
  if (!F.length && !potted.length && !isFree) F.push('castigo');

  const back = [...potted, ...f.off.map((q) => q.id)];
  if (F.length) {
    spotSinuca(s.balls, back);
    report.spotted = back;
    s.score[opp] += 7;
    report.points[opp] = 7;
    s.fouls[me]++;
    s.run = 0;
    s.stage = 'start';
    s.turn = opp;
    if (f.scratch || f.cueOff) giveInHand(s, 'D');
    s.canPass = true;
    endBySinucaPoints(s);
    return;
  }

  s.fouls[me] = 0;
  if (!potted.length) {
    s.turn = opp;
    s.run = 0;
    s.stage = 'start';
    // Colorida jogada e não encaçapada: o adversário pode recusar a mesa.
    s.canPass = target !== vez;
    endBySinucaPoints(s);
    return;
  }

  const ball = potted[0];
  s.score[me] += ball;
  s.run += ball;
  report.points[me] = ball;
  if (asColour) {
    spotSinuca(s.balls, [ball]);
    report.spotted = [ball];
    s.stage = stage === 'afterVez' ? 'afterFree' : 'mustVez';
  } else {
    s.potted.push({ id: ball, by: me });
    s.stage = 'afterVez';
    if (!s.balls.some((b) => b.id > 0)) {
      if (s.score[0] === s.score[1]) {
        const r = rng((s.seed ^ 0x5eed) >>> 0);
        const who: Side = r() < 0.5 ? 0 : 1;
        Object.assign(s, tieBreak(s, who), { last: report });
        report.tieBreak = true;
      } else finish(s, s.score[0] > s.score[1] ? 0 : 1, 'points');
      return;
    }
  }
  endBySinucaPoints(s);
}

/** Partida complementar: só a bola 7 na marca e a branca no D. */
function tieBreak(s: GameState, who: Side): GameState {
  const n: GameState = { ...clone(s), tie: true, phase: 'break', turn: who, breaker: who, stage: 'start', run: 0, canPass: false, pending: null, seed: (s.seed + 77) >>> 0 };
  const spot = sinucaSpots(geo('brasileira'))[7];
  n.balls = [{ id: 7, ...spot }];
  giveInHand(n, 'D');
  return n;
}

/** Vantagem maior que os pontos possíveis: 46 na bola 5, 27 na 6, 7 na 7 (art. 9º). */
function endBySinucaPoints(s: GameState) {
  const limit = ({ 5: 46, 6: 27, 7: 7 } as Record<number, number>)[lowest(s)];
  if (limit === undefined) return;
  const d = s.score[0] - s.score[1];
  if (Math.abs(d) > limit) finish(s, d > 0 ? 0 : 1, 'points');
}

/* ------------------------------------------------------------------ decisões */

export function applyOption(prev: GameState, side: Side, opt: Option | 'pass'): GameState | null {
  const s = clone(prev);
  if (opt === 'pass') {
    if (!s.canPass || s.turn !== side || s.phase !== 'play') return null;
    s.turn = other(side);
    s.canPass = false;
    s.stage = 'start';
    return s;
  }
  const d = s.pending;
  if (!d || d.who !== side || !d.options.includes(opt)) return null;
  s.pending = null;
  s.turn = side;
  const opp = other(side);
  switch (opt) {
    case 'accept':
    case 'play':
      s.phase = 'play';
      return s;
    case 'passBack':
      s.turn = opp;
      return s;
    case 'kitchen':
      s.phase = 'play';
      giveInHand(s, 'head');
      return s;
    case 'rebreakSelf':
      return rerack(s, side);
    case 'rebreakOther':
      return rerack(s, opp);
    case 'rebreak':
      return rerack(s, side);
    case 'repeatBreak': {
      const n = s.tie ? tieBreak(s, opp) : newGame(s.mode, s.call, opp, s.seed);
      return { ...n, score: s.score, last: s.last };
    }
    case 'spotEight': {
      spotOnLine(s.mode, s.balls, 8);
      s.phase = 'play';
      if (d.kind === 'eightOnBreakFoul') giveInHand(s, 'head');
      return s;
    }
  }
}

/** Tempo esgotado: falta padrão; na saída, só passa a saída ao adversário. */
export function applyTimeout(prev: GameState): GameState {
  if (prev.pending) return applyOption(prev, prev.pending.who, prev.pending.options[0])!;
  const s = clone(prev);
  const me = s.turn, opp = other(me);
  const report: ShotReport = { by: me, fouls: ['timeout'], potted: [], off: [], spotted: [], given: [], points: [0, 0], keptTurn: false };
  s.last = report;
  s.canPass = false;
  s.canPush = false;
  s.turn = opp;
  if (s.phase === 'break') { s.breaker = opp; return s; }
  s.fouls[me]++;
  if (s.mode === 'brasileira') {
    s.score[opp] += 7;
    report.points[opp] = 7;
    s.stage = 'start';
    s.run = 0;
    s.canPass = true;
    endBySinucaPoints(s);
  } else if (s.mode === 'parimpar') {
    const g = s.groups[opp];
    if (g) {
      const id = remaining(s, g).sort((a, b) => a - b)[0];
      if (id !== undefined) {
        s.balls = s.balls.filter((b) => b.id !== id);
        s.potted.push({ id, by: opp, given: true });
        report.given = [id];
      }
    }
  } else {
    if (s.mode === 'bola9' && s.fouls[me] >= 3) { finish(s, opp, 'threeFouls'); return s; }
    giveInHand(s, 'any');
  }
  return s;
}

export function endGame(prev: GameState, winner: Side, reason: EndReason): GameState {
  const s = clone(prev);
  finish(s, winner, reason);
  return s;
}

export const hasBall = has;
export type { Foul };
