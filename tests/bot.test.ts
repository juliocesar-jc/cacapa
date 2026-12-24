import { describe, expect, it } from 'vitest';
import { decide, think } from '../src/ai/bot';
import { trickOf } from '../src/ai/magic';
import { applyOption, applyShot, checkShot, geo, newGame, type Mode } from '../src/rules';
import type { BotLevel } from '../src/room/state';

function duel(mode: Mode, a: BotLevel, b: BotLevel, seed: number) {
  let s = newGame(mode, 'final', (seed & 1) as 0 | 1, seed);
  let n = 0, fouls = 0, pots = 0, worst = 0, tricks = 0, mine = 0;
  for (; n < 400 && s.phase !== 'over'; n++) {
    const who = s.pending ? s.pending.who : s.turn;
    const o = decide(s);
    if (o) { s = applyOption(s, who, o)!; continue; }
    const t = performance.now();
    const { input } = think(s, who ? b : a, seed * 1000 + n);
    worst = Math.max(worst, performance.now() - t);
    const err = checkShot(s, s.turn, input);
    if (err) throw new Error(err);
    const out = applyShot(s, input);
    if (!who && out.state.last!.potted.length && out.state.last!.keptTurn) { mine++; if (trickOf(out.sim, geo(mode))) tricks++; }
    s = out.state;
    if (s.last!.fouls.length) fouls++;
    if (s.last!.potted.length) pots++;
  }
  return { s, n, fouls, pots, worst, tricks, mine };
}

describe('bot', () => {
  for (const mode of ['bola8', 'bola9', 'parimpar', 'brasileira'] as Mode[]) {
    it(`${mode}: termina partidas legais`, { timeout: 55000 }, () => {
      let turns = 0;
      for (let i = 1; i <= 2; i++) {
        const r = duel(mode, 'clube', 'clube', i * 13);
        turns += r.n;
        expect(r.s.phase).toBe('over');
        console.info(mode, `tacadas ${r.n} faltas ${r.fouls} com bola ${r.pots} pior ${r.worst.toFixed(0)}ms fim ${r.s.reason}`);
      }
      expect(turns).toBeLessThan(500);
    });
  }
  it('nível mais alto ganha do mais baixo', { timeout: 55000 }, () => {
    let w = 0;
    for (let i = 1; i <= 6; i++) if (duel('bola9', 'clube', 'iniciante', i * 7).s.winner === 0) w++;
    expect(w).toBeGreaterThanOrEqual(4);
  });
  it('o Baianinho ganha do Profissional no conjunto e mata com truque', { timeout: 55000 }, () => {
    let w = 0, tricks = 0, pots = 0;
    for (let i = 1; i <= 4; i++) {
      const r = duel('brasileira', 'baianinho', 'profissional', i * 11);
      if (r.s.winner === 0) w++;
      tricks += r.tricks; pots += r.mine;
    }
    expect(w).toBeGreaterThanOrEqual(2);
    expect(tricks / pots).toBeGreaterThan(0.2);
  });
});
