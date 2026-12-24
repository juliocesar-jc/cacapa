import type { BallPos, Shot } from '../physics/sim';
import type { TableKind } from '../physics/table';

export type Mode = 'bola8' | 'bola9' | 'parimpar' | 'brasileira';
export type Side = 0 | 1;
/** a = lisas (1-7) ou ímpares; b = listradas (9-15) ou pares. */
export type Group = 'a' | 'b';
export type CallMode = 'livre' | 'final' | 'todas';
/** Onde a branca pode ser colocada: mesa toda, atrás da linha, meia mesa, semicírculo D. */
export type InHand = 'any' | 'head' | 'half' | 'D';

export type Foul =
  | 'scratch' | 'cueOff' | 'noHit' | 'wrongBall' | 'noRail' | 'ballOff' | 'kitchen' | 'timeout'
  | 'illegalBreak' | 'oppBall' | 'jump' | 'twoBalls' | 'notTarget' | 'castigo';

export type Option =
  | 'accept' | 'kitchen' | 'rebreakSelf' | 'rebreakOther' | 'rebreak'
  | 'spotEight' | 'play' | 'passBack' | 'repeatBreak';

export type EndReason =
  | 'final' | 'finalEarly' | 'finalFoul' | 'finalPocket' | 'finalOff' | 'threeFouls'
  | 'points' | 'concede' | 'walkover';

export interface Decision { who: Side; kind: 'illegalBreak' | 'eightOnBreak' | 'eightOnBreakFoul' | 'breakFoul' | 'pushOut' | 'snookeredBreak'; options: Option[] }

export interface Potted { id: number; by: Side; /** retirada por penalidade, não encaçapada */ given?: boolean }

export type SnStage = 'start' | 'afterVez' | 'afterFree' | 'mustVez';

export interface ShotReport {
  by: Side;
  fouls: Foul[];
  potted: { id: number; pocket: number }[];
  /** Bolas numeradas jogadas para fora da mesa. */
  off: number[];
  /** Bolas que voltaram para a mesa. */
  spotted: number[];
  /** Bolas retiradas a favor de alguém (par ou ímpar). */
  given: number[];
  points: [number, number];
  /** Definiu os grupos nesta tacada. */
  assigned?: boolean;
  safety?: boolean;
  push?: boolean;
  wrongPocket?: boolean;
  keptTurn: boolean;
  repeated?: boolean;
  tieBreak?: boolean;
}

export interface GameState {
  mode: Mode;
  call: CallMode;
  balls: BallPos[];
  turn: Side;
  breaker: Side;
  phase: 'break' | 'play' | 'over';
  inHand: InHand | null;
  pending: Decision | null;
  /** Pode devolver a vez ao adversário antes de jogar (sinuca brasileira). */
  canPass: boolean;
  /** Pode declarar push-out (bola 9, tacada seguinte à saída). */
  canPush: boolean;
  groups: [Group | null, Group | null];
  fouls: [number, number];
  score: [number, number];
  stage: SnStage;
  /** Pontos da tacada contínua atual. */
  run: number;
  /** Partida complementar só com a bola 7. */
  tie: boolean;
  potted: Potted[];
  winner: Side | null;
  reason: EndReason | null;
  last: ShotReport | null;
  seed: number;
}

export interface ShotInput {
  shot: Shot;
  cue: { x: number; y: number } | null;
  pocket: number | null;
  safety: boolean;
  push: boolean;
}

export const tableOf = (m: Mode): TableKind => (m === 'brasileira' ? 'sinuca' : 'pool');
export const other = (s: Side): Side => (s === 0 ? 1 : 0);
