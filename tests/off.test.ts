import { describe, expect, it, vi } from 'vitest';
import type { BallPos } from '../src/physics/sim';
import { applyShot, geo, needsPocket, newGame, type GameState, type Mode } from '../src/rules';

/**
 * Jogar bola fora ficou raro de propósito, então aqui a física é de verdade até o contato
 * e o final é trocado: a bola escolhida sai da mesa pelo ponto pedido.
 */
let leaving: { id: number; x: number; y: number } | null = null;
vi.mock('../src/physics/sim', async (original) => {
  const real = await original<typeof import('../src/physics/sim')>();
  return {
    ...real,
    simulate: (...a: Parameters<typeof real.simulate>) => {
      const r = real.simulate(...a), l = leaving;
      if (!l) return r;
      const hit = r.events.findIndex((e) => e.k === 'bb');
      return { ...r, events: [...r.events.slice(0, hit + 1), { k: 'out', t: r.duration, a: l.id, x: l.x, y: l.y }], final: r.final.filter((b) => b.id !== l.id) };
    },
  };
});

const far = (id: number, x = -0.9, y = 0.2): BallPos => ({ id, x, y });
const play = (mode: Mode, balls: BallPos[], o: Partial<GameState> = {}): GameState => ({ ...newGame(mode, 'final', 0, 5), phase: 'play', inHand: null, balls, ...o });

describe('bola fora da mesa, em cada jogo', () => {
  const off = (s: GameState, id: number, x: number, y: number) => {
    leaving = { id, x: Math.sign(x) * (geo(s.mode).spec.L / 2 + 0.05), y };
    const balls = [{ id: 0, x: x - 0.3, y }, ...s.balls.filter((b) => b.id && b.id !== id), { id, x, y }];
    const shot = { dx: 1, dy: 0, speed: 1, a: 0, b: 0, ce: 1, se: 0 };
    return applyShot({ ...s, balls }, { shot, cue: null, pocket: needsPocket(s) ? 0 : null, safety: false, push: false }).state;
  };
  it('bola 8: falta, a bola não volta e a branca é livre', () => {
    const s = off(play('bola8', [far(9, -0.2, -0.4), far(8, -0.9, -0.4), far(5, -0.9, 0.5)], { groups: ['a', 'b'] }), 3, 1.1, 0.1);
    expect(s.last!.fouls).toContain('ballOff');
    expect(s.last!.off).toEqual([3]);
    expect(s.balls.some((b) => b.id === 3)).toBe(false);
    expect(s.inHand).toBe('any');
    expect(s.turn).toBe(1);
  });
  it('bola 8: a 8 para fora perde a partida', () => {
    const s = off(play('bola8', [far(9)], { groups: ['a', 'b'] }), 8, 1.1, 0.1);
    expect([s.phase, s.winner, s.reason]).toEqual(['over', 1, 'finalOff']);
  });
  it('bola 9: a 9 volta para a marca', () => {
    const s = off(play('bola9', [far(5, -0.9, 0.5)], {}), 9, 1.1, 0.1);
    expect(s.last!.fouls).toContain('ballOff');
    expect(s.balls.some((b) => b.id === 9)).toBe(true);
  });
  it('par ou ímpar: volta a um palmo da caçapa mais próxima, inclusive a 1, e paga a menor', () => {
    const g = geo('parimpar');
    for (const id of [3, 1]) {
      const s = off(play('parimpar', [far(2, -0.2, -0.4), far(4, -0.9, -0.4), far(5, -0.9, 0.5)], { groups: ['a', 'b'] }), id, 1.1, 0.1);
      expect(s.phase).toBe('play');
      expect(s.last!.fouls).toContain('ballOff');
      expect(s.last!.spotted).toEqual([id]);
      // Tocar na 1 antes da hora já é falta de duas bolas.
      expect(s.last!.given).toEqual(id === 1 ? [2, 4] : [2]);
      const b = s.balls.find((q) => q.id === id)!;
      expect(Math.min(...g.pockets.map((p) => Math.hypot(b.x - p.mx, b.y - p.my)))).toBeCloseTo(0.22, 1);
    }
  });
  it('brasileira: 7 pontos e a bola volta para a marca', () => {
    const s = off(play('brasileira', newGame('brasileira', 'final', 0, 1).balls.filter((b) => b.id > 1), { stage: 'start' }), 1, 1.2, 0.1);
    expect(s.last!.fouls).toContain('ballOff');
    expect(s.score[1]).toBe(7);
    expect(s.balls.some((b) => b.id === 1)).toBe(true);
  });
});

