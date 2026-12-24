/**
 * Campeonato de mata-mata para 4 ou 8 na mesma mesa. Uma partida por vez; quem não joga assiste.
 * Vaga que sobra vai para bot, e bot contra bot se decide na hora.
 */
import type { BotLevel } from './state';

export interface CupPerson { id: string; nick: string; hue: number; bot?: BotLevel }
export interface Cup {
  people: CupPerson[];
  /** Fases: 8 vagas, 4, 2 e o campeão. Cada vaga guarda a posição em `people`, ou `null` se ainda não se sabe. */
  rounds: (number | null)[][];
}

export const FORMATS = ['solo', 'duplas', 'copa4', 'copa8'] as const;
export type Format = (typeof FORMATS)[number];
export const cupSize = (f: Format) => (f === 'copa8' ? 8 : f === 'copa4' ? 4 : 0);

const POWER: Record<BotLevel, number> = { iniciante: 1, boteco: 2.5, clube: 6, profissional: 14, baianinho: 40 };
export const FILL: readonly (readonly [BotLevel, string, number])[] = [
  ['boteco', 'Dona Cida', 330], ['clube', 'Rui Clube', 160], ['iniciante', 'Seu Zé', 95], ['profissional', 'A Máquina', 210], ['boteco', 'Bigode', 25], ['clube', 'Doutor Paulo', 190], ['iniciante', 'Toninho', 60],
];

export function drawCup(people: CupPerson[], rand: () => number): Cup {
  const order = people.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  // Gente de um lado e do outro da chave: ninguém fica vendo só bot jogar.
  const humans = order.filter((i) => !people[i].bot), bots = order.filter((i) => people[i].bot), slots: (number | null)[] = Array(people.length).fill(null);
  const seat = people.length === 8 ? [0, 4, 2, 6, 1, 5, 3, 7] : [0, 2, 1, 3];
  [...humans, ...bots].forEach((p, k) => { slots[seat[k]] = p; });
  const rounds = [slots];
  for (let n = people.length / 2; n >= 1; n /= 2) rounds.push(Array(n).fill(null));
  return { people, rounds };
}

export interface CupGame { round: number; index: number; a: number; b: number }
/** A próxima partida com os dois lados conhecidos. */
export function nextGame(c: Cup): CupGame | null {
  for (let round = 0; round < c.rounds.length - 1; round++) for (let index = 0; index < c.rounds[round + 1].length; index++) {
    const a = c.rounds[round][index * 2], b = c.rounds[round][index * 2 + 1];
    if (c.rounds[round + 1][index] === null && a !== null && b !== null) return { round, index, a, b };
  }
  return null;
}
export const settleGame = (c: Cup, g: CupGame, winner: number) => { c.rounds[g.round + 1][g.index] = winner; };
export const champion = (c: Cup): CupPerson | null => { const k = c.rounds.at(-1)![0]; return k === null ? null : c.people[k]; };
export const botDuel = (a: CupPerson, b: CupPerson, r: number) => { const x = POWER[a.bot!] , y = POWER[b.bot!]; return r < x / (x + y); };
export const roundName = (c: Cup, round: number) => (['Campeão', 'Final', 'Semifinal', 'Quartas'][c.rounds.length - 1 - round] ?? '');
