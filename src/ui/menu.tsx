/** Menu da mesa: barra de botões na tela grande, um botão só na pequena, para a mesa aparecer. */
import { signal, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { Icon, toast } from './bits';
import { tip } from './controls';
import { Leave } from './motion';

const small = matchMedia('(max-width: 820px), (max-height: 520px)');
/** Tela pequena, em pé ou deitada. */
export const compact = signal(small.matches);
small.addEventListener('change', () => { compact.value = small.matches; });

export interface Item { id: string; icon: string; name: string; hint?: string; key?: string; count?: number; fresh?: boolean; on?: boolean; label?: boolean; only?: 'small'; act: () => void }

export function Menu({ items }: { items: Item[] }) {
  const open = useSignal(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open.value) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) open.value = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = false; };
    document.addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); removeEventListener('keydown', esc); };
  }, [open.value]);
  if (!compact.value) {
    return (
      <nav class="top" aria-label="Menu">
        {items.filter((i) => !i.only).map((i) => (
          <button key={i.id} class={i.label ? 'wide' : ''} aria-label={i.name} aria-pressed={i.on} onClick={i.act} {...tip(i.hint ?? i.name, i.key)}>
            <Icon n={i.icon} />{i.label && <span>{i.name}</span>}{!!i.count && <span class={`count${i.fresh ? ' new' : ''}`}>{i.count}</span>}
          </button>
        ))}
      </nav>
    );
  }
  const fresh = items.reduce((n, i) => n + (i.fresh ? i.count ?? 0 : 0), 0);
  return (
    <nav class="top" aria-label="Menu" ref={box}>
      <button class="menu-btn" aria-label={fresh ? `Menu, ${fresh} mensagens novas` : 'Menu'} aria-expanded={open.value} onClick={() => { open.value = !open.value; }}><Icon n={open.value ? 'x' : 'menu'} size={22} />{fresh > 0 && <span class="count new">{fresh}</span>}</button>
      <Leave>{open.value && (
        <div class="menu">
          {items.map((i) => (
            <button key={i.id} aria-pressed={i.on} onClick={() => { open.value = false; i.act(); }}><Icon n={i.icon} /><span>{i.name}</span>{!!i.count && <span class={`count${i.fresh ? ' new' : ''}`}>{i.count}</span>}</button>
          ))}
        </div>
      )}</Leave>
    </nav>
  );
}

type Lockable = ScreenOrientation & { lock?: (o: 'landscape' | 'portrait') => Promise<void> };
/** Tela cheia no outro sentido. No iPhone o navegador não permite travar: explica como girar. */
export async function turnScreen() {
  const o = screen.orientation as Lockable | undefined, tall = innerWidth < innerHeight;
  try {
    if (!o?.lock || !document.documentElement.requestFullscreen) throw new Error('sem suporte');
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await o.lock(tall ? 'landscape' : 'portrait');
  } catch {
    if (document.fullscreenElement) void document.exitFullscreen();
    toast(tall ? 'Deite o aparelho. Se a tela não virar, desligue a trava de rotação dele.' : 'Ponha o aparelho em pé. Se a tela não virar, desligue a trava de rotação dele.', 'info', 6000);
  }
}
export const leaveFull = () => { screen.orientation?.unlock?.(); void document.exitFullscreen(); };
export const full = signal(false);
document.addEventListener('fullscreenchange', () => { full.value = !!document.fullscreenElement; });
