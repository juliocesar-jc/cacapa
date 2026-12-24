/**
 * Movimento da interface. Entrar é com o CSS; sair precisa de ajuda, porque o elemento some da
 * árvore na hora. `Leave` segura o último conteúdo o tempo da animação e marca com `leaving`.
 * Com "reduzir movimento" ligado no sistema, tudo troca na hora.
 */
import { cloneElement, createContext, type ComponentChildren, type VNode } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
const Leaving = createContext(false);
/** Dentro de um `Leave`: o componente está de saída? */
export const useLeaving = () => useContext(Leaving);

const only = (c: ComponentChildren): VNode<{ class?: string }> | null => {
  const v = Array.isArray(c) ? c.find(Boolean) : c;
  return v && typeof v === 'object' ? (v as VNode<{ class?: string }>) : null;
};

export function Leave({ children, ms = 190 }: { children?: ComponentChildren; ms?: number }) {
  const now = only(children), kept = useRef<VNode<{ class?: string }> | null>(null);
  const [, again] = useState(0);
  if (now) kept.current = now;
  const out = !now && kept.current !== null;
  // Quem está saindo devolve o teclado ao jogo na hora.
  useLayoutEffect(() => {
    const a = document.activeElement as HTMLElement | null;
    if (out && a?.closest('.leaving') && !a.closest('dialog')) a.blur();
  }, [out]);
  useEffect(() => {
    if (!out) return;
    const t = setTimeout(() => { kept.current = null; again((n) => n + 1); }, calm.matches ? 0 : ms);
    return () => clearTimeout(t);
  }, [out, ms]);
  const v = kept.current;
  if (!v) return null;
  return <Leaving.Provider value={out}>{out && typeof v.type === 'string' ? cloneElement(v, { class: `${v.props.class ?? ''} leaving`, inert: true } as object) : v}</Leaving.Provider>;
}

/** Lista que muda de ordem: cada item (com `data-key`) desliza do lugar antigo para o novo. */
export function useFlip<T extends HTMLElement>(order: string) {
  const box = useRef<T>(null), was = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const next = new Map<string, number>();
    for (const el of box.current?.querySelectorAll<HTMLElement>(':scope > [data-key]') ?? []) {
      const k = el.dataset.key!, y = el.offsetTop, old = was.current.get(k);
      next.set(k, y);
      if (calm.matches) continue;
      if (old === undefined) { if (was.current.size) el.animate([{ opacity: 0, transform: 'translateY(-8px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
      else if (old !== y) el.animate([{ transform: `translateY(${old - y}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    was.current = next;
  }, [order]);
  return box;
}

/** Número que muda dá um pulinho. */
export const Num = ({ value, class: k = '' }: { value: number | string; class?: string }) => <b key={value} class={`num ${k}`}>{value}</b>;
