/** Reações de um toque. Viajam por fora do estado da sala: somem sozinhas e não ocupam a conversa. */
export const EMOTES: readonly (readonly [face: string, name: string])[] = [
  ['👏', 'Aplauso'], ['😂', 'Risada'], ['🍀', 'Que sorte!'], ['😱', 'Uau!'], ['🔥', 'Tá quente!'], ['😬', 'Quase!'], ['🤝', 'Boa jogada!'], ['😴', 'Joga logo!'],
];
export interface Emote { id: number; by: string; n: number; at: number }
/** Quanto tempo a reação fica na tela e o intervalo mínimo entre duas da mesma pessoa. */
export const EMOTE_MS = 2600, EMOTE_GAP = 650;
export const cleanEmote = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < EMOTES.length ? (v as number) : null);

/** O que o bot devolve: não a mesma coisa sempre, e quase nunca duas vezes seguidas. */
const BACK: readonly (readonly number[])[] = [[6, 0], [1, 4], [2, 1], [3, 4], [4, 6], [5, 1], [6, 0], [1, 5]];
export const botEmote = (n: number, rand: () => number): number | null => (rand() < 0.75 ? BACK[n][Math.floor(rand() * BACK[n].length)] : null);
