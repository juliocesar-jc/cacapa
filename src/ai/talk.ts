/**
 * O bot na conversa. Roda só no anfitrião, sem serviço externo: entende a intenção da frase
 * por palavras-chave, responde com o que está acontecendo na mesa e tem um jeito por nível.
 */
import type { Intent, Member, RoomState } from '../room/state';
import type { BotLevel } from '../room/state';
import { finalBall, legalTargets, lowest, onFinal, other, remaining, geo, type GameState, type Side } from '../rules';
import { directShots } from './bot';

type Topic =
  | 'oi' | 'tchau' | 'tudobem' | 'quemebot' | 'nome' | 'dica' | 'vez' | 'minhas' | 'placar' | 'regra' | 'pula' | 'musica' | 'elogio' | 'provoca'
  | 'xinga' | 'risada' | 'desculpa' | 'obrigado' | 'sorte' | 'facil' | 'dificil' | 'revanche' | 'demora' | 'aposta' | 'cerveja' | 'amor' | 'pergunta' | 'nada'
  | 'eErrei' | 'eMatei' | 'eBranca' | 'eBrancaDele' | 'eSequencia' | 'eComeco' | 'eGanhei' | 'ePerdi' | 'eFinal';

type Lines = Partial<Record<Topic, string[]>>;

/** Falas de qualquer bot. {eu} e {vc} viram os nicks. */
const ANY: Record<Topic, string[]> = {
  oi: ['Opa, {vc}!', 'Fala, {vc}. Bora pra mesa.', 'E aí, {vc}, tudo certo?'],
  tchau: ['Já vai? A mesa fica te esperando.', 'Valeu pelo jogo, {vc}!'],
  tudobem: ['Tudo na paz. E o seu taco, tá calibrado?', 'Melhor agora que é minha chance de ganhar.'],
  quemebot: ['Sou bot, sim. Mas a bola que eu mato é de verdade.', 'Bot com muito orgulho. Não canso, não bebo e não reclamo do pano.'],
  nome: ['Aqui todo mundo me chama de {eu}.'],
  dica: ['Dessa posição, eu jogaria uma defesa.', 'Tá difícil aí. Encosta numa bola sua e esconde a branca.'],
  vez: ['{vez}'], minhas: ['{obj}'], placar: ['{placar}'],
  regra: ['O livrinho lá em cima tem tudo. Em resumo: {obj}'],
  pula: ['Pronto, pulei. A próxima é melhor.', 'Já foi tarde. Pulei.'],
  musica: ['Essa aí combina com sinuca.', 'Deixa tocar, me dá sorte.'],
  elogio: ['Obrigado! Anos de boteco.', 'Assim eu fico sem graça e erro a próxima.'],
  provoca: ['Fala na caçapa, não na conversa.', 'Guarda essa coragem pra bola 8.'],
  xinga: ['Calma, {vc}, é só uma mesa de sinuca.', 'Respira, passa giz e tenta de novo.'],
  risada: ['Ri agora, que daqui a pouco tem jogo.', 'Hahaha, boa.'],
  desculpa: ['Relaxa, acontece.', 'Sem problema. Na mesa a gente se acerta.'],
  obrigado: ['De nada!', 'Tamo junto.'],
  sorte: ['Sorte tem quem treina.', 'Sorte também entra na conta.'],
  facil: ['Fácil? Então faz de olho fechado.'], dificil: ['Se fosse fácil, chamava boliche.'],
  revanche: ['Quando quiser. É só clicar em Revanche.', 'Bora outra, que essa eu já esqueci.'],
  demora: ['Pensando com carinho.', 'Pressa é inimiga da bola na caçapa.'],
  aposta: ['Não aposto dinheiro. Quem perder paga o refrigerante.', 'Valendo a honra, tá bom pra você?'],
  cerveja: ['Pra mim, só um óleo no processador.', 'Pede uma pra você e eu fico olhando.'],
  amor: ['Meu coração é da bola 8.'],
  pergunta: ['Boa pergunta. Respondo depois desta tacada.', 'Disso eu não entendo. De sinuca, um pouco.', 'Quem sabe? Eu só sei que a mesa tá boa.'],
  nada: ['Tô prestando atenção na mesa, mas tô te ouvindo.', 'Entendi. Agora foca na branca.', 'Se você diz...', 'Anotado, {vc}.'],
  eErrei: ['Essa eu errei feio. Finge que não viu.', 'O pano me traiu.'],
  eMatei: ['Essa entrou limpinha.', 'Segue o jogo.'],
  eBranca: ['Encaçapei a branca. Que vergonha.', 'A branca foi passear. Culpa minha.'],
  eBrancaDele: ['Obrigado pela branca na mão, {vc}!', 'Falta é presente. Aceito.'],
  eSequencia: ['Ô, {vc}, deixa um pouco pra mim!', 'Tá embalado, hein? {seq} seguidas.'],
  eComeco: ['Boa sorte, {vc}. Você vai precisar.', 'Bom jogo, {vc}!'],
  eGanhei: ['Foi por pouco. Mais uma?', 'Bom jogo, {vc}. Hoje foi meu.'],
  ePerdi: ['Mereceu, {vc}. Quero revanche.', 'Perdi com classe. Bom jogo!'],
  eFinal: ['Agora é a bola que decide. Sem pressão.', 'Só falta uma. Respira.'],
};

const VOICE: Record<BotLevel, Lines> = {
  iniciante: {
    oi: ['Oi, {vc}! Tô aprendendo ainda, vai com calma.', 'Eita, chegou gente boa. Oi, {vc}!'],
    quemebot: ['Sou bot, mas daqueles que ainda leem o manual.'],
    elogio: ['Sério? Foi sem querer, mas aceito!', 'Minha neta vai ficar orgulhosa.'],
    provoca: ['Ih, já tô nervoso. Olha a mão tremendo.', 'Você ganha de mim até de costas, {vc}.'],
    eMatei: ['ENTROU! Você viu? Entrou!', 'Nem eu acreditei.'],
    eErrei: ['Quase! Bem... quase quase.', 'Era ali do lado.'],
    eGanhei: ['Eu ganhei? Eu GANHEI!', 'Vou contar isso pra todo mundo.'],
    ePerdi: ['Normal, eu perco sempre. Bom jogo!'],
    dificil: ['Pra mim também, viu? A bola é redonda demais.'],
    nada: ['Hã? Desculpa, tava procurando o giz.', 'Pois é, {vc}, pois é.', 'Hum. E qual é a bola 8 mesmo?'],
  },
  boteco: {
    oi: ['Oi, meu bem. Puxa uma cadeira.', 'Chegou quem faltava! Senta aí, {vc}.'],
    quemebot: ['Sou bot, meu filho. Mas já fechei muito boteco.'],
    provoca: ['Cuidado, que eu cresci atrás dessa mesa.', 'Fala menos e passa giz, {vc}.'],
    xinga: ['Olha a boca, que aqui é ambiente de família.', 'Lava essa boca e volta pra mesa.'],
    cerveja: ['Tá gelada, mas você só ganha depois da bola 8.'],
    eMatei: ['Aprende com a tia.', 'Essa é velha, meu bem.'],
    eBrancaDele: ['Ô, coitado. Obrigada pela branca!'],
    eGanhei: ['A casa sempre ganha, {vc}.', 'Paga o café e a gente joga outra.'],
    ePerdi: ['Hoje eu deixei. Amanhã é outro dia.'],
    nada: ['Tá bom, meu bem. Agora joga.', 'Isso dá história de boteco, viu.', 'Eu já ouvi pior nesse balcão.'],
  },
  clube: {
    oi: ['Boa, {vc}. Mesa nivelada, pano limpo. Vamos.', 'Olá, {vc}. Bom jogo para nós dois.'],
    quemebot: ['Bot de clube, com carteirinha e tudo.'],
    elogio: ['Obrigado. O segredo é onde a branca para.', 'Gentileza sua. Foi só o ângulo.'],
    provoca: ['Vamos deixar o placar conversar.', 'Interessante. Mostre na mesa.'],
    eErrei: ['Peguei fina demais. Acontece.', 'Faltou meio dedo de efeito.'],
    eSequencia: ['Bela sequência, {vc}. {seq} seguidas.', 'Posicionamento muito bom, {vc}.'],
    nada: ['Certo. Reparou onde a branca parou?', 'Entendo. O próximo ângulo é o que importa.'],
  },
  profissional: {
    oi: ['{vc}. Eu estava esperando.', 'Saudações, {vc}. Calculando suas chances.'],
    quemebot: ['Sou uma máquina. O nome já avisava.'],
    provoca: ['Sua confiança foi registrada. E descartada.', 'Processando provocação... sem resultado.'],
    elogio: ['Afirmativo.', 'Era a única solução possível.'],
    xinga: ['Insulto recebido. Precisão inalterada.'],
    eMatei: ['Como previsto.', 'Desvio: zero.'],
    eErrei: ['Impossível. Recalculando.', 'Margem de erro... encontrada.'],
    eBrancaDele: ['Erro humano detectado. Obrigado.'],
    eGanhei: ['Resultado dentro do esperado.', 'Fim da simulação, {vc}.'],
    ePerdi: ['Derrota registrada. Aprendendo com {vc}.', 'Isso não estava nos cálculos.'],
    risada: ['Ha. Ha. Ha.'],
    nada: ['Informação irrelevante para a jogada.', 'Registrado.', 'Interessante. Continue.'],
  },
};

const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/(.)\1{2,}/g, '$1$1');

const RULES: [Topic, RegExp][] = [
  ['pula', /\b(pula|troca|muda|tira|passa)\b.{0,16}\b(musica|som|essa|faixa)\b/],
  ['dica', /\b(dica|ajuda|conselho|sugere|sugestao|qual (bola|jogo|jogar)|o que (eu )?(faco|jogo)|que bola)\b/],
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

export function topicOf(text: string): Topic {
  const t = fold(text);
  for (const [k, r] of RULES) if (r.test(t)) return k;
  return /\?\s*$/.test(t) ? 'pergunta' : 'nada';
}

const bots = (s: RoomState) => s.members.filter((m) => m.bot && s.seats.includes(m.id));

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

function scoreLine(s: RoomState, me: Side): string {
  const m = s.match!, g = m.game, him = other(me);
  if (g.mode === 'brasileira') return `Tá ${g.score[me]} pra mim e ${g.score[him]} pra você.`;
  if (g.mode === 'bola9') return s.config.raceTo > 1 ? `${m.wins[me]} a ${m.wins[him]} em partidas, contando de mim pra você.` : 'Na bola 9 só importa quem mata a 9.';
  const a = g.groups[me], b = g.groups[him];
  if (!a || !b) return 'Mesa aberta, ninguém na frente.';
  const x = remaining(g, a).length, y = remaining(g, b).length;
  return `Faltam ${x} pra mim e ${y} pra você. ${x < y ? 'Tô na frente.' : x > y ? 'Você tá na frente, por enquanto.' : 'Tudo igual.'}`;
}

export interface TalkPort { act(who: string, i: Intent): string | null; rand(): number }
interface Due { at: number; who: string; text: string; also?: Intent }

/** Uma fala espontânea a cada tantas tacadas, no máximo. */
const QUIET_SHOTS = 3;

export class BotTalk {
  private seen: string | null = null;
  private due: Due | null = null;
  private recent: string[] = [];
  private shot = '';
  private lastSpoke = -QUIET_SHOTS;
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
    this.due = { at: now + 1100 + Math.min(1900, r.text.length * 24) + this.port.rand() * 400, who: bot.id, ...r };
  }

  private answer(s: RoomState, bot: Member, msg: { by: string; nick: string; text: string }): { text: string; also?: Intent } {
    const topic = topicOf(msg.text), g = s.match?.game;
    const me = s.match?.players.indexOf(bot.id) ?? -1;
    if (topic === 'dica' && g && s.phase === 'playing') {
      const mine = g.turn === me;
      const h = mine ? null : hint(g);
      if (mine) return { text: 'Agora sou eu que jogo. Quando for sua vez, pergunta de novo.' };
      if (h) return { text: h };
    }
    if (topic === 'pula' && s.radio.current && s.config.radio === 'todos') {
      return { text: this.pick(bot, 'pula', s, msg.nick), also: { t: 'radio', op: { o: 'skip', id: s.radio.current.id } } };
    }
    if (topic === 'pula' || topic === 'musica') {
      const cur = s.radio.current;
      if (!cur) return { text: 'Tá um silêncio aqui. Coloca uma música na rádio!' };
      if (topic === 'musica' && cur.title && this.port.rand() < 0.6) return { text: `"${cur.title.slice(0, 60)}"? Boa pedida de ${cur.by}.` };
    }
    return { text: this.pick(bot, topic === 'pula' ? 'musica' : topic, s, msg.nick) };
  }

  /** Comenta os lances, sem exagerar. */
  private watch(s: RoomState, now: number) {
    const m = s.match;
    if (!m) { this.match = ''; this.phase = s.phase; return; }
    const bot = bots(s).find((b) => m.players.includes(b.id));
    if (!bot) return;
    const me = m.players.indexOf(bot.id) as Side, rival = s.members.find((q) => q.id === m.players[other(me)]);
    if (!rival || rival.bot) return;
    const say = (t: Topic, after: number) => {
      if (this.due) return;
      this.lastSpoke = m.shotNo;
      this.due = { at: now + after, who: bot.id, text: this.pick(bot, t, s, rival.nick) };
    };
    if (this.match !== m.id) {
      const fresh = m.shotNo === 0;
      this.match = m.id; this.phase = s.phase; this.shot = `${m.id}/${m.shotNo}`; this.lastSpoke = -QUIET_SHOTS;
      if (fresh) say('eComeco', 1800);
      return;
    }
    const wait = m.lastShot ? Math.max(0, m.lastShot.at + m.lastShot.dur - now) : 0;
    if (this.phase !== s.phase) {
      this.phase = s.phase;
      if (s.phase === 'result' && s.result?.winner) { this.due = null; say(s.result.winner === bot.id ? 'eGanhei' : 'ePerdi', wait + 2200); }
    }
    const key = `${m.id}/${m.shotNo}`;
    if (key === this.shot) return;
    this.shot = key;
    const l = m.game.last;
    if (!l || !m.lastShot || s.phase !== 'playing' || m.shotNo - this.lastSpoke < QUIET_SHOTS) return;
    const mine = l.by === me, scratch = l.fouls.includes('scratch') || l.fouls.includes('cueOff'), run = m.stats[l.by].run;
    const t: Topic | null = mine
      ? scratch ? 'eBranca' : l.fouls.length || (!l.potted.length && this.port.rand() < 0.3) ? 'eErrei' : run >= 2 ? 'eMatei' : null
      : scratch ? 'eBrancaDele' : run >= 3 ? 'eSequencia' : onFinal(m.game, other(me)) && l.potted.length ? 'eFinal' : null;
    if (t && this.port.rand() < 0.75) say(t, wait + 900);
  }

  private pick(bot: Member, topic: Topic, s: RoomState, nick: string): string {
    const own = VOICE[bot.bot!][topic] ?? [];
    // Fala própria do personagem tem preferência; repetição recente é evitada.
    const all = own.length && this.port.rand() < 0.75 ? own : [...own, ...ANY[topic]];
    const fresh = all.filter((t) => !this.recent.includes(t));
    const from = fresh.length ? fresh : ANY[topic].filter((t) => !this.recent.includes(t)).length ? ANY[topic].filter((t) => !this.recent.includes(t)) : all;
    const line = from[Math.floor(this.port.rand() * from.length) % from.length];
    this.recent = [...this.recent.slice(-9), line];
    const m = s.match, me = (m?.players.indexOf(bot.id) ?? -1) as Side;
    const on = m && me >= 0 && s.phase === 'playing' ? m.game : null;
    const fill: Record<string, string> = {
      vc: nick, eu: bot.nick, seq: String(m && me >= 0 ? m.stats[other(me)].run : 0),
      obj: on ? goal(on, other(me)) : 'começa a partida que eu te conto.',
      vez: on ? (on.turn === me ? 'É a minha vez. Observe.' : 'É sua vez, manda ver.') : 'A gente ainda nem começou.',
      placar: on ? scoreLine(s, me) : 'Zero a zero, por enquanto.',
    };
    const out = line.replace(/\{(\w+)\}/g, (_, k: string) => fill[k] ?? '');
    return out[0].toUpperCase() + out.slice(1);
  }
}
