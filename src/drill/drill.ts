/**
 * Modo desafio: uma mesa pronta para limpar. Valem as regras do bola 8 (as lisas e depois a 8),
 * com duas trocas: errar só gasta tacada, e falta devolve as bolas para onde estavam.
 */
import type { Shot } from '../physics/sim';
import { applyShot, checkShot, newGame, remaining, type GameState, type ShotInput, type ShotOutcome } from '../rules';

/** Tacada guardada: direção, velocidade, ponto na bola e inclinação (seno). */
export type Line = readonly [dx: number, dy: number, speed: number, a: number, b: number, se: number];
export interface Table {
  id: string; name: string; hint: string;
  balls: readonly (readonly [id: number, x: number, y: number])[];
  /** Tacadas para as três estrelas. */
  par: number;
  /** Uma solução que o jogo já conferiu. */
  sol: readonly Line[];
}

export const shotOf = ([dx, dy, speed, a, b, se]: Line): Shot => {
  const l = Math.sqrt(dx * dx + dy * dy);
  return { dx: dx / l, dy: dy / l, speed, a, b, ce: Math.sqrt(1 - se * se), se };
};
export const inputOf = (shot: Shot): ShotInput => ({ shot, cue: null, pocket: null, safety: false, push: false });

export function openTable(t: Table): GameState {
  return {
    ...newGame('bola8', 'livre', 0, 1), phase: 'play', inHand: null, groups: ['a', 'b'],
    balls: t.balls.map(([id, x, y]) => ({ id, x, y })),
  };
}

export interface Step { next: GameState; out: ShotOutcome; foul: boolean; done: boolean }
export function stepDrill(g: GameState, input: ShotInput): Step | string {
  const err = checkShot(g, 0, input);
  if (err) return err;
  const out = applyShot(g, input), s = out.state, last = s.last;
  const done = s.phase === 'over' && s.winner === 0;
  // Falta, ou a 8 antes da hora: a mesa volta, a tacada fica contada.
  const foul = !done && (!!last?.fouls.length || s.phase === 'over');
  const next: GameState = done ? s : foul ? { ...g, last } : { ...s, turn: 0, inHand: null, pending: null, fouls: [0, 0] };
  return { next, out, foul, done };
}

export const stars = (shots: number, par: number) => (shots <= par ? 3 : shots === par + 1 ? 2 : 1);
export const leftOver = (g: GameState) => remaining(g, 'a').length + (g.balls.some((b) => b.id === 8) ? 1 : 0);
