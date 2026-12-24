/** Peças de controle próprias: slider, tooltip e tecla. Nada de aparência nativa. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

/* ---------------------------------------------------------------- slider */

export interface SliderProps {
  value: number; min: number; max: number; step?: number; label: string;
  /** A cada movimento. */
  onInput?: (v: number) => void;
  /** Só ao soltar (ou a cada tecla). */
  onCommit?: (v: number) => void;
  /** Como dizer o valor, na tela e no leitor de tela. */
  format?: (v: number) => string;
  disabled?: boolean;
  /** Abaixo disto o valor não vai: mostra a parte bloqueada do trilho. */
  floor?: number;
}

export function Slider({ value, min, max, step = 1, label, onInput, onCommit, format, disabled, floor }: SliderProps) {
  const el = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const last = useRef(value);
  const span = max - min || 1;
  const fit = (v: number) => Math.max(floor ?? min, Math.min(max, Number((Math.round((v - min) / step) * step + min).toFixed(6))));
  const pct = (v: number) => `${(Math.max(0, Math.min(1, (v - min) / span)) * 100).toFixed(2)}%`;
  const at = (e: PointerEvent) => {
    const r = el.current!.getBoundingClientRect();
    last.current = fit(min + Math.max(0, Math.min(1, (e.clientX - r.left - 10) / Math.max(1, r.width - 20))) * span);
    onInput?.(last.current);
  };
  const key = (e: KeyboardEvent) => {
    const big = span / 10;
    const d: Record<string, number> = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big };
    const v = e.key === 'Home' ? min : e.key === 'End' ? max : e.key in d ? value + d[e.key] * (e.shiftKey ? 5 : 1) : null;
    if (v === null || disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const f = fit(v);
    onInput?.(f);
    onCommit?.(f);
  };
  return (
    <div
      ref={el} class="slider" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
      aria-valuetext={format?.(value)} aria-disabled={disabled} onKeyDown={key}
      onPointerDown={(e) => { if (disabled || e.button) return; held.current = true; e.currentTarget.setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={(e) => { if (held.current) at(e); }}
      onPointerUp={() => { if (held.current) { held.current = false; onCommit?.(last.current); } }}
      onPointerCancel={() => { held.current = false; }}
    >
      <span class="rail"><i class="fill" style={{ width: pct(value) }} />{floor !== undefined && floor > min && <i class="lock" style={{ width: pct(floor) }} />}</span>
      <span class="thumb" style={{ left: `calc(10px + (100% - 20px) * ${parseFloat(pct(value)) / 100})` }} />
    </div>
  );
}

/** Linha com nome, slider e valor. */
export function SliderRow({ children, ...p }: SliderProps & { children: ComponentChildren }) {
  return <div class="slider-row"><span>{children}</span><Slider {...p} /><output>{p.format?.(p.value) ?? p.value}</output></div>;
}

export const percent = (v: number) => `${Math.round(v * 100)}%`;

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: ComponentChildren }) {
  return (
    <button type="button" class="check" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}>
      <i class="switch" /><span>{children}</span>
    </button>
  );
}

export const Key = ({ children }: { children: ComponentChildren }) => <kbd>{children}</kbd>;

/* --------------------------------------------------------------- tooltip */

/** Atributos de tooltip. `key` mostra o atalho numa tecla. */
export const tip = (text: string, key?: string) => ({ 'data-tip': text, ...(key ? { 'data-tip-key': key } : {}) });

const DELAY = 350, HOLD = 500;

/**
 * Uma única camada para todos os elementos com `data-tip`. Abre ao passar o mouse, ao focar
 * pelo teclado e ao segurar o dedo; usa popover para ficar acima de diálogos.
 */
export function TipLayer() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    let target: HTMLElement | null = null, timer = 0, closed = 0;
    const find = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>('[data-tip]') : null);
    const hide = () => {
      clearTimeout(timer);
      if (!target) return;
      if (target.getAttribute('aria-describedby') === 'dica') target.removeAttribute('aria-describedby');
      target = null;
      if (el.matches(':popover-open')) { el.hidePopover(); closed = performance.now(); }
    };
    const open = () => {
      if (!target?.isConnected || !target.dataset.tip) return hide();
      el.textContent = target.dataset.tip;
      if (target.dataset.tipKey) { const k = document.createElement('kbd'); k.textContent = target.dataset.tipKey; el.append(' ', k); }
      if (!target.hasAttribute('aria-describedby')) target.setAttribute('aria-describedby', 'dica');
      if (!el.matches(':popover-open')) el.showPopover();
      const r = target.getBoundingClientRect(), b = el.getBoundingClientRect(), m = 8;
      const x = Math.max(m, Math.min(innerWidth - b.width - m, r.left + r.width / 2 - b.width / 2));
      const above = r.top - b.height - m, below = r.bottom + m;
      const y = below + b.height + m <= innerHeight || above < m ? below : above;
      el.style.left = `${x}px`;
      el.style.top = `${Math.max(m, Math.min(innerHeight - b.height - m, y))}px`;
    };
    const arm = (t: HTMLElement | null, wait: number) => {
      if (t === target) return;
      // Entre vizinhos, troca na hora.
      const quick = el.matches(':popover-open') || performance.now() - closed < 200;
      hide();
      if (!t) return;
      target = t;
      timer = setTimeout(open, quick && wait < HOLD ? 0 : wait) as unknown as number;
    };
    const over = (e: PointerEvent) => { if (e.pointerType === 'mouse' && !e.buttons) arm(find(e.target), DELAY); };
    const down = (e: PointerEvent) => { if (e.pointerType === 'mouse') hide(); else { hide(); arm(find(e.target), HOLD); } };
    const up = (e: PointerEvent) => { if (e.pointerType !== 'mouse') { if (el.matches(':popover-open')) setTimeout(hide, 1600); else hide(); } };
    const move = (e: PointerEvent) => { if (e.pointerType !== 'mouse' && target && !el.matches(':popover-open') && Math.hypot(e.movementX, e.movementY) > 4) hide(); };
    const focus = (e: FocusEvent) => { const t = find(e.target); if (t && (e.target as Element).matches(':focus-visible')) arm(t, 0); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    const o = { capture: true, passive: true };
    document.addEventListener('pointerover', over, o);
    document.addEventListener('pointerdown', down, o);
    document.addEventListener('pointerup', up, o);
    document.addEventListener('pointermove', move, o);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', key, true);
    addEventListener('blur', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', over, o);
      document.removeEventListener('pointerdown', down, o);
      document.removeEventListener('pointerup', up, o);
      document.removeEventListener('pointermove', move, o);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', key, true);
      removeEventListener('blur', hide);
    };
  }, []);
  return <div ref={box} id="dica" class="tip" role="tooltip" popover="manual" />;
}
