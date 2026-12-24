import { describe, expect, it } from 'vitest';
import { inputOf, openTable, shotOf, stars, stepDrill } from '../src/drill/drill';
import { DAILY, FIXED } from '../src/drill/tables';

describe('modo desafio', () => {
  it('toda mesa tem solução dentro do par, com a física de hoje', () => {
    expect(FIXED.length).toBe(12);
    expect(DAILY.length).toBe(60);
    const bad: string[] = [];
    for (const t of [...FIXED, ...DAILY]) {
      let g = openTable(t), done = false;
      for (const l of t.sol) {
        const s = stepDrill(g, inputOf(shotOf(l)));
        if (typeof s === 'string' || s.foul) { bad.push(`${t.id}: ${typeof s === 'string' ? s : 'falta'}`); break; }
        g = s.next; done = s.done;
      }
      if (!done || t.sol.length !== t.par) bad.push(t.id);
    }
    expect(bad).toEqual([]);
  });
  it('falta devolve as bolas e erro deixa a mesa como parou', () => {
    const t = FIXED[1], g = openTable(t), c = g.balls[0];
    // Para trás, contra a tabela: não acerta nada.
    const away = Array.from({ length: 72 }, (_, i) => (i * Math.PI) / 36).map((a) => stepDrill(g, inputOf({ dx: Math.cos(a), dy: Math.sin(a), speed: 0.3, a: 0, b: 0, ce: 1, se: 0 }))).find((s) => typeof s !== 'string' && s.foul);
    if (!away || typeof away === 'string') throw new Error('esperava falta');
    expect(away.next.balls).toEqual(g.balls);
    expect(away.next.turn).toBe(0);
    const near = g.balls.find((b) => b.id === t.balls[2][0])!, l = Math.hypot(near.x - c.x, near.y - c.y);
    for (const v of [2.4, 3.1, 3.7]) {
      const s = stepDrill(g, inputOf({ dx: (near.x - c.x) / l, dy: (near.y - c.y) / l, speed: v, a: 0, b: 0, ce: 1, se: 0 }));
      if (typeof s === 'string' || s.foul) continue;
      expect(s.next.balls).not.toEqual(g.balls);
      expect(s.next.turn).toBe(0);
      expect(s.next.inHand).toBeNull();
    }
  });
  it('estrelas pelo número de tacadas', () => { expect([stars(2, 2), stars(3, 2), stars(4, 2), stars(9, 2)]).toEqual([3, 2, 1, 1]); });
});
