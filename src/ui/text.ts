import { finalBall, legalTargets, lowest, needsPocket, onFinal, other, remaining, type EndReason, type Foul, type GameState, type Group, type InHand, type Mode, type Option, type Side } from '../rules';
import type { TrickKind } from '../ai/magic';
import type { BotLevel, Guide } from '../room/state';
import type { Format } from '../room/cup';

export const MODES: Record<Mode, { name: string; line: string }> = {
  bola8: { name: 'Bola 8', line: 'Lisas contra listradas. A 8 decide.' },
  parimpar: { name: 'Par ou ímpar', line: 'O jogo de boteco: falta tira bola, a 1 decide.' },
  brasileira: { name: 'Sinuca brasileira', line: 'Sete bolas, bola da vez, castigo e pontos.' },
  bola9: { name: 'Bola 9', line: 'Sempre na menor. Quem mata a 9 leva.' },
};
/** Explicações da preparação: uma frase no tooltip e o detalhe ao tocar em "?". */
export const OPTIONS = {
  format: { name: 'Formato', tip: 'Um contra um, duplas ou campeonato.', more: 'Duplas: dois de cada lado, e os parceiros se revezam a cada entrada; quem mata continua. Campeonato: mata-mata de 4 ou 8 na mesma mesa, uma partida por vez; bots ocupam as vagas que sobrarem.' },
  raceTo: { name: 'Vence quem fizer', tip: 'Quantas partidas alguém precisa ganhar para vencer o confronto.', more: 'Com 1, uma partida decide tudo. Com 3, joga-se até alguém ganhar três, e o placar do confronto fica no meio, entre os dois nomes.' },
  clock: { name: 'Tempo por tacada', tip: 'Quanto cada um tem para jogar. Estourar o tempo é falta.', more: 'O relógio só corre com as bolas paradas. Cada jogador pode pedir +30 s uma vez por partida. Na saída há 15 s a mais. Se alguém cair, o relógio para.' },
  guide: { name: 'Linhas de mira', tip: 'Quanto a mesa mostra sobre o caminho das bolas.', more: 'As três fotos são da mesma tacada. A completa é boa para aprender ou jogar sem compromisso. A parcial mostra o toque, e o resto é com você. A desligada é como na mesa de verdade. Vale igual para todos na partida.' },
  call: { name: 'Cantar caçapa', tip: 'Se é preciso avisar em qual caçapa a bola vai cair.', more: 'Cantar é apontar a caçapa antes de tacar: clique nela na mesa. Se a bola cair em outra, você perde a vez. Na bola decisiva, cair na caçapa errada perde a partida.' },
  breakRule: { name: 'Próxima saída', tip: 'Quem abre a partida seguinte do confronto.', more: 'Alternada: cada um sai uma vez. Do vencedor: quem ganhou a última sai de novo, o que favorece quem está embalado.' },
} as const;
export const FORMAT_NAMES: [Format, string, string][] = [
  ['solo', '1 contra 1', 'Quem espera entra contra o vencedor'],
  ['duplas', 'Duplas', 'Dois de cada lado, revezando o taco'],
  ['copa4', 'Copa de 4', 'Semifinal e final'],
  ['copa8', 'Copa de 8', 'Quartas, semifinal e final'],
];
export const GUIDES: { id: Guide; name: string; line: string; alt: string }[] = [
  { id: 'completa', name: 'Completa', line: 'Mostra a bola até a caçapa, as tabelas e para onde a branca vai.', alt: 'Faixa da branca até a bola 3, da 3 até a caçapa e o caminho da branca depois do toque' },
  { id: 'parcial', name: 'Parcial', line: 'Vai até o primeiro toque e só sugere a saída das bolas.', alt: 'Faixa da branca até a bola 3 e duas saídas curtas' },
  { id: 'desligada', name: 'Desligada', line: 'Nenhuma linha. A mira é o próprio taco.', alt: 'Só o taco apontado para a branca, sem linhas' },
];

export const BOTS: Record<BotLevel, string> = { iniciante: 'Iniciante', boteco: 'De boteco', clube: 'De clube', profissional: 'Profissional', baianinho: 'Baianinho de Mauá' };
export const botTag = (l: BotLevel) => (l === 'baianinho' ? 'Bot Baianinho de Mauá' : `Bot ${BOTS[l].toLowerCase()}`);

export const groupName = (m: Mode, g: Group) => (m === 'parimpar' ? (g === 'a' ? 'ímpares' : 'pares') : g === 'a' ? 'lisas' : 'listradas');

const FOULS: Record<Foul, string> = {
  scratch: 'encaçapou a branca',
  cueOff: 'jogou a branca para fora',
  noHit: 'não acertou nenhuma bola',
  wrongBall: 'acertou a bola errada primeiro',
  noRail: 'nenhuma bola tocou a tabela depois do contato',
  ballOff: 'jogou bola para fora da mesa',
  kitchen: 'a branca não cruzou a linha',
  timeout: 'deixou o tempo acabar',
  illegalBreak: 'saída fraca: menos de 4 bolas na tabela',
  oppBall: 'encaçapou bola do adversário',
  jump: 'saltou por cima de outra bola',
  twoBalls: 'encaçapou duas bolas na mesma tacada',
  notTarget: 'encaçapou bola que não era a visada',
  castigo: 'errou uma colorida com castigo',
};
export const foulText = (f: Foul) => FOULS[f];

export const REASONS: Record<EndReason | 'abandoned', string> = {
  final: 'bola decisiva na caçapa',
  finalEarly: 'a bola decisiva caiu antes da hora',
  finalFoul: 'bola decisiva com falta',
  finalPocket: 'bola decisiva na caçapa errada',
  finalOff: 'a bola decisiva saiu da mesa',
  threeFouls: 'três faltas seguidas',
  points: 'vitória nos pontos',
  concede: 'desistência',
  walkover: 'W.O.',
  abandoned: 'os dois jogadores saíram',
};

export function optionText(o: Option | 'pass', g: GameState): { label: string; hint: string } {
  switch (o) {
    case 'accept': return { label: 'Jogar como está', hint: 'As bolas ficam onde pararam' };
    case 'kitchen': return { label: 'Branca na mão', hint: 'Atrás da linha de saída' };
    case 'rebreakSelf': return { label: 'Remontar e eu saio', hint: 'Novo triângulo, saída sua' };
    case 'rebreakOther': return { label: 'Remontar e ele repete', hint: 'O adversário dá a saída de novo' };
    case 'rebreak': return { label: 'Nova saída', hint: 'Remonta e você sai' };
    case 'spotEight': return { label: 'Repor a 8 e seguir', hint: g.pending?.kind === 'eightOnBreakFoul' ? 'Com a branca na mão atrás da linha' : 'A 8 volta para a marca' };
    case 'play': return { label: 'Eu jogo', hint: 'Da posição atual' };
    case 'passBack': return { label: 'Devolver a vez', hint: 'Ele joga da posição atual' };
    case 'repeatBreak': return { label: 'Repetir a saída', hint: 'O adversário sai de novo' };
    case 'pass': return { label: 'Devolver a vez', hint: 'O adversário joga desta posição' };
  }
}
export const DECISIONS: Record<NonNullable<GameState['pending']>['kind'], string> = {
  illegalBreak: 'Saída ilegal: nenhuma bola caiu e menos de 4 tocaram a tabela',
  eightOnBreak: 'Você matou a 8 na saída',
  eightOnBreakFoul: 'A 8 caiu na saída, com falta',
  breakFoul: 'Falta na saída',
  pushOut: 'O adversário fez push-out',
  snookeredBreak: 'A saída deixou você em sinuca na bola da vez',
};

const HAND: Record<InHand, string> = {
  any: 'Branca na mão: arraste para qualquer lugar.',
  head: 'Branca na mão: arraste para trás da linha.',
  half: 'Branca na mão: arraste na sua metade da mesa.',
  D: 'Branca na mão: arraste dentro do semicírculo.',
};

const names7 = ['', 'vermelha', 'amarela', 'verde', 'marrom', 'azul', 'rosa', 'preta'];
export const ballName = (m: Mode, id: number) => (m === 'brasileira' ? `${names7[id]} (${id})` : `bola ${id}`);

/** O que o jogador da vez precisa fazer. */
export function objective(g: GameState): string {
  if (g.phase === 'break') {
    if (g.mode === 'brasileira') return `Saída: acerte a ${ballName(g.mode, lowest(g))} sem encaçapar.`;
    if (g.mode === 'bola9') return 'Saída: acerte a bola 1 e espalhe o losango.';
    return 'Saída: espalhe o triângulo.';
  }
  if (g.mode === 'bola9') return `Acerte primeiro a bola ${lowest(g)}.`;
  if (g.mode === 'brasileira') {
    const v = ballName(g.mode, lowest(g));
    if (g.stage === 'mustVez') return `Obrigatório: bola da vez, ${v}.`;
    if (g.stage === 'afterVez') return 'Colorida livre: qualquer bola, sem castigo.';
    if (g.stage === 'afterFree') return `Bola da vez, ${v}, ou outra colorida com castigo de 7.`;
    return `Bola da vez: ${v}. Outra colorida vale, com castigo de 7.`;
  }
  const f = finalBall(g.mode), mine = g.groups[g.turn];
  if (!mine) return `Mesa aberta: qualquer bola, menos a ${f}.`;
  if (onFinal(g, g.turn)) return needsPocket(g) ? `Só falta a ${f}. Escolha a caçapa.` : `Só falta a ${f}.`;
  const n = remaining(g, mine).length;
  return `Suas bolas: ${groupName(g.mode, mine)}. ${n === 1 ? 'Falta 1' : `Faltam ${n}`}.`;
}

export const handText = (h: InHand) => HAND[h];

/** O destino de quem saiu da mesa muda de jogo para jogo. */
function offText(g: GameState, l: NonNullable<GameState['last']>): string {
  const back = l.off.filter((i) => l.spotted.includes(i)), gone = l.off.filter((i) => !l.spotted.includes(i) && !g.balls.some((b) => b.id === i));
  const say = (ids: number[], one: string, many: string) => (ids.length ? ` ${ids.length > 1 ? 'As' : 'A'} ${ids.map((i) => (g.mode === 'brasileira' ? names7[i] : i)).join(' e ')} ${ids.length > 1 ? many : one}.` : '');
  const where = g.mode === 'parimpar' ? 'a um palmo da caçapa' : 'para a marca';
  return say(back, `volta ${where}`, `voltam ${where}`) + say(gone, 'fica fora do jogo', 'ficam fora do jogo');
}

/** Resumo da última tacada, em uma frase. */
export function lastShotText(g: GameState, name: (s: Side) => string): { tone: 'foul' | 'good' | 'info'; text: string } | null {
  const l = g.last;
  if (!l) return null;
  const who = name(l.by), rival = name(other(l.by));
  const list = (ids: number[]) => ids.map((i) => (g.mode === 'brasileira' ? names7[i] : i)).join(', ');
  if (l.repeated) return { tone: 'info', text: `Saída de ${who} repetida, sem penalidade${l.fouls.length ? `: ${FOULS[l.fouls[0]]}` : ': a bola caiu'}.` };
  if (l.tieBreak) return { tone: 'info', text: 'Empate! Decide na bola 7: quem encaçapar leva.' };
  if (l.fouls.length) {
    let t = `Falta de ${who}: ${l.fouls.slice(0, 2).map((f) => FOULS[f]).join(' e ')}.`;
    t += offText(g, l);
    if (g.mode === 'brasileira') t += ` 7 pontos para ${rival}.`;
    else if (l.given.length) t += ` Sai a ${list(l.given)} de ${rival}.`;
    if (g.mode === 'bola9' && g.fouls[l.by] === 2) t += ' Segunda falta seguida: na terceira, perde.';
    return { tone: 'foul', text: t.replace('Falta de você:', 'Você cometeu falta:') };
  }
  if (l.assigned) return { tone: 'good', text: `${who} ficou com as ${groupName(g.mode, g.groups[l.by]!)}.` };
  if (l.push) return { tone: 'info', text: `${who} fez push-out.` };
  if (l.wrongPocket) return { tone: 'info', text: `${who} encaçapou fora da caçapa cantada e perdeu a vez.` };
  if (l.safety) return { tone: 'info', text: `Defesa de ${who}.` };
  if (l.potted.length) {
    const ids = l.potted.map((p) => p.id);
    const pts = l.points[l.by] ? ` +${l.points[l.by]}` : '';
    return { tone: 'good', text: `${who} encaçapou ${ids.length > 1 ? 'as' : 'a'} ${list(ids)}.${pts}` };
  }
  return { tone: 'info', text: `${who} não encaçapou.` };
}

export function aimText(g: GameState, target: number | null, push: boolean): { ok: boolean; text: string } | null {
  if (target === null) return null;
  const ok = push || legalTargets(g).includes(target);
  if (!ok) return { ok, text: `Mirando na ${ballName(g.mode, target)}: dá falta` };
  if (g.mode === 'brasileira' && g.phase === 'play' && target !== lowest(g) && (g.stage === 'start' || g.stage === 'afterFree')) return { ok, text: `Mirando na ${ballName(g.mode, target)}: vale ${target}, castigo de 7 se errar` };
  return { ok, text: `Mirando na ${ballName(g.mode, target)}` };
}

export const RULES: Record<Mode, string[]> = {
  bola8: [
    'Um jogador fica com as lisas (1 a 7), o outro com as listradas (9 a 15). Quem limpar o grupo joga a 8 para vencer.',
    'Na saída, alguma bola precisa cair ou 4 precisam tocar a tabela. Senão, o adversário escolhe: joga como está, remonta e sai, ou manda repetir.',
    'Bola que cai na saída não define grupo. Vale a primeira encaçapada legal depois dela.',
    'A 8 na saída não vence: quem saiu repõe a 8 ou dá nova saída. Com falta, quem escolhe é o adversário.',
    'Toda tacada precisa acertar primeiro uma bola sua. Depois do contato, alguma bola precisa cair ou tocar a tabela.',
    'Falta dá branca na mão em qualquer lugar da mesa.',
    'Bola jogada para fora da mesa é falta e fica fora do jogo. Se for a 8, perde a partida; na saída, ela volta para a marca.',
    'Perde na hora quem mata a 8 antes da hora, com falta ou na caçapa errada.',
  ],
  bola9: [
    'Bolas de 1 a 9. A primeira bola tocada tem de ser sempre a menor da mesa, mas qualquer uma que cair vale.',
    'Vence quem encaçapa a 9 numa tacada legal, inclusive por combinação ou na saída.',
    'Logo após a saída, o jogador pode declarar push-out: a tacada não precisa acertar a menor nem tocar tabela. O adversário então joga ou devolve a vez.',
    'Falta dá branca na mão em qualquer lugar. Três faltas seguidas do mesmo jogador perdem a partida.',
    'Bola jogada para fora da mesa é falta. Só a 9 volta para a marca, também quando cai com falta ou no push-out. As outras não voltam.',
  ],
  parimpar: [
    'Pares contra ímpares. A primeira bola que cair define o grupo, mesmo na saída. A bola 1 é o castigo: fica para o fim e decide.',
    'Falta não dá branca na mão: tira da mesa a menor bola do adversário. Acertar bola dele direto, sem tabela antes, tira duas.',
    'Encaçapar bola do adversário também conta como falta.',
    'Branca que cai ou sai da mesa volta na metade de saída.',
    'Bola numerada jogada para fora é falta e volta a um palmo da caçapa mais próxima de onde saiu, inclusive a 1.',
    'Matar a 1 antes de limpar o grupo, ou com falta, perde.',
    'Pular por cima de bola é proibido: a elevação do taco é limitada.',
  ],
  brasileira: [
    'Sete bolas valendo de 1 a 7. A bola da vez é sempre a de menor valor na mesa. Quem fizer mais pontos vence.',
    'No começo da tacada você joga a da vez, sem risco, ou outra colorida com castigo: se errar, 7 pontos para o adversário.',
    'Matou a da vez? Ela sai do jogo e você tem direito a uma colorida livre, sem castigo. Depois, a da vez ou outra com castigo. Colorida que cai volta para a marca.',
    'Toda falta vale 7 pontos para o adversário, que joga ou devolve a vez: branca na caçapa, bola errada, duas bolas na mesma tacada, bola fora da mesa. A que saiu volta para a marca; a branca volta no D.',
    'Jogou colorida e não matou, mesmo sem falta? O adversário também pode devolver a vez.',
    'Branca na mão fica no semicírculo D. Não existe obrigação de tocar tabela.',
    'A saída é na bola 1. Se cair ou der falta, repete sem pena. Se deixar sinuca, o adversário pode mandar repetir.',
    'A partida acaba antes se a diferença passar de 46 na bola 5, de 27 na 6 ou de 7 na 7. Empate decide só com a bola 7.',
  ],
};

export const TRICK_NAMES: Record<TrickKind, string> = {
  tabela: 'De tabela', duasTabelas: 'Duas tabelas', brancaTabela: 'Branca na tabela', combinada: 'Combinada', carambola: 'Carambola', salto: 'Salto', curva: 'Curva', dupla: 'Duas de uma vez', recuo: 'Recuo',
};
