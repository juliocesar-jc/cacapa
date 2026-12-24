/**
 * Vibração com parcimônia: só confirma o que a própria mão está fazendo ou o que muda a vez.
 * Bola batendo, jogada do outro, conversa e rádio nunca vibram.
 */
import { settings } from '../room/profile';

/** Safari do iPhone não tem esta API: lá o ajuste nem aparece. */
export const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator && typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

const PATTERNS = {
  /** A mira entrou numa bola boa de jogar. */
  target: [10],
  /** Encaixe: centro do efeito, marca de força, limite. */
  notch: [8],
  /** Força no máximo. */
  full: [22],
  /** Voltou ao topo: soltar agora não taca. */
  cancel: [10, 40, 10],
  /** Minha vez. */
  turn: [18, 70, 30],
  /** Bola minha na caçapa. */
  pocket: [16, 45, 26],
  foul: [55, 60, 55],
  win: [20, 60, 20, 60, 70],
  /** Tempo acabando, uma vez só. */
  hurry: [30, 90, 30],
} as const;

let last = 0;
const run = (p: number | readonly number[]) => { try { navigator.vibrate(p as number[]); } catch { /* sem gesto ainda */ } };

export function buzz(kind: keyof typeof PATTERNS) {
  if (!canVibrate || !settings.value.haptics || document.hidden) return;
  const now = performance.now(), light = kind === 'target' || kind === 'notch';
  // Toques leves não se atropelam nem cortam um aviso importante.
  if (light && now - last < 110) return;
  last = now;
  run(PATTERNS[kind]);
}

/** Batida do taco: mais longa quanto mais forte. */
export function strike(power: number) {
  if (!canVibrate || !settings.value.haptics) return;
  last = performance.now() + 150;
  run(Math.round(12 + 28 * power));
}
