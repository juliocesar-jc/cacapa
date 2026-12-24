import { describe, expect, it } from 'vitest';
import { BotTalk, replier, topicOf } from '../src/ai/talk';
import { rng } from '../src/rules/common';
import { newRoom, reduce, type BotLevel, type RoomState } from '../src/room/state';

function table(level: BotLevel = 'boteco', people = 1) {
  const s: RoomState = newRoom('SALA', 'a', 0);
  const rand = rng(3);
  reduce(s, 'a', { t: 'join', nick: 'Ana', hue: 1 }, 0, rand);
  reduce(s, 'a', { t: 'bot', seat: 1, level }, 0, rand);
  if (people > 1) reduce(s, 'b', { t: 'join', nick: 'Beto', hue: 1 }, 0, rand);
  const talk = new BotTalk({ act: (who, i) => reduce(s, who, i, clock.t, rand), rand });
  const clock = { t: 1000 };
  const run = (ms: number) => { for (const e = clock.t + ms; clock.t < e; clock.t += 250) talk.step(s, clock.t); };
  run(500);
  const ask = (text: string, from = 'a') => {
    reduce(s, from, { t: 'chat', text }, clock.t, rand);
    const n = s.chat.length;
    run(6000);
    return s.chat.slice(n).filter((c) => !c.sys).map((c) => c.text);
  };
  return { s, ask, run, rand, clock };
}

describe('bot na conversa', () => {
  it('entende a intenção, com ou sem acento', () => {
    expect(['Oi!', 'me dá uma DICA', 'qual o placar?', 'pula essa música', 'você é um robô?', 'kkkkkk', 'que tacada linda', 'joga logo', 'xablau'].map(topicOf))
      .toEqual(['oi', 'dica', 'placar', 'pula', 'quemebot', 'risada', 'elogio', 'demora', 'nada']);
  });
  it('responde uma vez a cada mensagem, sem repetir a fala, em todos os níveis', () => {
    for (const l of ['iniciante', 'boteco', 'clube', 'profissional'] as BotLevel[]) {
      const t = table(l), said: string[] = [];
      for (const q of ['oi', 'tudo bem?', 'vou te ganhar', 'aham', 'sei', 'xablau']) { const r = t.ask(q); expect(r).toHaveLength(1); said.push(r[0]); }
      expect(new Set(said).size).toBe(said.length);
      expect(said.join()).not.toMatch(/[{}]|undefined/);
    }
  });
  it('dá dica real e placar durante a partida', () => {
    const t = table();
    reduce(t.s, 'a', { t: 'start' }, t.clock.t, t.rand);
    const g = t.s.match!.game;
    Object.assign(g, { phase: 'play', inHand: null, turn: t.s.match!.players.indexOf('a'), groups: ['a', 'b'] });
    g.balls = [{ id: 0, x: 0.5, y: 0.1 }, { id: 3, x: 0.95, y: 0.42 }, { id: 11, x: 0.95, y: -0.42 }, { id: 8, x: -1, y: 0 }];
    t.run(8000);
    expect(t.ask('me dá uma dica?')[0]).toMatch(/Olha a (3|11) na caçapa/);
    expect(t.ask('quanto tá o placar?')[0]).toMatch(/Faltam 1 pra mim e 1/);
  });
  it('pula a música quando pedem', () => {
    const t = table();
    for (const vid of ['aaaaaaaaaaa', 'bbbbbbbbbbb']) reduce(t.s, 'a', { t: 'radio', op: { o: 'add', vid, title: vid } }, t.clock.t, t.rand);
    t.ask('pula essa música');
    expect(t.s.radio.current?.vid).toBe('bbbbbbbbbbb');
  });
  it('não se mete na conversa dos outros, mas atende se for chamado', () => {
    const t = table('boteco', 2);
    expect(t.ask('Beto, viu o jogo?')).toEqual([]);
    expect(t.ask('Cida, viu o jogo?')).toHaveLength(1);
    t.s.config.botTalk = false;
    expect(replier(t.s, { by: 'a', text: 'Cida?' })).toBeNull();
    expect(t.ask('Cida, tá aí?')).toEqual([]);
  });
});
