/** Estrelas guardadas neste aparelho e a mesa do dia. */
import { signal } from '@preact/signals';

const KEY = 'cacapa.desafios', DAY = 86_400_000;
type Best = Record<string, number>;
function read(): Best {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter(([k, n]) => /^[fd][\d:]+$/.test(k) && [1, 2, 3].includes(n as number)).slice(0, 2000)) as Best;
  } catch { return {}; }
}
export const best = signal<Best>(read());
export const bestOf = (id: string) => best.value[id] ?? 0;
export function saveBest(id: string, stars: number) {
  if (stars <= bestOf(id)) return;
  best.value = { ...best.value, [id]: stars };
  try { localStorage.setItem(KEY, JSON.stringify(best.value)); } catch { /* cota ou modo privado */ }
}

/** Dia corrido no fuso de quem joga: a mesa troca à meia-noite de cada um. */
export const dayOf = (d = new Date()) => Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / DAY);
export const dailyId = (day: number) => `d${day}`;
/** Dias seguidos com a mesa do dia resolvida, contando hoje ou até ontem. */
export function streak(b: Best = best.value, day = dayOf()) {
  let n = 0;
  for (let d = b[dailyId(day)] ? day : day - 1; b[dailyId(d)]; d--) n++;
  return n;
}
