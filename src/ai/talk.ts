/**
 * O bot na conversa. Roda só no anfitrião, sem serviço externo: entende a intenção da frase
 * por palavras-chave, responde com o que está acontecendo na mesa e tem um jeito por nível.
 */
import type { Intent, Member, RoomState } from '../room/state';
import { sideOf, teamOf, wonBy } from '../room/state';
import { finalBall, legalTargets, lowest, onFinal, other, remaining, geo, type GameState, type Side } from '../rules';
import { simulate } from '../physics/sim';
import { tableOf } from '../rules';
import { directShots } from './bot';
import { trickOf, type TrickKind } from './magic';
import { MANNERS, VOICES, type Topic } from './voices';

const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/(.)\1{2,}/g, '$1$1');

/** O que a pessoa quis dizer. `vez` e `placar` viram falas diferentes conforme a mesa. */
type Ask = Topic | 'vez' | 'placar';
const RULES: [Ask, RegExp][] = [
  ['pula', /\b(pula|troca|muda|tira|passa)\b.{0,16}\b(musica|som|essa|faixa)\b/],
  ['dica', /\b(dica|ajuda|conselho|sugere|sugestao|qual (bola|jogo|jogar)|o que (eu )?(faco|jogo)|que bola)\b/],
  ['idolo', /\b(baianinho|rui chapeu|maior jogador|melhor do mundo|idolo)\b/],
  ['truque', /\b(bruxaria|bruxo|efeito|curva|masse|de tabela|combinada|firula|jogada bonita|mostra (uma|alguma)|truque|magica)\b/],
  ['quemebot', /\b(bot|robo|ia|maquina|humano|gente de verdade|pessoa de verdade|inteligencia artificial|chatgpt)\b/],
  ['placar', /\b(placar|quanto (ta|esta)|ganhando|perdendo|pontos)\b/],
  ['vez', /\b(vez de quem|quem (joga|e a vez)|minha vez|sua vez|de quem)\b/],
  ['minhas', /\b(minhas? bolas?|qual (e )?(a )?minha|lisas?|listradas?|pares|impares|bola da vez)\b/],
  ['regra', /\b(regra|pode isso|vale isso|como joga|e falta|castigo)\b/],
  ['revanche', /\b(revanche|de novo|mais uma|outra partida|bora outra)\b/],
  ['demora', /\b(demora|anda logo|joga logo|vai logo|rapido|ta dormindo|travou|lerdo|devagar)\b/],
  ['xinga', /\b(burro|idiota|lixo|horrivel|ruim|bosta|merda|porra|caralho|fdp|otario|trouxa|nojent[oa]|pqp|vsf|cala a boca|noob)\b/],
  ['provoca', /\b(vou (te )?(ganhar|vencer|destruir|amassar)|ja era|voce vai perder|fraco|medo|chora|ganho de voce|fregues|pato)\b/],
  ['elogio', /\b(boa|bonita|linda|show|mandou bem|parabens|joga muito|top|brabo|craque|golaco|que tacada|incrivel|gostei)\b/],
  ['sorte', /\b(sorte|cagada|cagou|sortudo|roubad[oa]|trapaca|hack)\b/],
  ['desculpa', /\b(desculpa|foi mal|perdao|sem querer)\b/],
  ['obrigado', /\b(obrigad[oa]|valeu|vlw|brigad[oa])\b/],
  ['musica', /\b(musica|som|radio|tocando|playlist|banda)\b/],
  ['aposta', /\b(aposta|valendo|dinheiro|reais|pix)\b/],
  ['cerveja', /\b(cerveja|breja|gelada|cachaca|chopp?|bebida|beber|bar)\b/],
  ['amor', /\b(te amo|namora|casa comigo|gato|gata|lindo)\b/],
  ['facil', /\b(facil|molezinha|moleza)\b/], ['dificil', /\b(dificil|impossivel|complicado)\b/],
  ['nome', /\b(seu nome|quem e voce|como (voce )?se chama)\b/],
  ['tudobem', /\b(tudo (bem|bom|certo)|como (vai|voce esta|cê ta)|beleza\?)/],
  ['tchau', /\b(tchau|falou|flw|ate mais|to indo|vou sair|adeus)\b/],
  ['oi', /^(oi+e?|ola|opa|eai|e ai|salve|fala|bom dia|boa tarde|boa noite|hey|hello)\b/],
  ['risada', /(\b(kk+|haha|hehe|rsrs|lol)|kkk|😂|🤣)/],
];

export function topicOf(text: string): Ask {
  const t = fold(text);
  for (const [k, r] of RULES) if (r.test(t)) return k;
  return /\?\s*$/.test(t) ? 'pergunta' : 'nada';
}

const bots = (s: RoomState) => s.members.filter((m) => m.bot && (s.seats.includes(m.id) || s.mates.includes(m.id)));

/** Bot que deve responder a esta mensagem, ou null. Vale também para o "digitando" na tela. */
export function replier(s: RoomState, msg: { by: string; text: string; sys?: boolean }): Member | null {
  if (msg.sys || !s.config.botTalk) return null;
  const list = bots(s), from = s.members.find((m) => m.id === msg.by);
  if (!list.length || !from || from.bot) return null;
  const t = fold(msg.text);
  const called = list.find((b) => fold(b.nick).split(' ').some((w) => w.length > 2 && t.includes(w)));
  if (called) return called;
  const people = s.members.filter((m) => !m.bot && m.online);
  const rival = list.find((b) => s.seats.includes(from.id) && b.id !== from.id) ?? null;
  if (people.length === 1) return rival ?? list[0];
  // Com mais gente na sala, só entra na conversa se falarem com ele.
  return /\b(bot|robo)\b/.test(t) ? rival ?? list[0] : null;
}

const NAMES7 = ['', 'vermelha', 'amarela', 'verde', 'marrom', 'azul', 'rosa', 'preta'];
const ball = (g: GameState, id: number) => (g.mode === 'brasileira' ? NAMES7[id] : `${id}`);

/** Dica de verdade: a tacada direta mais fácil de quem está na vez. */
function hint(g: GameState): string | null {
  const cue = g.balls.find((b) => b.id === 0);
  if (!cue || g.phase !== 'play') return null;
  const best = directShots(g, cue, legalTargets(g))[0];
  return best ? `Olha a ${ball(g, best.target)} na caçapa do ${geo(g.mode).pockets[best.pocket].name}.${best.ease < 0.05 ? ' É difícil, mas dá.' : ''}` : null;
}

function goal(g: GameState, side: Side): string {
  if (g.mode === 'bola9') return `é sempre a menor primeiro, agora a ${lowest(g)}.`;
  if (g.mode === 'brasileira') return `a bola da vez é a ${ball(g, lowest(g))}.`;
  const grp = g.groups[side];
  if (!grp) return `mesa aberta, vale qualquer uma menos a ${finalBall(g.mode)}.`;
  if (onFinal(g, side)) return `só falta a ${finalBall(g.mode)}.`;
  const l = remaining(g, grp);
  return `suas bolas são ${l.slice(0, 7).join(', ')}.`;
}

/** Placar em uma frase e quem está na frente (1 = o bot, 0 = igual). */
function scoreLine(s: RoomState, me: Side): { text: string; lead: number } | null {
  const m = s.match!, g = m.game, him = other(me);
  if (g.mode === 'brasileira') return { text: `Tá ${g.score[me]} pra mim e ${g.score[him]} pra você.`, lead: Math.sign(g.score[me] - g.score[him]) };
  if (s.config.raceTo > 1 && g.mode === 'bola9') return { text: `${m.wins[me]} a ${m.wins[him]} em partidas, contando de mim pra você.`, lead: Math.sign(m.wins[me] - m.wins[him]) };
  const a = g.groups[me], b = g.groups[him];
  if (g.mode === 'bola9' || !a || !b) return null;
  const x = remaining(g, a).length, y = remaining(g, b).length;
  return { text: `Faltam ${x} pra mim e ${y} pra você.`, lead: Math.sign(y - x) };
}

const TRICKS: Record<TrickKind, string> = {
  tabela: 'tabela', duasTabelas: 'duas tabelas', brancaTabela: 'branca na tabela', combinada: 'combinada', carambola: 'carambola', salto: 'bola pulada', curva: 'curva', dupla: 'duas de uma vez', recuo: 'puxada',
};

export interface TalkPort { act(who: string, i: Intent): string | null; rand(): number }
interface Due { at: number; who: string; text: string; also?: Intent }

export class BotTalk {
  private seen: string | null = null;
  private due: Due | null = null;
  private recent: string[] = [];
  private shot = '';
  private lastSpoke = -9;
  private match = '';
  private phase = '';

  constructor(private port: TalkPort) {}

  step(s: RoomState | null, now: number) {
    if (!s) return;
    if (!s.config.botTalk || !bots(s).length) { this.due = null; this.seen = s.chat.at(-1)?.id ?? ''; return; }
    this.listen(s, now);
    this.watch(s, now);
    const d = this.due;
    if (d && now >= d.at) {
      this.due = null;
      if (!s.members.some((m) => m.id === d.who)) return;
      this.port.act(d.who, { t: 'chat', text: d.text });
      if (d.also) this.port.act(d.who, d.also);
    }
  }

  private listen(s: RoomState, now: number) {
    const last = s.chat.at(-1)?.id ?? '';
    if (this.seen === null) { this.seen = last; return; }
    if (last === this.seen) return;
    const k = s.chat.findIndex((c) => c.id === this.seen);
    this.seen = last;
    // Se mandaram várias de uma vez, responde à última.
    const msg = s.chat.slice(k + 1).filter((c) => now - c.at < 15000 && replier(s, c)).at(-1);
    if (!msg) return;
    const bot = replier(s, msg)!;
    const r = this.answer(s, bot, msg);
    this.due = { at: now + (1100 + Math.min(1900, r.text.length * 24)) * MANNERS[bot.bot!].type + this.port.rand() * 400, who: bot.id, ...r };
  }

  private answer(s: RoomState, bot: Member, msg: { by: string; nick: string; text: string }): { text: string; also?: Intent } {
    // Chamar pelo nome não é falar sobre o nome: "Baianinho, me dá uma dica" é um pedido de dica.
    const own = fold(bot.nick).split(' ').filter((w) => w.length > 2), text = fold(msg.text).split(/\s+/).filter((w) => !own.includes(w.replace(/[^a-z]/g, ''))).join(' ').replace(/^[\s,]+/, '');
    const ask = topicOf(text), me = (sideOf(s, bot.id) ?? -1) as Side;
    const g = s.match && me >= 0 && s.phase === 'playing' ? s.match.game : null, cur = s.radio.current;
    const say = (t: Topic, also: Record<string, string> = {}) => ({ text: this.pick(bot, t, s, msg.nick, also) });
    if (ask === 'dica') {
      if (!g) return say('vezNada');
      if (g.turn === me) return say('dicaMinha');
      const h = hint(g);
      return h ? say('dica', { dica: h }) : say('semDica');
    }
    if (ask === 'vez') return say(!g ? 'vezNada' : g.turn === me ? 'vezMinha' : 'vezSua');
    if (ask === 'placar') {
      const p = g && scoreLine(s, me);
      return p ? say(p.lead > 0 ? 'frente' : p.lead < 0 ? 'atras' : 'igual', { placar: p.text }) : say('semPlacar');
    }
    if (ask === 'pula' && cur && s.config.radio === 'todos') return { ...say('pula'), also: { t: 'radio', op: { o: 'skip', id: cur.id } } };
    if (ask === 'pula' || ask === 'musica') return !cur ? say('semSom') : cur.title && this.port.rand() < 0.6 ? say('tocando', { musica: cur.title.slice(0, 60), quem: cur.by }) : say('musica');
    return say(ask);
  }

  /** Comenta os lances, sem exagerar. */
  private watch(s: RoomState, now: number) {
    const m = s.match;
    if (!m) { this.match = ''; this.phase = s.phase; return; }
    const bot = bots(s).find((b) => sideOf(s, b.id) !== null);
    if (!bot) return;
    const me = sideOf(s, bot.id)!, rival = teamOf(m, other(me)).map((id) => s.members.find((q) => q.id === id)).find((q) => q && !q.bot);
    if (!rival) return;
    const { quiet, chat } = MANNERS[bot.bot!];
    const say = (t: Topic, after: number, also: Record<string, string> = {}) => {
      if (this.due) return;
      this.lastSpoke = m.shotNo;
      this.due = { at: now + after, who: bot.id, text: this.pick(bot, t, s, rival.nick, also) };
    };
    if (this.match !== m.id) {
      const fresh = m.shotNo === 0;
      this.match = m.id; this.phase = s.phase; this.shot = `${m.id}/${m.shotNo}`; this.lastSpoke = -9;
      if (fresh) say('eComeco', 1800);
      return;
    }
    const wait = m.lastShot ? Math.max(0, m.lastShot.at + m.lastShot.dur - now) : 0;
    if (this.phase !== s.phase) {
      this.phase = s.phase;
      if (s.phase === 'result' && s.result?.winner) { this.due = null; say(wonBy(s.result, bot.id) ? 'eGanhei' : 'ePerdi', wait + 2200); }
    }
    const key = `${m.id}/${m.shotNo}`;
    if (key === this.shot) return;
    this.shot = key;
    const l = m.game.last;
    if (!l || !m.lastShot || s.phase !== 'playing') return;
    // Lance do parceiro não é dele: deixa quieto.
    if (m.lastShot.who && l.by === me && m.lastShot.who !== bot.id) return;
    const mine = l.by === me, scratch = l.fouls.includes('scratch') || l.fouls.includes('cueOff'), run = m.stats[l.by].run;
    // Truque é assunto na hora, mesmo que ele tenha acabado de falar.
    const trick = l.potted.length && !l.fouls.length && l.keptTurn ? trickOf(simulate(tableOf(m.game.mode), m.lastShot.before, m.lastShot.input.shot), geo(m.game.mode)) : null;
    if (trick && trick.wow >= 0.55 && m.shotNo - this.lastSpoke >= (mine ? 2 : 1) && this.port.rand() < chat) return say(mine ? 'eTruque' : 'eTruqueDele', wait + 700, { truque: TRICKS[trick.kind] });
    if (m.shotNo - this.lastSpoke < quiet) return;
    const t: Topic | null = mine
      ? scratch ? 'eBranca' : l.fouls.length || (!l.potted.length && this.port.rand() < 0.3) ? 'eErrei' : run >= 2 ? 'eMatei' : null
      : scratch ? 'eBrancaDele' : run >= 3 ? 'eSequencia' : onFinal(m.game, other(me)) && l.potted.length ? 'eFinal' : null;
    if (t && this.port.rand() < chat) say(t, wait + 900);
  }

  private pick(bot: Member, topic: Topic, s: RoomState, nick: string, also: Record<string, string> = {}): string {
    const all = VOICES[bot.bot!][topic], fresh = all.filter((t) => !this.recent.includes(t)), from = fresh.length ? fresh : all;
    const line = from[Math.floor(this.port.rand() * from.length) % from.length];
    this.recent = [...this.recent.slice(-11), line];
    const m = s.match, me = (sideOf(s, bot.id) ?? -1) as Side;
    const on = m && me >= 0 && s.phase === 'playing' ? m.game : null;
    const fill: Record<string, string> = {
      vc: nick, eu: bot.nick, seq: String(m && me >= 0 ? m.stats[other(me)].run : 0),
      obj: on ? goal(on, other(me)) : 'começa a partida que eu te conto.', ...also,
    };
    const out = line.replace(/\{(\w+)\}/g, (_, k: string) => fill[k] ?? '');
    // Maiúscula no começo e depois de ponto, porque a troca pode cair em qualquer lugar.
    return out.replace(/(^|(?<!\.)[.!?] )(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  }
}
