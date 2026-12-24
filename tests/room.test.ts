import { describe, expect, it } from 'vitest';
import { AUTO_WO, CLAIM_AFTER, member, newer, newRoom, presence, reduce, successors, tick, type Intent, type RoomState } from '../src/room/state';

const r = () => 0.42;
const go = (s: RoomState, from: string, i: Intent, now: number) => reduce(s, from, i, now, r);
function table(...names: string[]) {
  const s = newRoom('SALA', names[0], 0);
  names.forEach((n, i) => go(s, n, { t: 'join', nick: n, hue: 1 }, i));
  return s;
}
const all = (s: RoomState) => new Set(s.members.filter((m) => !m.bot).map((m) => m.id));

describe('sala', () => {
  it('os dois primeiros sentam, o resto assiste e entra na fila', () => {
    const s = table('a', 'b', 'c', 'd');
    expect(s.seats).toEqual(['a', 'b']);
    go(s, 'c', { t: 'queue', on: true }, 5);
    go(s, 'd', { t: 'queue', on: true }, 6);
    go(s, 'c', { t: 'queue', on: true }, 7);
    expect(s.queue).toEqual(['d', 'c']);
    expect(go(s, 'c', { t: 'start' }, 8)).toMatch(/mesa/);
    expect(go(s, 'a', { t: 'start' }, 8)).toBeNull();
    expect(s.phase).toBe('playing');
  });
  it('linha de fora: vencedor fica, perdedor vai para o fim da fila', () => {
    const s = table('a', 'b', 'c', 'd');
    go(s, 'c', { t: 'queue', on: true }, 5);
    go(s, 'd', { t: 'queue', on: true }, 6);
    go(s, 'a', { t: 'start' }, 10);
    go(s, 'a', { t: 'concede' }, 100);
    expect([s.phase, s.result!.winner, s.nextAt]).toEqual(['result', 'b', 12100]);
    expect(tick(s, 12000, r)).toBe(false);
    tick(s, 12200, r);
    expect(s.seats).toEqual(['c', 'b']);
    expect(s.queue).toEqual(['d', 'a']);
    expect(s.phase).toBe('playing');
    expect(s.match!.players[s.match!.game.breaker]).toBe('b');
  });
  it('revanche exige os dois e é bloqueada se houver fila', () => {
    const s = table('a', 'b', 'c');
    go(s, 'a', { t: 'start' }, 1);
    go(s, 'a', { t: 'concede' }, 2);
    go(s, 'a', { t: 'rematch' }, 3);
    expect(s.phase).toBe('result');
    go(s, 'c', { t: 'queue', on: true }, 4);
    expect(go(s, 'b', { t: 'rematch' }, 5)).toMatch(/fila/);
    go(s, 'c', { t: 'queue', on: false }, 6);
    go(s, 'b', { t: 'rematch' }, 7);
    expect(s.phase).toBe('playing');
  });
  it('queda pausa o relógio; a volta devolve o tempo', () => {
    const s = table('a', 'b');
    go(s, 'a', { t: 'start' }, 0);
    const dl = s.match!.deadline!;
    presence(s, new Set(['a']), 1000);
    tick(s, 1000, r);
    expect(s.match!.pausedAt).toBe(1000);
    expect(tick(s, dl + 5000, r)).toBe(false);
    presence(s, all(s), 21000);
    tick(s, 21000, r);
    expect(s.match!.pausedAt).toBeNull();
    expect(s.match!.deadline).toBe(dl + 20000);
  });
  it('W.O. pedido depois da tolerância e automático no limite', () => {
    const s = table('a', 'b');
    go(s, 'a', { t: 'start' }, 0);
    presence(s, new Set(['a']), 1000);
    tick(s, 1000, r);
    expect(go(s, 'a', { t: 'claim' }, 5000)).toMatch(/espere/);
    const t = structuredClone(s);
    expect(go(s, 'a', { t: 'claim' }, 1001 + CLAIM_AFTER)).toBeNull();
    expect(s.result).toMatchObject({ winner: 'a', reason: 'walkover' });
    tick(t, 1100 + AUTO_WO, r);
    expect(t.result).toMatchObject({ winner: 'a', reason: 'walkover' });
  });
  it('bot substitui quem caiu e devolve o lugar na volta', () => {
    const s = table('a', 'b');
    go(s, 'a', { t: 'start' }, 0);
    presence(s, new Set(['a']), 1000);
    tick(s, 1000, r);
    go(s, 'a', { t: 'sub', level: 'boteco' }, 2000);
    expect([member(s, 'b')!.auto, s.match!.pausedAt]).toEqual(['boteco', null]);
    presence(s, all(s), 3000);
    expect(member(s, 'b')!.auto).toBeNull();
  });
  it('sair no meio dá a vitória ao outro; os dois sumindo encerra sem vencedor', () => {
    const s = table('a', 'b');
    go(s, 'a', { t: 'start' }, 0);
    go(s, 'b', { t: 'leave' }, 10);
    expect(s.result!.winner).toBe('a');
    const t = table('a', 'b', 'c');
    go(t, 'a', { t: 'start' }, 0);
    presence(t, new Set(['c']), 10);
    tick(t, 20, r);
    tick(t, 20 + AUTO_WO, r);
    expect([t.phase, t.result!.winner]).toEqual(['result', null]);
  });
  it('relógio esgotado passa a vez', () => {
    const s = table('a', 'b');
    go(s, 'a', { t: 'start' }, 0);
    const turn = s.match!.game.turn;
    tick(s, s.match!.deadline! + 1300, r);
    expect(s.match!.game.turn).not.toBe(turn);
  });
  it('bot completa a mesa e aceita revanche', () => {
    const s = table('a');
    go(s, 'a', { t: 'bot', seat: 1, level: 'clube' }, 1);
    go(s, 'a', { t: 'start' }, 2);
    go(s, 'a', { t: 'concede' }, 3);
    go(s, 'a', { t: 'rematch' }, 4);
    expect(s.phase).toBe('playing');
  });
  it('sucessão e resolução de cópias divergentes', () => {
    const s = table('a', 'b', 'c');
    expect(successors(s)).toEqual(['b', 'c']);
    go(s, 'a', { t: 'start' }, 1);
    const x = structuredClone(s), y = structuredClone(s);
    x.epoch = 2; x.host = 'b';
    expect([newer(x, s), newer(s, x)]).toEqual([true, false]);
    y.match!.shotNo++; y.rev++;
    expect([newer(y, x), newer(x, y)]).toEqual([true, false]);
    y.epoch = 1;
    expect(newer(s, s)).toBe(false);
  });
  it('não se manda na partida alheia', () => {
    const s = table('a', 'b', 'c');
    go(s, 'a', { t: 'start' }, 1);
    const input = { shot: { dx: 1, dy: 0, speed: 3, a: 0, b: 0, ce: 1, se: 0 }, cue: null, pocket: null, safety: false, push: false };
    expect(go(s, 'c', { t: 'shot', match: s.match!.id, no: 1, input }, 2)).toMatch(/assistindo/);
    const off = s.match!.players[s.match!.game.turn ? 0 : 1];
    expect(go(s, off, { t: 'shot', match: s.match!.id, no: 1, input }, 2)).toMatch(/vez/);
    expect(go(s, 'c', { t: 'config', patch: { mode: 'bola9' } }, 2)).toMatch(/anfitrião/);
    expect(go(s, 'x', { t: 'chat', text: 'oi' }, 2)).toMatch(/sala/);
  });
});

describe('rádio', () => {
  const vid = 'dQw4w9WgXcQ';
  it('toca o primeiro, enfileira, reordena, pula e pausa sem perder a posição', () => {
    const s = table('a', 'b');
    for (const t of ['1', '2', '3', '4']) go(s, 'b', { t: 'radio', op: { o: 'add', vid, title: t } }, 1000);
    expect([s.radio.current!.title, s.radio.queue.map((q) => q.title)]).toEqual(['1', ['2', '3', '4']]);
    go(s, 'a', { t: 'radio', op: { o: 'move', id: s.radio.queue[2].id, to: 0 } }, 1100);
    expect(s.radio.queue.map((q) => q.title)).toEqual(['4', '2', '3']);
    go(s, 'a', { t: 'radio', op: { o: 'pause', on: true } }, 5000);
    go(s, 'a', { t: 'radio', op: { o: 'pause', on: false } }, 9000);
    expect(9000 - s.radio.startedAt).toBe(5000 - 1800);
    const id = s.radio.current!.id;
    go(s, 'a', { t: 'radio', op: { o: 'ended', id } }, 9100);
    go(s, 'b', { t: 'radio', op: { o: 'ended', id } }, 9150);
    expect(s.radio.current!.title).toBe('4');
    expect(go(s, 'a', { t: 'radio', op: { o: 'add', vid: '<script>', title: '' } }, 1)).toMatch(/inválido/);
  });
  it('modo anfitrião restringe controles, não os pedidos', () => {
    const s = table('a', 'b');
    go(s, 'a', { t: 'config', patch: { radio: 'anfitriao' } }, 1);
    expect(go(s, 'b', { t: 'radio', op: { o: 'add', vid, title: 'x' } }, 2)).toBeNull();
    expect(go(s, 'b', { t: 'radio', op: { o: 'skip', id: s.radio.current!.id } }, 2)).toMatch(/anfitrião/);
  });
});
