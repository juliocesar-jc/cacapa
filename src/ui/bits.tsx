import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import type { Mode } from '../rules';
import { tip } from './controls';
import { calm, useLeaving } from './motion';
import { ballColor, isStripe } from '../render/textures';

export function Ball({ id, mode, dim, hit }: { id: number; mode: Mode; dim?: boolean; hit?: boolean }) {
  const c = ballColor(mode, id);
  return (
    <svg class={`ball${dim ? ' dim' : ''}${hit ? ' hit' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11.4" fill={isStripe(mode, id) ? '#f4efe1' : c} />
      {isStripe(mode, id) && <path d="M2 6.6h20a11.4 11.4 0 0 1 0 10.8H2A11.4 11.4 0 0 1 2 6.6Z" fill={c} />}
      <circle cx="12" cy="12" r="6" fill="#f4efe1" />
      <text x="12" y="15.4" text-anchor="middle" font-size={id > 9 ? 8.6 : 9.6} font-weight="700" fill="#17110d">{id}</text>
    </svg>
  );
}

export function Avatar({ photo, nick, hue, size = 36, off }: { photo?: string; nick: string; hue: number; size?: number; off?: boolean }) {
  return (
    <span class={`avatar${off ? ' off' : ''}`} style={{ width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.44}px`, background: `hsl(${hue} 42% 38%)` }}>
      {photo ? <img src={photo} alt="" /> : (nick.trim()[0] ?? '?').toUpperCase()}
    </span>
  );
}

const PATHS: Record<string, string> = {
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c0-3.6 2.7-6 6-6s6 2.4 6 6M16 4.5a3.2 3.2 0 0 1 0 6.2M17.5 14.3c2.2.7 3.5 2.9 3.5 5.7',
  chat: 'M4 5h16v11H10l-5 4v-4H4Z',
  radio: 'M4 9h16v11H4zM7 9l9-5M8.5 17a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM14.5 13h3M14.5 16h3',
  gear: 'M5 7h9M18 7h1M5 17h1M10 17h9M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3ZM5 17a3 3 0 0 1 3-3h11M9 8h6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
  exit: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  play: 'M7 5l12 7-12 7Z', pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', next: 'M5 5l10 7-10 7ZM17 5h2v14h-2z',
  up: 'M6 14l6-6 6 6', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5',
  aim: 'M12 3v5M12 16v5M3 12h5M16 12h5M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z', top: 'M3 7h18v10H3zM12 7v10', orbit: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM21 12c0 2.5-4 4.5-9 4.5S3 14.5 3 12s4-4.5 9-4.5M18 4.5l3 3-3.5 2',
  sound: 'M4 10v4h4l5 4V6L8 10ZM16.5 9a4 4 0 0 1 0 6', mute: 'M4 10v4h4l5 4V6L8 10ZM17 9.5l5 5M22 9.5l-5 5',
  tilt: 'M3 20h18M4 17L20 6', help: 'M9 9a3 3 0 1 1 4.2 2.8c-.8.4-1.2 1-1.2 2.2M12 17.5v.1M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
  keys: 'M3 7h18v10H3zM7 11h.1M11 11h.1M15 11h.1M8 14h8', paste: 'M9 5H6v15h12V5h-3M9 3h6v4H9z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5',
  menu: 'M4 7h16M4 12h16M4 17h16', turn: 'M4 8h9v12H4zM16 11h4v9h-4M8 4.5h5a5 5 0 0 1 5 3.5M20.5 5.5L18 8l-2.5-2', shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.5v2.5H14zM20 14v2.5M17 20h3v-1M14 20h.1', share: 'M12 15V4M8 7.5L12 3.5l4 4M5 12v8h14v-8',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 14.2c1.9 2.6 5.1 2.6 7 0M9 9.8v.1M15 9.8v.1', mic: 'M12 14.5a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5.5a3 3 0 0 0 3 3ZM6 11.5a6 6 0 0 0 12 0M12 17.5V21', micOff: 'M9 6a3 3 0 0 1 6 0v5M9 9.5v2a3 3 0 0 0 4.5 2.6M6 11.5a6 6 0 0 0 9.8 4.6M12 17.5V21M4 4l16 16', install: 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14',
  replay: 'M5 12a7 7 0 1 0 2.3-5.2M7.5 3v4h4M10.5 9.5v5l4-2.5Z', film: 'M4 6h16v12H4zM8 6v12M16 6v12M4 10h4M4 14h4M16 10h4M16 14h4', slow: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 9v4l2.5 2M9.5 2.5h5',
  star: 'M12 4l2.5 5.2 5.7.7-4.2 3.9 1.1 5.6L12 16.6 6.9 19.4 8 13.8 3.8 9.9l5.7-.7Z', target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 12h.1', bulb: 'M9 17h6M10 20h4M12 4a5.5 5.5 0 0 0-3 10.1V17h6v-2.9A5.5 5.5 0 0 0 12 4Z', left: 'M14 6l-6 6 6 6', right: 'M10 6l6 6-6 6',
  cup: 'M8 4h8v6a4 4 0 0 1-8 0ZM8 6H4.5a3.5 3.5 0 0 0 3.8 4M16 6h3.5a3.5 3.5 0 0 1-3.8 4M12 14v4M8.5 20h7M10 18h4',
  down: 'M6 10l6 6 6-6', flag: 'M5 21V4M5 5h13l-3 4 3 4H5',
};
const SOLID = new Set(['play', 'pause', 'next']);
export function Icon({ n, size = 20 }: { n: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={SOLID.has(n) ? 'currentColor' : 'none'} stroke={SOLID.has(n) ? 'none' : 'currentColor'} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={PATHS[n]} />
    </svg>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), out = useLeaving();
  useEffect(() => {
    const d = ref.current!, from = document.activeElement as HTMLElement | null;
    if (!d.open) d.showModal();
    // Ao fechar, o foco volta para quem abriu.
    return () => { d.close(); if (from?.isConnected) from.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={ref} class={`${wide ? 'wide' : ''}${out ? ' leaving' : ''}`} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <header><h2>{title}</h2><button class="icon" aria-label="Fechar" onClick={onClose}><Icon n="x" /></button></header>
      <div class="body">{children}</div>
    </dialog>
  );
}

export type Choice<T> = [value: T, label: string, hint?: string];
/** Setas do teclado num grupo de opções. */
export function useArrows<T>(values: T[], value: T, onPick: (v: T) => void, disabled?: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d || disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const k = (values.indexOf(value) + d + values.length) % values.length;
    onPick(values[k]);
    (box.current!.children[k] as HTMLElement).focus();
  };
  return { ref: box, onKeyDown: move };
}
export function Pick<T extends string | number>({ value, options, onPick, label, disabled }: { value: T; options: Choice<T>[]; onPick: (v: T) => void; label: string; disabled?: boolean }) {
  const keys = useArrows(options.map(([v]) => v), value, onPick, disabled);
  return (
    <div class="pick" role="radiogroup" aria-label={label} {...keys}>
      {options.map(([v, t, h]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} tabIndex={v === value ? 0 : -1} disabled={disabled} onClick={() => onPick(v)} {...(h ? tip(h) : {})}>{t}</button>
      ))}
    </div>
  );
}

export interface Toast { id: number; text: string; tone: 'foul' | 'info' | 'good'; out?: boolean }
export const toasts = signal<Toast[]>([]);
let tid = 0;
export function toast(text: string, tone: Toast['tone'] = 'info', ms = 4200) {
  if (toasts.value.some((t) => t.text === text && !t.out)) return;
  const id = ++tid;
  toasts.value = [...toasts.value.slice(-2), { id, text, tone }];
  // O tempo só corre depois de o aviso ser desenhado: montar a mesa 3D pode segurar a tela por segundos.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    setTimeout(() => { toasts.value = toasts.value.map((t) => (t.id === id ? { ...t, out: true } : t)); }, ms);
    setTimeout(() => { toasts.value = toasts.value.filter((t) => t.id !== id); }, ms + (calm.matches ? 0 : 240));
  }));
}

/** Força nova leitura do relógio a cada `ms`. */
export function useTick(ms: number, on = true) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms, on]);
}

export async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch {
    const a = document.createElement('textarea');
    a.value = t;
    document.body.append(a);
    a.select();
    const ok = document.execCommand('copy');
    a.remove();
    return ok;
  }
}
export const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
