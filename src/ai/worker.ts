import { decide, think } from './bot';
import type { GameState } from '../rules';
import type { BotLevel } from '../room/state';

export interface BotJob { id: number; game: GameState; level: BotLevel; seed: number }

self.onmessage = (e: MessageEvent<BotJob>) => {
  const { id, game, level, seed } = e.data;
  const opt = decide(game);
  self.postMessage(opt ? { id, opt } : { id, shot: think(game, level, seed) });
};
