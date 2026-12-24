import { decide, safeThink } from './bot';
import type { GameState } from '../rules';
import type { BotLevel } from '../room/state';

export interface BotJob { id: number; game: GameState; level: BotLevel; seed: number }

self.onmessage = (e: MessageEvent<BotJob>) => {
  const { id, game, level, seed } = e.data;
  let opt: ReturnType<typeof decide> = null;
  try { opt = decide(game); } catch { /* sem decisão: joga */ }
  self.postMessage(opt ? { id, opt } : { id, shot: safeThink(game, level, seed) });
};
