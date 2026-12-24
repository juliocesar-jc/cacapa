import { describe, expect, it } from 'vitest';
import { Bucket, createIdentity, idOf, loadIdentity, Replay, sign, Verifier } from '../src/net/keys';
import { cleanAim, cleanIntent, cleanState } from '../src/room/guard';
import { newRoom, reduce, tick, type Intent, type RoomState } from '../src/room/state';
import { think } from '../src/ai/bot';
import type { Mode, Option } from '../src/rules';

const rand = () => 0.42;
const go = (s: RoomState, from: string, i: Intent, now: number) => reduce(s, from, i, now, rand);
const wire = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function played(mode: Mode, shots: number) {
  const s = newRoom('SALA', 'pa', 0);
  go(s, 'pa', { t: 'join', nick: 'Ana', hue: 10 }, 0);
  go(s, 'pb', { t: 'join', nick: 'Beto', hue: 20 }, 1);
  go(s, 'pa', { t: 'config', patch: { mode, clock: 0 } }, 2);
  go(s, 'pa', { t: 'radio', op: { o: 'add', vid: 'lTRiuFIWV54', title: 'x' } }, 3);
  go(s, 'pa', { t: 'start' }, 4);
  let now = 1000;
  for (let k = 0; k < shots && s.phase === 'playing'; k++, now += 60_000) {
    const m = s.match!, g = m.game, who = g.pending?.who ?? g.turn;
    const act = think(g, 'iniciante', k + 1);
    const err = 'opt' in act
      ? go(s, m.players[who], { t: 'option', match: m.id, no: m.shotNo, opt: act.opt as Option }, now)
      : go(s, m.players[who], cleanIntent(wire({ t: 'shot', match: m.id, no: m.shotNo + 1, input: act.input }))!, now);
    expect(err).toBeNull();
  }
  return s;
}

describe('validação do que vem da rede', () => {
  for (const mode of ['bola8', 'bola9', 'parimpar', 'brasileira'] as Mode[]) it(`estado legítimo passa intacto: ${mode}`, () => {
    const s = wire(played(mode, 14));
    expect(cleanState(s, 'SALA')).toEqual(s);
  });

  it('cópia salva por versão anterior ganha os campos novos', () => {
    const s = wire(played('bola8', 2)) as unknown as Record<string, any>;
    delete s.banned; delete s.config.botTalk; s.config.guide = 'longa'; delete s.match.stats; delete s.match.turnAt;
    const c = cleanState(s, 'SALA')!;
    expect(c.banned).toEqual([]);
    expect(c.config.guide).toBe('parcial');
    expect(c.match!.stats[0].shots).toBe(0);
  });

  it('valores trocados ao acaso nunca derrubam a sala', () => {
    const base = wire(played('bola8', 6));
    const junk: unknown[] = [null, undefined, -1, 1e308, 'x'.repeat(5000), '__proto__', [], {}, true, NaN, { toString: 1 }];
    let seed = 7;
    const r = () => (seed = (Math.imul(seed, 48271) >>> 0) % 2147483647) / 2147483647;
    let passed = 0;
    for (let k = 0; k < 1500; k++) {
      const s = structuredClone(base) as unknown as Record<string, any>;
      let o: any = s;
      for (let d = 0; d < 6; d++) {
        const keys = Object.keys(o), key = keys[Math.floor(r() * keys.length)];
        if (key === undefined) break;
        if (o[key] && typeof o[key] === 'object' && r() < 0.75) o = o[key];
        else { o[key] = junk[Math.floor(r() * junk.length)]; break; }
      }
      const c = cleanState(s, 'SALA');
      if (!c) continue;
      passed++;
      tick(c, 5e6, rand);
      go(c, 'pa', { t: 'chat', text: 'oi' }, 5e6);
      go(c, 'pb', { t: 'concede' }, 5e6);
    }
    expect(passed).toBeGreaterThan(50);
  });

  it('recusa pedidos malformados', () => {
    const bad: unknown[] = [
      null, 'x', {}, { t: 'x' }, { t: 'sit', seat: 'length' }, { t: 'sit', seat: 2 }, { t: 'bot', seat: 0, level: 'toString' }, { t: 'sub', level: '__proto__' },
      { t: 'chat', text: { a: 1 } }, { t: 'radio', op: { o: 'add', vid: '"><script>', title: '' } }, { t: 'radio', op: { o: 'seek', id: 'a', pos: Infinity } },
      { t: 'shot', match: 'm', no: 1, input: { shot: { dx: 1, dy: 1, speed: 3, a: 0, b: 0, ce: 1, se: 0 }, cue: null, pocket: null } },
      { t: 'shot', match: 'm', no: 1, input: { shot: { dx: 1, dy: 0, speed: 3, a: 0, b: 0, ce: 1, se: 0 }, cue: { x: NaN, y: 0 }, pocket: null } },
      { t: 'shot', match: 'm', no: 1, input: { shot: { dx: 1, dy: 0, speed: 300, a: 0, b: 0, ce: 1, se: 0 }, cue: null, pocket: 9 } },
    ];
    for (const b of bad) expect(cleanIntent(b)).toBeNull();
    expect(cleanAim({ no: 1, dx: 5, dy: 0, a: 0, b: 0, el: 0, pw: 0, cue: null, pk: null })).toBeNull();
    expect(cleanAim({ no: 1, dx: 1, dy: 0, a: 0, b: 0, el: 0, pw: 0, cue: null, pk: null })).not.toBeNull();
  });

  it('removido não volta, e a conversa segura enxurrada', () => {
    const s = played('bola8', 0);
    go(s, 'pc', { t: 'join', nick: 'C', hue: 1 }, 5);
    expect(go(s, 'pc', { t: 'kick', id: 'pb' }, 6)).toMatch(/anfitrião/);
    for (let i = 0; i < 6; i++) expect(go(s, 'pc', { t: 'chat', text: `m${i}` }, 10)).toBeNull();
    expect(go(s, 'pc', { t: 'chat', text: 'demais' }, 11)).toMatch(/calma/);
    expect(go(s, 'pc', { t: 'chat', text: 'agora sim' }, 9000)).toBeNull();
    go(s, 'pa', { t: 'kick', id: 'pc' }, 9001);
    expect(go(s, 'pc', { t: 'join', nick: 'C', hue: 1 }, 9002)).toMatch(/removeu/);
  });

  it('aviso falso de fim não pula a música', () => {
    const s = played('bola8', 0), id = s.radio.current!.id;
    go(s, 'pa', { t: 'radio', op: { o: 'info', id, title: '', dur: 200 } }, 10);
    go(s, 'pb', { t: 'radio', op: { o: 'ended', id } }, 20_000);
    expect(s.radio.current?.id).toBe(id);
    go(s, 'pb', { t: 'radio', op: { o: 'ended', id } }, 201_000);
    expect(s.radio.current).toBeNull();
  });
});

describe('identidade', () => {
  it('assina, confere, sobrevive ao armazenamento e recusa falsificação', async () => {
    const { who, stored } = await createIdentity(), other = (await createIdentity()).who;
    const again = await loadIdentity(wire(stored));
    expect(again.id).toBe(who.id);
    expect(await idOf(again.pub)).toBe(who.id);
    const v = new Verifier(), sig = await sign(again, 'tacada');
    expect(await v.check(who.pub, sig, 'tacada')).toBe(who.id);
    expect(await v.check(who.pub, sig, 'tacada!')).toBeNull();
    // Assinar com a própria chave e dizer que é outro: o id devolvido é o de quem assinou.
    expect(await v.check(other.pub, sig, 'tacada')).toBeNull();
    expect(await v.check(other.pub, await sign(other, 'tacada'), 'tacada')).not.toBe(who.id);
  });
  it('mensagem repetida ou antiga demais não vale', () => {
    const w = new Replay();
    expect([w.fresh(1), w.fresh(3), w.fresh(2), w.fresh(3), w.fresh(NaN)]).toEqual([true, true, true, false, false]);
    for (let i = 4; i < 3000; i++) expect(w.fresh(i)).toBe(true);
    expect(w.fresh(1)).toBe(false);
    expect(w.fresh(2700)).toBe(false);
  });
  it('balde segura enxurrada e se recupera', () => {
    const b = new Bucket(5, 2);
    expect(Array.from({ length: 7 }, () => b.take(1000)).filter(Boolean)).toHaveLength(5);
    expect(b.take(2000)).toBe(true);
  });
});
