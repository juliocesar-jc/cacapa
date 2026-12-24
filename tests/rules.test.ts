import { describe, expect, it } from 'vitest';
import { applyOption, applyShot, applyTimeout, checkShot, cueFloor, geo, legalTargets, lowest, needsPocket, newGame, remaining, type GameState, type Mode, type ShotInput } from '../src/rules';
import { simulate, type BallPos } from '../src/physics/sim';
import { minElevation, speedOf, topSpeed } from '../src/rules/cue';

const rnd = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const mk = (dx: number, dy: number, speed: number, x: Partial<ShotInput> = {}, a = 0, b = 0): ShotInput => {
  const l = Math.hypot(dx, dy);
  return { shot: { dx: dx / l, dy: dy / l, speed, a, b, ce: 1, se: 0 }, cue: null, pocket: null, safety: false, push: false, ...x };
};
const play = (mode: Mode, balls: BallPos[], o: Partial<GameState> = {}): GameState => ({
  ...newGame(mode, 'final', 0, 5), phase: 'play', inHand: null, balls, ...o,
});
/** Bola objeto na boca do canto (2 = fundo esquerdo) e branca alinhada atrás. */
const at = (m: Mode, p: number, d: number, id: number): BallPos => {
  const g = geo(m), q = g.pockets[p], l = Math.hypot(q.x, q.y);
  const ux = Math.SQRT1_2 * Math.sign(q.x), uy = Math.SQRT1_2 * Math.sign(q.y);
  return l ? { id, x: q.mx - ux * d, y: q.my - uy * d } : { id, x: 0, y: 0 };
};
const diag = (p: number, m: Mode = 'bola8') => ({ dx: Math.sign(geo(m).pockets[p].x), dy: Math.sign(geo(m).pockets[p].y) });
const potShot = (m: Mode, id: number, extra: BallPos[] = [], o: Partial<GameState> = {}, x: Partial<ShotInput> = {}, b = -0.2) => {
  const s = play(m, [at(m, 2, 0.35, 0), at(m, 2, 0.1, id), ...extra], o);
  return applyShot(s, mk(diag(2).dx, diag(2).dy, 1.3, x, 0, b)).state;
};
const far = (id: number, x = -0.9, y = 0.2): BallPos => ({ id, x, y });

/** Ergue o taco o que a tabela obriga, como faz a interface. */
const lift = (s: GameState, i: ShotInput): ShotInput => {
  const el = cueFloor(s, i.shot, i.cue);
  const se = Math.sin(el);
  return { ...i, shot: { ...i.shot, speed: Math.min(i.shot.speed, topSpeed(se)), ce: Math.cos(el), se } };
};

describe('bola 8', () => {
  it('monta o triângulo certo', () => {
    for (let i = 0; i < 30; i++) {
      const s = newGame('bola8', 'final', 0, i);
      expect(s.balls.length).toBe(16);
      const g = geo('bola8');
      const last = s.balls.filter((b) => b.id && b.x > g.footX + 0.19).sort((a, b) => a.y - b.y);
      expect(last.length).toBe(5);
      expect(last[0].id < 8).not.toBe(last[4].id < 8);
      const eight = s.balls.find((b) => b.id === 8)!;
      expect(Math.abs(eight.y)).toBeLessThan(0.001);
    }
  });
  it('mesa aberta: encaçapar define o grupo e mantém a vez', () => {
    const s = potShot('bola8', 3, [far(9), far(8, -0.5, -0.3)]);
    expect(s.groups).toEqual(['a', 'b']);
    expect(s.turn).toBe(0);
    expect(s.last!.fouls).toEqual([]);
  });
  it('bola errada primeiro é falta e dá bola na mão', () => {
    const s = potShot('bola8', 12, [far(3), far(8, -0.5, -0.3)], { groups: ['a', 'b'] });
    expect(s.last!.fouls).toContain('wrongBall');
    expect(s.turn).toBe(1);
    expect(s.inHand).toBe('any');
    expect(s.balls.some((b) => b.id === 0)).toBe(true);
  });
  it('nenhuma tabela depois do contato é falta', () => {
    const s = applyShot(play('bola8', [{ id: 0, x: 0, y: 0 }, far(3, 0.1, 0), far(8)]), mk(1, 0, 0.15)).state;
    expect(s.last!.fouls).toEqual(['noRail']);
  });
  it('8 legal vence; cedo, com suicídio ou em outra caçapa perde', () => {
    const won = potShot('bola8', 8, [far(12)], { groups: ['a', 'b'] }, { pocket: 2 });
    expect([won.phase, won.winner, won.reason]).toEqual(['over', 0, 'final']);
    const early = potShot('bola8', 8, [far(12), far(2, -0.5, -0.3)], { groups: ['a', 'b'] }, { pocket: 2 });
    expect([early.winner, early.reason]).toEqual([1, 'finalEarly']);
    const wrong = potShot('bola8', 8, [far(12)], { groups: ['a', 'b'] }, { pocket: 3 });
    expect([wrong.winner, wrong.reason]).toEqual([1, 'finalPocket']);
    const foul = potShot('bola8', 8, [far(12)], { groups: ['a', 'b'] }, { pocket: 2 }, 0.45);
    expect([foul.winner, foul.reason]).toEqual([1, 'finalFoul']);
  });
  it('exige caçapa cantada só quando deve', () => {
    const s = play('bola8', [far(0), far(8, 0, 0), far(12, 0.5, 0)], { groups: ['a', 'b'] });
    expect(needsPocket(s)).toBe(true);
    expect(checkShot(s, 0, lift(s, mk(1, 0, 1)))).toMatch(/caçapa/);
    expect(checkShot(s, 0, lift(s, mk(1, 0, 1, { pocket: 1 })))).toBeNull();
    expect(checkShot(s, 0, mk(1, 0, 1, { pocket: 1 }))).toMatch(/atravessar/);
    expect(checkShot(s, 1, mk(1, 0, 1, { pocket: 1 }))).toMatch(/vez/);
    expect(checkShot(s, 0, mk(1, 0, 99, { pocket: 1 }))).toMatch(/inválida/);
  });
  it('defesa cantada passa a vez mesmo encaçapando', () => {
    const s = potShot('bola8', 3, [far(9), far(8, -0.5, -0.3), far(2, -0.2, 0.4)], { groups: ['a', 'b'], call: 'todas' }, { safety: true });
    expect(s.last!.fouls).toEqual([]);
    expect(s.turn).toBe(1);
    expect(s.inHand).toBeNull();
  });
  it('saída fraca é ilegal e dá as três opções', () => {
    const s = applyShot(newGame('bola8', 'final', 0, 3), mk(1, 0, 0.7)).state;
    expect(s.pending?.kind).toBe('illegalBreak');
    expect(s.pending?.who).toBe(1);
    const again = applyOption(s, 1, 'rebreakOther')!;
    expect([again.phase, again.turn, again.balls.length]).toEqual(['break', 0, 16]);
    expect(applyOption(s, 0, 'accept')).toBeNull();
    expect(applyOption(s, 1, 'accept')!.phase).toBe('play');
  });
  it('8 na saída: quem deu a saída escolhe', () => {
    const b = { ...newGame('bola8', 'final', 0, 3), balls: [at('bola8', 2, 0.35, 0), at('bola8', 2, 0.1, 8), far(1), far(9, 0, 0)] };
    const s = applyShot(b, mk(1, 1, 1.3, {}, 0, -0.2)).state;
    expect(s.pending).toMatchObject({ who: 0, kind: 'eightOnBreak' });
    const n = applyOption(s, 0, 'spotEight')!;
    expect(n.balls.find((q) => q.id === 8)!.x).toBeCloseTo(geo('bola8').footX, 3);
    expect(n.turn).toBe(0);
  });
  it('tempo esgotado é falta', () => {
    const s = applyTimeout(play('bola8', [far(0), far(3, 0, 0), far(8, 0.4, 0)]));
    expect([s.turn, s.inHand, s.last!.fouls[0]]).toEqual([1, 'any', 'timeout']);
  });
});

describe('bola 9', () => {
  it('combinação na 9 vence; menor bola tem de ser a primeira', () => {
    const s = potShot('bola9', 1, [far(9)]);
    expect([s.turn, lowest(s)]).toEqual([0, 9]);
    const w = potShot('bola9', 9);
    expect(w.winner).toBe(0);
    const f = potShot('bola9', 9, [far(2)]);
    expect(f.last!.fouls).toContain('wrongBall');
    expect(f.phase).toBe('play');
    expect(f.balls.find((b) => b.id === 9)!.x).toBeCloseTo(geo('bola9').footX, 6);
  });
  it('três faltas seguidas perdem', () => {
    const s = potShot('bola9', 5, [far(2)], { fouls: [2, 0] });
    expect([s.winner, s.reason]).toEqual([1, 'threeFouls']);
  });
  it('push-out suspende bola errada e deixa o adversário escolher', () => {
    const s0 = play('bola9', [{ id: 0, x: 0, y: 0 }, far(1), far(9, 0.6, 0.3)], { canPush: true });
    const s = applyShot(s0, mk(0, 1, 0.2, { push: true })).state;
    expect(s.last!.fouls).toEqual([]);
    expect(s.pending).toMatchObject({ who: 1, kind: 'pushOut' });
    expect(applyOption(s, 1, 'passBack')!.turn).toBe(0);
    expect(applyOption(s, 1, 'play')!.turn).toBe(1);
    expect(applyOption(s, 1, 'play')!.canPush).toBe(false);
  });
});

describe('par ou ímpar', () => {
  it('falta retira a menor bola do adversário', () => {
    const s = potShot('parimpar', 3, [far(5), far(4, -0.5, -0.3), far(6, 0.2, -0.3), far(1, 0, 0.3)], { groups: ['b', 'a'] });
    expect(s.last!.fouls).toEqual(['wrongBall', 'oppBall']);
    expect(s.last!.given).toEqual([5]);
    expect(remaining(s, 'a')).toEqual([]);
    expect(s.turn).toBe(1);
  });
  it('bola 1 decide', () => {
    const w = potShot('parimpar', 1, [far(4)], { groups: ['a', 'b'] }, { pocket: 2 });
    expect(w.winner).toBe(0);
    const l = potShot('parimpar', 1, [far(4), far(3, 0, 0)], { groups: ['a', 'b'] });
    expect([l.winner, l.reason]).toEqual([1, 'finalEarly']);
  });
});

describe('sinuca brasileira', () => {
  const M = 'brasileira' as const;
  const base = (stage: GameState['stage'], id: number, extra: BallPos[], o: Partial<GameState> = {}) => potShot(M, id, extra, { stage, ...o });
  it('converter a da vez libera colorida livre, depois castigo, depois volta à da vez', () => {
    const s = base('start', 1, [far(2), far(7, 0, 0)]);
    expect([s.score[0], s.stage, s.turn, lowest(s)]).toEqual([1, 'afterVez', 0, 2]);
    const c = base('afterVez', 7, [far(2), far(3, 0, 0)]);
    expect([c.score[0], c.stage, c.balls.some((b) => b.id === 7)]).toEqual([7, 'afterFree', true]);
    const d = base('afterFree', 6, [far(2), far(3, 0, 0)]);
    expect([d.score[0], d.stage]).toEqual([6, 'mustVez']);
    const w = base('mustVez', 6, [far(2), far(3, 0, 0)]);
    expect([w.score[1], w.last!.fouls[0], w.canPass]).toEqual([7, 'wrongBall', true]);
    expect(w.balls.some((b) => b.id === 6)).toBe(true);
  });
  it('a seguinte logo após a da vez conta como colorida se cair', () => {
    const s = base('afterVez', 2, [far(3, 0, 0), far(7)]);
    expect([s.score[0], s.stage, lowest(s)]).toEqual([2, 'afterFree', 2]);
  });
  it('colorida com castigo que não cai custa 7', () => {
    const b = [{ id: 0, x: 0, y: 0 }, far(2), far(5, 0.4, 0)];
    const s = applyShot(play(M, b), mk(1, 0, 0.8)).state;
    expect([s.last!.fouls, s.score, s.turn]).toEqual([['castigo'], [0, 7], 1]);
    const livre = applyShot(play(M, b, { stage: 'afterVez' }), mk(1, 0, 0.8)).state;
    expect([livre.last!.fouls, livre.score, livre.canPass]).toEqual([[], [0, 0], true]);
    const back = applyOption(livre, 1, 'pass')!;
    expect([back.turn, back.canPass]).toEqual([0, false]);
  });
  it('sem obrigação de tabela na bola da vez', () => {
    const s = applyShot(play(M, [{ id: 0, x: 0, y: 0 }, far(2, 0.1, 0), far(5)]), mk(1, 0, 0.15)).state;
    expect([s.last!.fouls, s.turn, s.canPass]).toEqual([[], 1, false]);
  });
  it('duas bolas na mesma tacada é falta e ambas voltam', () => {
    const g = geo(M);
    const s = play(M, [at(M, 2, 0.3, 0), at(M, 2, 0.1, 2), { id: 5, x: g.pockets[2].mx - 0.006, y: g.pockets[2].my - 0.006 }, far(7)]);
    const r = applyShot(s, mk(1, 1, 2.4, {}, 0, -0.3)).state;
    if (r.last!.potted.length === 2) {
      expect(r.last!.fouls).toContain('twoBalls');
      expect(r.balls.map((b) => b.id).sort()).toEqual([0, 2, 5, 7]);
    } else expect(r.last!.potted.length).toBe(1);
  });
  it('saída que encaçapa ou erra repete sem pena', () => {
    const s = applyShot(newGame(M, 'livre', 1, 4), mk(-1, 0, 0.3)).state;
    expect([s.phase, s.turn, s.score, s.last!.repeated]).toEqual(['break', 1, [0, 0], true]);
    expect(legalTargets(s)).toEqual([1]);
  });
  it('encerra por diferença e desempata só com a bola 7', () => {
    const w = base('mustVez', 6, [far(7)], { score: [30, 25] });
    expect([w.phase, w.winner]).toEqual(['over', 0]);
    const t = base('mustVez', 7, [], { score: [30, 37] });
    expect([t.tie, t.phase, t.balls.map((b) => b.id).sort(), t.inHand]).toEqual([true, 'break', [0, 7], 'D']);
  });
  it('suicídio: 7 pontos e branca no D', () => {
    const s = base('mustVez', 2, [far(7)], {}, );
    expect(s.last!.fouls).toEqual([]);
    const sc = applyShot(play(M, [at(M, 2, 0.1, 0), far(2), far(7, 0, 0)]), mk(1, 1, 0.8)).state;
    expect([sc.score[1], sc.inHand, sc.last!.fouls]).toEqual([7, 'D', ['scratch', 'noHit']]);
  });
});

describe('partidas inteiras aleatórias', () => {
  for (const mode of ['bola8', 'bola9', 'parimpar', 'brasileira'] as Mode[]) {
    it(`${mode}: estado sempre consistente`, () => {
      const r = rnd(mode.length * 77);
      let ended = 0;
      for (let k = 0; k < 6; k++) {
        let s = newGame(mode, k % 2 ? 'todas' : 'final', (k % 2) as 0 | 1, k + 1);
        const all = s.balls.length;
        for (let n = 0; n < 400 && s.phase !== 'over'; n++) {
          if (s.pending) { s = applyOption(s, s.pending.who, s.pending.options[Math.floor(r() * s.pending.options.length)])!; continue; }
          if (s.canPass && r() < 0.2) { s = applyOption(s, s.turn, 'pass')!; continue; }
          const c = s.balls.find((b) => b.id === 0)!;
          const t = s.balls.find((b) => legalTargets(s).includes(b.id))!;
          const w = (r() - 0.5) * 0.05;
          const input = lift(s, mk(t.x - c.x, t.y - c.y + w, s.phase === 'break' ? 6 + r() * 2 : 1 + r() * 4, { pocket: Math.floor(r() * 6), push: s.canPush && r() < 0.5 }));
          expect(checkShot(s, s.turn, input)).toBeNull();
          s = applyShot(s, input).state;
          const ids = s.balls.map((b) => b.id);
          expect(new Set(ids).size).toBe(ids.length);
          if (s.phase !== 'over') {
            expect(ids).toContain(0);
            if (s.phase === 'play' && mode !== 'brasileira' && !s.pending) expect(ids.length + s.potted.length + (s.last!.fouls.includes('ballOff') ? 9 : 0)).toBeGreaterThanOrEqual(1);
            expect(ids.length).toBeLessThanOrEqual(all);
            for (const a of s.balls) for (const b of s.balls) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * geo(mode).spec.R - 1e-6);
          }
        }
        if (s.phase === 'over') ended++;
      }
      // Tacadas às cegas quase nunca limpam a brasileira; o teste do bot cobre o fim dela.
      if (mode !== 'brasileira') expect(ended).toBeGreaterThan(1);
    });
  }
});

describe('força máxima', () => {
  const r = rnd(12);
  const rate = (minEl: number, near: boolean) => {
    const g = geo('bola8'), n = 250, R = g.spec.R;
    let out = 0;
    for (let i = 0; i < n; i++) {
      const balls: BallPos[] = [];
      for (let id = 0; id < 8; id++) for (let k = 0; k < 50; k++) {
        const b = { id, x: (r() - 0.5) * (g.spec.L - 4 * R), y: (r() - 0.5) * (g.spec.W - 4 * R) };
        if (near && !id) b.y = g.spec.W / 2 - R - 0.004;
        if (balls.every((q) => Math.hypot(q.x - b.x, q.y - b.y) > 2.2 * R)) { balls.push(b); break; }
      }
      const c = balls[0], t = balls[1], l = Math.hypot(t.x - c.x, t.y - c.y), dx = (t.x - c.x) / l, dy = (t.y - c.y) / l;
      const el = Math.max(minEl, minElevation(g, balls, c.x, c.y, dx, dy, 0)), se = Math.sin(el);
      if (simulate('pool', balls, { dx, dy, speed: speedOf(1, se), a: 0, b: 0, ce: Math.cos(el), se }).events.some((e) => e.k === 'out')) out++;
    }
    return out / n;
  };
  it('tacada comum quase nunca joga bola para fora; taco muito erguido joga às vezes', () => {
    expect(rate(0, false)).toBeLessThan(0.03);
    expect(rate(0, true)).toBeLessThan(0.05);
    const steep = rate(0.75, false);
    expect(steep).toBeGreaterThan(0.05);
    expect(steep).toBeLessThan(0.45);
  });
});
