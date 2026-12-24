import { describe, expect, it } from 'vitest';
import { champion, nextGame } from '../src/room/cup';
import { endingFor } from '../src/room/ending';
import { cleanEmote, EMOTES } from '../src/room/emotes';
import { cleanIntent, cleanState } from '../src/room/guard';
import { AUTO_WO, member, newRoom, presence, reduce, sideOf, tick, wonBy, type Intent, type RoomState } from '../src/room/state';

let k = 0;
const r = () => (k = (k * 16807 + 11) % 2147483647) / 2147483647;
const go = (s: RoomState, from: string, i: Intent, now: number) => reduce(s, from, i, now, r);
const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
function table(n: number, format: 'solo' | 'duplas' | 'copa4' | 'copa8') {
  const s = newRoom('SALA', 'a', 0);
  go(s, 'a', { t: 'join', nick: 'a', hue: 1 }, 0);
  expect(go(s, 'a', { t: 'config', patch: { format } }, 0)).toBeNull();
  NAMES.slice(1, n).forEach((x, i) => go(s, x, { t: 'join', nick: x, hue: 1 }, i));
  return s;
}
const same = (s: RoomState) => expect(cleanState(JSON.parse(JSON.stringify(s)), s.code)).not.toBeNull();
const late = (s: RoomState) => { const m = s.match!; tick(s, m.deadline! + 1300, r); };

describe('duplas', () => {
  it('quatro sentam, os parceiros se revezam a cada entrada', () => {
    const s = table(5, 'duplas');
    expect([s.seats, s.mates]).toEqual([['a', 'b'], ['c', 'd']]);
    expect(go(s, 'a', { t: 'start' }, 10)).toBeNull();
    expect(s.match!.teams).toEqual([['a', 'c'], ['b', 'd']]);
    expect([sideOf(s, 'a'), sideOf(s, 'c'), sideOf(s, 'd'), sideOf(s, 'e')]).toEqual([0, 0, 1, null]);
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) { const m = s.match!; if (m.game.pending) break; seen.push(m.players[m.game.turn]); late(s); same(s); }
    expect(seen.length).toBeGreaterThan(3);
    const one = seen.filter((x) => 'ac'.includes(x)), two = seen.filter((x) => 'bd'.includes(x));
    for (const l of [one, two]) for (let i = 1; i < l.length; i++) expect(l[i]).not.toBe(l[i - 1]);
  });
  it('só quem está com o taco joga', () => {
    const s = table(4, 'duplas');
    go(s, 'a', { t: 'start' }, 10);
    const m = s.match!, t = m.teams![m.game.turn], off = t.find((x) => x !== m.players[m.game.turn])!;
    const input = { shot: { dx: 1, dy: 0, speed: 1, a: 0, b: 0, ce: 1, se: 0 }, pocket: null } as never;
    expect(go(s, off, { t: 'shot', match: m.id, no: m.shotNo + 1, input }, 3000)).toMatch(/parceiro/);
  });
  it('se um da dupla cai, o parceiro assume; se os dois caem, a partida pausa', () => {
    const s = table(4, 'duplas');
    go(s, 'a', { t: 'start' }, 10);
    const m = s.match!, side = m.game.turn, [x, y] = m.teams![side], on = new Set(['a', 'b', 'c', 'd']);
    on.delete(m.players[side]); presence(s, on, 100); tick(s, 110, r);
    expect(m.pausedAt).toBeNull();
    expect(on.has(m.players[side])).toBe(true);
    on.delete(x); on.delete(y); presence(s, on, 120); tick(s, 130, r);
    expect(m.pausedAt).toBe(130);
    tick(s, 130 + AUTO_WO + 200, r);
    expect([s.phase, s.result!.winners]).toEqual(['result', m.teams![side ? 0 : 1]]);
    same(s);
  });
  it('sair no meio deixa o parceiro sozinho; o segundo a sair entrega', () => {
    const s = table(4, 'duplas');
    go(s, 'a', { t: 'start' }, 10);
    go(s, 'd', { t: 'leave' }, 20);
    expect([s.phase, s.match!.teams![1]]).toEqual(['playing', ['b']]);
    same(s);
    go(s, 'b', { t: 'leave' }, 30);
    expect([s.phase, wonBy(s.result!, 'a'), wonBy(s.result!, 'c')]).toEqual(['result', true, true]);
    same(s);
  });
  it('a fila entra de dois em dois contra a dupla que venceu', () => {
    const s = table(7, 'duplas');
    for (const x of ['e', 'f', 'g']) go(s, x, { t: 'queue', on: true }, 5);
    go(s, 'a', { t: 'start' }, 10);
    go(s, 'a', { t: 'concede' }, 100);
    expect(s.result!.winners).toEqual(['b', 'd']);
    tick(s, s.nextAt! + 1, r);
    expect([s.seats, s.mates, s.queue]).toEqual([['e', 'b'], ['f', 'd'], ['g', 'a', 'c']]);
    expect(s.phase).toBe('playing');
  });
  it('se um dos vencedores vai embora, a fila completa a dupla', () => {
    const s = table(6, 'duplas');
    for (const x of ['e', 'f']) go(s, x, { t: 'queue', on: true }, 5);
    go(s, 'a', { t: 'start' }, 10);
    go(s, 'a', { t: 'concede' }, 100);
    go(s, 'd', { t: 'leave' }, 200);
    tick(s, s.nextAt! + 1, r);
    const on = [...s.seats, ...s.mates];
    expect(new Set(on).size).toBe(4);
    expect(on).toEqual(expect.arrayContaining(['b', 'e', 'f']));
    expect(s.phase).toBe('playing');
    same(s);
  });
  it('bots completam a dupla e voltar para 1 contra 1 devolve os parceiros', () => {
    const s = table(1, 'duplas');
    go(s, 'a', { t: 'bot', seat: 1, level: 'clube' }, 1); go(s, 'a', { t: 'bot', seat: 0, level: 'boteco', mate: true }, 1); go(s, 'a', { t: 'bot', seat: 1, level: 'iniciante', mate: true }, 1);
    expect(go(s, 'a', { t: 'start' }, 2)).toBeNull();
    go(s, 'a', { t: 'concede' }, 3); go(s, 'a', { t: 'config', patch: { format: 'solo' } }, 4);
    expect([s.mates, s.members.length, s.phase]).toEqual([[null, null], 2, 'lobby']);
    const q = table(4, 'duplas'); go(q, 'a', { t: 'config', patch: { format: 'solo' } }, 4);
    expect([q.seats, q.queue]).toEqual([['a', 'b'], ['c', 'd']]);
  });
});

describe('campeonato', () => {
  const run = (s: RoomState, from = 1000) => {
    let now = from, games = 0;
    while (games < 12) {
      if (s.phase === 'playing') {
        const p = s.match!.players, human = p.find((x) => !member(s, x)?.bot)!;
        expect(human).toBeTruthy();
        // Quem perde é o último a chegar; contra bot, a pessoa desiste metade das vezes.
        const loser = p.every((x) => !member(s, x)?.bot) ? [...p].sort().at(-1)! : human;
        go(s, loser, { t: 'concede' }, (now += 5000)); games++; same(s);
      } else if (s.nextAt !== null) tick(s, (now = s.nextAt + 1), r);
      else break;
    }
    return games;
  };
  it('oito pessoas: sete partidas e um campeão', () => {
    const s = table(9, 'copa8');
    expect(go(s, 'a', { t: 'start' }, 10)).toBeNull();
    same(s);
    expect(s.cup!.people.map((p) => p.id).sort()).toEqual(NAMES.slice(0, 8));
    expect(go(s, 'i', { t: 'queue', on: true }, 20)).toMatch(/campeonato/);
    expect(run(s)).toBe(7);
    expect([champion(s.cup!)!.id, s.phase, s.nextAt]).toEqual(['a', 'result', null]);
    go(s, 'a', { t: 'endcup' }, 9e6);
    expect([s.cup, s.phase, s.seats]).toEqual([null, 'lobby', ['a', 'b']]);
    expect(go(s, 'a', { t: 'start' }, 9e6 + 1)).toBeNull();
  });
  it('sozinho contra bots: as partidas entre bots se resolvem na hora', () => {
    const s = table(1, 'copa8');
    expect(go(s, 'a', { t: 'start' }, 10)).toBeNull();
    expect(s.cup!.people.filter((p) => p.bot)).toHaveLength(7);
    expect(new Set(s.cup!.people.map((p) => p.nick)).size).toBe(8);
    expect(run(s)).toBe(1);
    expect(champion(s.cup!)!.bot).toBeTruthy();
    expect(nextGame(s.cup!)).toBeNull();
    go(s, 'a', { t: 'endcup' }, 9e6);
    expect(s.members.map((m) => m.id)).toEqual(['a']);
    same(s);
  });
  it('quem saiu perde a vaga e a chave anda; se todos somem, ela termina', () => {
    const s = table(4, 'copa4');
    go(s, 'a', { t: 'start' }, 10);
    const [x, y] = s.match!.players, rest = ['a', 'b', 'c', 'd'].filter((q) => q !== x && q !== y);
    go(s, rest[0], { t: 'leave' }, 20);
    go(s, x, { t: 'leave' }, 30);
    expect(s.phase).toBe('result');
    tick(s, s.nextAt! + 1, r);
    expect([s.phase, new Set(s.match!.players)]).toEqual(['playing', new Set([y, rest[1]])]);
    same(s);
    go(s, y, { t: 'leave' }, 90000);
    expect([champion(s.cup!)!.id, s.nextAt]).toEqual([rest[1], null]);
    same(s);
  });
  it('não muda regras, lugares nem formato com a chave andando', () => {
    const s = table(4, 'copa4');
    go(s, 'a', { t: 'start' }, 10); go(s, s.match!.players[0], { t: 'concede' }, 100);
    go(s, 'a', { t: 'config', patch: { format: 'solo', mode: 'bola9' } }, 110);
    expect([s.config.format, s.config.mode]).toEqual(['copa4', 'bola8']);
    for (const i of [{ t: 'rematch' }, { t: 'sit', seat: 0 }, { t: 'bot', seat: 0, level: 'clube' }] as Intent[]) expect(go(s, 'a', i, 120)).toBeTruthy();
    expect(go(s, s.seats[0]!, { t: 'stand' }, 125)).toMatch(/campeonato/);
    expect(go(s, 'b', { t: 'endcup' }, 130)).toMatch(/anfitrião/);
  });
});

describe('mensagens novas', () => {
  it('recusa chave, dupla, formato e reação malformados', () => {
    const s = table(4, 'copa4'); go(s, 'a', { t: 'start' }, 10);
    const bad = (f: (x: RoomState) => void) => { const c = JSON.parse(JSON.stringify(s)) as RoomState; f(c); expect(cleanState(c, c.code) === null).toBe(true); };
    bad((c) => { c.cup!.rounds[1] = [9, null]; }); bad((c) => { c.cup!.rounds.pop(); }); bad((c) => { c.cup!.people.pop(); }); bad((c) => { c.match!.teams = [[], ['b']]; }); bad((c) => { c.match!.teams = [['x'], ['y']]; });
    expect(cleanIntent({ t: 'config', patch: { format: 'copa16' } })).toBeNull();
    expect(cleanIntent({ t: 'sit', seat: 1, mate: true })).toEqual({ t: 'sit', seat: 1, mate: true });
    expect([cleanEmote(0), cleanEmote(EMOTES.length), cleanEmote('1'), cleanEmote(-1), cleanEmote(1.5)]).toEqual([0, null, null, null, null]);
  });
  it('aceita sala de versão antiga, sem os campos novos', () => {
    const c = JSON.parse(JSON.stringify(table(2, 'solo'))) as Record<string, unknown>;
    delete c.cup; delete c.mates; delete (c.config as Record<string, unknown>).format;
    const s = cleanState(c, 'SALA')!;
    expect([s.cup, s.mates, s.config.format]).toEqual([null, [null, null], 'solo']);
  });
});

describe('música do fim', () => {
  const over = (raceTo: number) => { const s = table(3, 'solo'); go(s, 'a', { t: 'config', patch: { raceTo } }, 0); go(s, 'a', { t: 'start' }, 10); go(s, 'b', { t: 'concede' }, 20); return s; };
  it('quem ganha, quem perde e quem assiste ouvem a sua', () => {
    const s = over(1);
    expect(endingFor(s, 'a')).toEqual({ cue: 'win', won: true });
    expect(endingFor(s, 'b')).toEqual({ cue: 'lose', won: false });
    expect(endingFor(s, 'c')).toEqual({ cue: 'win', won: false });
  });
  it('confronto de várias partidas fecha com a música de título', () => {
    const s = over(3);
    expect(endingFor(s, 'a')?.cue).toBe('title');
    expect(endingFor(s, 'b')?.cue).toBe('lose');
  });
  it('em andamento ou sem vencedor, nada toca', () => {
    const s = table(2, 'solo');
    go(s, 'a', { t: 'start' }, 10);
    expect(endingFor(s, 'a')).toBeNull();
    const e = over(1); e.result!.winner = null;
    expect(endingFor(e, 'a')).toBeNull();
  });
});
