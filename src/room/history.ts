/** Histórico e conquistas: ficam só neste aparelho. Nada disso viaja para os outros. */
import { signal } from '@preact/signals';
import type { Mode } from '../rules';
import type { TrickKind } from '../ai/magic';
import { streak } from '../drill/progress';
import { champion } from './cup';
import { autoLevel, member, sideOf, teamOf, wonBy, type BotLevel, type RoomState } from './state';

export interface Game { id: string; at: number; mode: Mode; foe: string; nick: string; won: boolean; reason: string; wins: [number, number]; potted: number; best: number; fouls: number; shots: number }
export interface Foe { nick: string; hue: number; won: number; lost: number; at: number; bot?: BotLevel }
export interface History {
  games: number; won: number; run: number; bestRun: number; bestStreak: number; potted: number;
  foes: Record<string, Foe>; log: Game[]; badges: Record<string, number>; modes: Mode[];
}

const KEY = 'cacapa.historico';
const blank = (): History => ({ games: 0, won: 0, run: 0, bestRun: 0, bestStreak: 0, potted: 0, foes: {}, log: [], badges: {}, modes: [] });
const n0 = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

export function readHistory(raw: string | null): History {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<History> | null, d = blank();
    if (!v || typeof v !== 'object') return d;
    const rec = <T,>(o: unknown, ok: (x: T) => boolean) => Object.fromEntries(Object.entries((o ?? {}) as Record<string, T>).filter(([, x]) => ok(x)).slice(0, 200)) as Record<string, T>;
    return {
      games: n0(v.games), won: n0(v.won), run: n0(v.run), bestRun: n0(v.bestRun), bestStreak: n0(v.bestStreak), potted: n0(v.potted),
      foes: rec<Foe>(v.foes, (f) => !!f && typeof f.nick === 'string'), badges: rec<number>(v.badges, (t) => typeof t === 'number'),
      log: Array.isArray(v.log) ? v.log.filter((g) => g && typeof g.id === 'string' && typeof g.nick === 'string' && Array.isArray(g.wins)).slice(0, 40) : [],
      modes: Array.isArray(v.modes) ? v.modes.filter((m) => ['bola8', 'bola9', 'parimpar', 'brasileira'].includes(m)) : [],
    };
  } catch { return blank(); }
}
const load = () => { try { return readHistory(localStorage.getItem(KEY)); } catch { return blank(); } };
export const history = signal<History>(load());
const save = (h: History) => { history.value = h; try { localStorage.setItem(KEY, JSON.stringify(h)); } catch { /* cota ou modo privado */ } };
export const clearHistory = () => save(blank());

export interface Badge { id: string; name: string; how: string }
export const BADGES: readonly Badge[] = [
  { id: 'primeira', name: 'Primeira vitória', how: 'Vença uma partida' },
  { id: 'amigo', name: 'Freguês', how: 'Vença um amigo' },
  { id: 'embalo', name: 'Embalado', how: 'Vença três seguidas' },
  { id: 'cinco', name: 'Mão quente', how: 'Mate cinco bolas numa entrada' },
  { id: 'limpa', name: 'Limpou a mesa', how: 'Mate sete bolas numa entrada' },
  { id: 'semfalta', name: 'Jogo limpo', how: 'Vença sem cometer falta' },
  { id: 'tabela', name: 'Na tabela', how: 'Mate uma bola de tabela' },
  { id: 'combinada', name: 'Uma na outra', how: 'Mate uma combinada' },
  { id: 'bruxo', name: 'Bruxaria', how: 'Mate com salto, curva ou duas tabelas' },
  { id: 'quatro', name: 'Joga de tudo', how: 'Vença nos quatro jogos' },
  { id: 'baianinho', name: 'Respeito', how: 'Vença o Baianinho de Mauá' },
  { id: 'botequim', name: 'Dono do salão', how: 'Vença os cinco bots' },
  { id: 'campeao', name: 'Campeão', how: 'Vença um campeonato' },
  { id: 'perfeita', name: 'Mesa perfeita', how: 'Resolva um desafio com três estrelas' },
  { id: 'semana', name: 'Todo dia', how: 'Resolva a mesa do dia sete dias seguidos' },
];

/** Dá as conquistas novas e devolve só elas, para avisar. */
export function award(ids: string[], now = Date.now()): Badge[] {
  const fresh = BADGES.filter((b) => ids.includes(b.id) && !history.value.badges[b.id]);
  if (fresh.length) save({ ...history.value, badges: { ...history.value.badges, ...Object.fromEntries(fresh.map((b) => [b.id, now])) } });
  return fresh;
}

export function trickBadges(k: TrickKind | undefined): string[] {
  return k === 'tabela' ? ['tabela'] : k === 'duasTabelas' ? ['tabela', 'bruxo'] : k === 'combinada' ? ['combinada'] : k === 'salto' || k === 'curva' ? ['bruxo'] : [];
}

/** Guarda um confronto terminado. A mesma partida entra uma vez só, mesmo recarregando a página. */
export function recordMatch(s: RoomState, me: string): Badge[] {
  const m = s.match, r = s.result, side = sideOf(s, me);
  if (!m || !r || !r.winner || side === null || s.phase !== 'result') return [];
  const h = history.value;
  if (h.log.some((g) => g.id === m.id)) return [];
  const x = m.stats[side], won = wonBy(r, me), pair = !!m.teams;
  const faced: [string, Foe][] = [];
  for (const id of teamOf(m, side ? 0 : 1)) {
    const f = member(s, id), level = f?.bot, key = level ? `bot-${level}` : id, old = Object.hasOwn(h.foes, key) ? h.foes[key] : undefined;
    if (!faced.some(([k]) => k === key)) faced.push([key, { nick: f?.nick ?? old?.nick ?? 'Jogador', hue: f?.hue ?? old?.hue ?? 0, won: (old?.won ?? 0) + (won ? 1 : 0), lost: (old?.lost ?? 0) + (won ? 0 : 1), at: r.at, ...(level ? { bot: level } : {}) }]);
  }
  if (!faced.length) return [];
  const people = teamOf(m, side ? 0 : 1).some((id) => !autoLevel(member(s, id)));
  const game: Game = { id: m.id, at: r.at, mode: s.config.mode, foe: faced[0][0], nick: faced.map(([, f]) => f.nick).join(' e '), won, reason: r.reason, wins: side ? [r.wins[1], r.wins[0]] : [...r.wins], potted: x.potted, best: x.best, fouls: x.fouls, shots: x.shots };
  const run = won ? h.run + 1 : 0, modes = won && !h.modes.includes(game.mode) ? [...h.modes, game.mode] : h.modes;
  // Os adversários mais antigos saem quando a lista enche.
  const foes = Object.fromEntries(Object.entries({ ...h.foes, ...Object.fromEntries(faced) }).sort((a, b) => b[1].at - a[1].at).slice(0, 100));
  save({ ...h, games: h.games + 1, won: h.won + (won ? 1 : 0), run, bestStreak: Math.max(h.bestStreak, run), bestRun: Math.max(h.bestRun, x.best), potted: h.potted + x.potted, foes, modes, log: [game, ...h.log].slice(0, 40) });
  const ids: string[] = [];
  if (x.best >= 5) ids.push('cinco');
  if (x.best >= 7) ids.push('limpa');
  // Vitória porque o outro caiu ou desistiu conta no placar, não nas conquistas.
  if (won && r.reason !== 'walkover' && r.reason !== 'concede') {
    ids.push('primeira');
    if (people) ids.push('amigo');
    if (run >= 3) ids.push('embalo');
    if (!x.fouls && x.shots >= 4) ids.push('semfalta');
    if (modes.length === 4) ids.push('quatro');
    if (!pair && faced[0][1].bot === 'baianinho') ids.push('baianinho');
    if ((['iniciante', 'boteco', 'clube', 'profissional', 'baianinho'] as BotLevel[]).every((l) => foes[`bot-${l}`]?.won)) ids.push('botequim');
  }
  if (s.cup && champion(s.cup)?.id === me) ids.push('campeao');
  return award(ids);
}
export const drillBadges = (stars: number) => [...(stars === 3 ? ['perfeita'] : []), ...(streak() >= 7 ? ['semana'] : [])];
