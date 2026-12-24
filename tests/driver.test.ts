import { describe, expect, it, vi } from 'vitest';
import { BotDriver, THINK_LIMIT, botTurn } from '../src/ai/driver';
import { decide, safeThink, think } from '../src/ai/bot';
import type { BotJob } from '../src/ai/worker';
import { newGame } from '../src/rules';
import { newRoom, reduce, tick, type RoomState } from '../src/room/state';

type Kind = 'ok' | 'mudo' | 'quebra' | 'invalida' | 'semWorker';

function table(kind: Kind) {
  const s: RoomState = newRoom('SALA', 'a', 0);
  const rand = () => 0.42;
  reduce(s, 'a', { t: 'join', nick: 'Ana', hue: 1 }, 0, rand);
  reduce(s, 'a', { t: 'config', patch: { clock: 60 } }, 0, rand);
  reduce(s, 'a', { t: 'bot', seat: 1, level: 'iniciante' }, 0, rand);
  reduce(s, 'a', { t: 'start' }, 0, rand);
  let seed = 7, spawned = 0;
  const driver = new BotDriver({
    act: (who, i) => reduce(s, who, i, clock, rand),
    aim: () => {},
    seed: () => seed++,
    spawn: () => {
      spawned++;
      if (kind === 'semWorker') throw new Error('sem worker');
      const w = {
        onmessage: null as ((e: MessageEvent) => void) | null, onerror: null as ((e: ErrorEvent) => void) | null, terminate() {},
        postMessage(j: BotJob) {
          if (kind === 'mudo') return;
          if (kind === 'quebra') return void w.onerror?.({} as ErrorEvent);
          const opt = decide(j.game);
          const shot = safeThink(j.game, j.level, j.seed);
          if (kind === 'invalida') shot.input.shot.speed = 99;
          w.onmessage?.({ data: opt ? { id: j.id, opt } : { id: j.id, shot } } as MessageEvent);
        },
      };
      return w;
    },
  });
  let clock = 0;
  /** Só o bot joga; a pessoa entrega a vez pelo relógio. */
  const run = (ms: number) => {
    let bot = 0, stuck = 0, worst = 0;
    for (const end = clock + ms; clock < end && s.phase === 'playing'; clock += 250) {
      vi.setSystemTime(clock);
      const before = s.match!.shotNo, mine = !!botTurn(s, clock);
      tick(s, clock, rand);
      if (s.phase !== 'playing') break;
      driver.step(s, clock, clock);
      if (mine && s.match?.shotNo === before) { stuck += 250; worst = Math.max(worst, stuck); } else { if (mine) bot++; stuck = 0; }
    }
    return { bot, worst };
  };
  return { s, run, get spawned() { return spawned; } };
}

describe('condução do bot', () => {
  for (const kind of ['ok', 'mudo', 'quebra', 'invalida', 'semWorker'] as Kind[]) {
    it(`sempre joga antes do tempo acabar (${kind})`, () => {
      vi.useFakeTimers();
      const t = table(kind);
      const { bot, worst } = t.run(15 * 60_000);
      vi.useRealTimers();
      expect(bot).toBeGreaterThan(3);
      expect(worst).toBeLessThan(THINK_LIMIT + 4000);
    });
  }

  it('pensa em milhares de posições sem lançar exceção', () => {
    // Regressão: o alvo era sorteado dentro do `find`, e o bot quebrava de vez em quando.
    for (let k = 0; k < 160; k++) {
      const g = { ...newGame('bola8', 'final', 0, k), phase: 'play' as const, inHand: null };
      g.balls = g.balls.filter((b) => b.id === 0 || (b.id * 7 + k) % 3 === 0 || b.id === 8);
      expect(() => think(g, 'iniciante', k)).not.toThrow();
    }
  });
});
