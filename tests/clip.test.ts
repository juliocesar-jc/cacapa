import { describe, expect, it } from 'vitest';
import { cutOf, decodeClip, encodeClip, faithful, makeClip, pace } from '../src/game/clip';
import { simulate } from '../src/physics/sim';
import { newGame, tableOf } from '../src/rules';

const clip = () => makeClip({ mode: 'bola8', cloth: 'roxo', hall: 'noite', cue: 'rubi', who: 'João 🎱', balls: newGame('bola8', 'final', 0, 7).balls, shot: { dx: 1, dy: 0, speed: 7, a: 0.1, b: 0.05, ce: 1, se: 0 } });

describe('lance no link', () => {
  it('vai e volta sem perder um bit, e a jogada sai igual', () => {
    const c = clip(), t = encodeClip(c), d = decodeClip(t)!;
    expect(d).toEqual(c);
    expect(t.length).toBeLessThan(520);
    expect(faithful(d, simulate(tableOf(d.mode), d.balls, d.shot))).toBe(true);
  });
  it('recusa link estragado ou impossível', () => {
    const c = clip(), t = encodeClip(c);
    expect(decodeClip('')).toBeNull();
    expect(decodeClip('<script>')).toBeNull();
    expect(decodeClip(t.slice(0, 200))).toBeNull();
    expect(decodeClip('A'.repeat(5000))).toBeNull();
    const bad = (f: (x: ReturnType<typeof clip>) => void) => { const x = structuredClone(c); f(x); return decodeClip(encodeClip(x)); };
    expect(bad((x) => { x.shot.speed = 30; })).toBeNull();
    expect(bad((x) => { x.shot.speed = NaN; })).toBeNull();
    expect(bad((x) => { x.shot.dx = 2; })).toBeNull();
    expect(bad((x) => { x.shot.a = 0.9; })).toBeNull();
    expect(bad((x) => { x.balls[1].x = 40; })).toBeNull();
    expect(bad((x) => { x.balls[2] = { ...x.balls[1], id: 14 }; })).toBeNull();
    expect(bad((x) => { x.balls = x.balls.filter((b) => b.id); })).toBeNull();
  });
  it('desconfia quando o resultado não bate com o gravado', () => {
    const c = clip();
    expect(faithful({ ...c, end: c.end ^ 1 }, simulate(tableOf(c.mode), c.balls, c.shot))).toBe(false);
  });
  it('montagem: lento no contato, normal no resto', () => {
    const c = clip(), cut = cutOf(simulate(tableOf(c.mode), c.balls, c.shot));
    expect(cut.hit).not.toBeNull();
    expect(pace(cut, cut.hit!.t, true)).toBeLessThan(0.25);
    expect(pace(cut, cut.hit!.t, false)).toBe(1);
    expect(pace(cut, -0.5, true)).toBe(1);
  });
});
