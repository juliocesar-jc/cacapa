/** Controles da tacada: força, efeito, inclinação e ajuste fino. */
import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { Controller } from '../game/controller';
import { maxElevation } from '../rules';
import type { Session } from '../room/session';
import { Icon } from './bits';
import { Slider, tip } from './controls';

const zone = (p: number) => (p < 0.3 ? 'Leve' : p < 0.65 ? 'Média' : p < 0.88 ? 'Forte' : 'Pancada');

/** Puxe o taco para baixo e solte. O curso não depende do tamanho do trilho nem de onde o dedo tocou. */
export function PowerBar({ s, c }: { s: Session; c: Controller }) {
  const drag = useRef<{ y: number; travel: number } | null>(null);
  const held = useSignal(false);
  const p = c.power.value;
  const live = held.value || c.charging.value;
  const end = (fire: boolean) => {
    if (!drag.current) return;
    drag.current = null;
    held.value = false;
    if (!fire) return c.setPower(0);
    const e = c.shoot();
    if (e) s.onError(e);
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') end(false); };
    addEventListener('keydown', esc);
    return () => { removeEventListener('keydown', esc); if (drag.current) c.setPower(0); };
  }, []);
  const key = (e: KeyboardEvent) => {
    const d = { ArrowDown: 0.05, ArrowUp: -0.05, PageDown: 0.2, PageUp: -0.2 }[e.key];
    if (d) c.setPower(p + d);
    else if (e.key === 'Enter') { const err = c.shoot(); if (err) s.onError(err); } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div class={`power${live ? ' live' : ''}`} style={{ '--p': p }}>
      {live && <output class="gauge"><b>{Math.round(p * 100)}</b><small>{p < 0.02 ? 'Solte para cancelar' : zone(p)}</small></output>}
      <div
        class="track" role="slider" tabIndex={0} aria-label="Força da tacada" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}
        aria-valuetext={`${Math.round(p * 100)}%, ${zone(p).toLowerCase()}. Enter taca.`}
        {...(live ? {} : tip('Puxe para baixo e solte para tacar. Voltar ao topo cancela.', 'Espaço'))}
        onKeyDown={key}
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, travel: Math.max(110, Math.min(210, innerHeight - e.clientY - 14)) };
          held.value = true;
          c.setPower(0);
        }}
        onPointerMove={(e) => { const d = drag.current; if (d) c.setPower((e.clientY - d.y - 4) / d.travel); }}
        onPointerUp={() => end(true)}
        onPointerCancel={() => end(false)}
      >
        <span class="heat" />
        <span class="ticks"><i /><i /><i /></span>
        <span class="cueball" />
        <span class="stick" />
      </div>
      <span class="cap">{live ? 'Solte' : 'Puxe'}</span>
    </div>
  );
}

const LIMIT = 0.5;
/** Nome do efeito escolhido, em linguagem de mesa. */
export function spinName(a: number, b: number): string {
  const v = Math.abs(b) < 0.07 ? '' : b > 0 ? 'Seguida' : 'Puxada';
  const h = Math.abs(a) < 0.07 ? '' : a > 0 ? 'direita' : 'esquerda';
  if (!v && !h) return 'Sem efeito';
  return v ? (h ? `${v}, ${h}` : v) : `Lateral ${h}`;
}
const spinWhy = (a: number, b: number) =>
  Math.abs(a) < 0.07 && Math.abs(b) < 0.07 ? 'Bate no centro: a branca para ou segue natural.'
    : Math.abs(b) >= Math.abs(a) ? (b > 0 ? 'A branca continua andando depois do contato.' : 'A branca volta depois do contato.')
      : 'Muda o ângulo quando a branca toca a tabela.';

function CueBallFace({ c, big }: { c: Controller; big?: boolean }) {
  const t = c.tip.value;
  const held = useRef(false);
  // O círculo útil (0,5 do raio da bola) ocupa 78% do desenho.
  const span = LIMIT / 0.78;
  const move = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    let a = ((e.clientX - r.left) / r.width - 0.5) * 2 * span, b = -((e.clientY - r.top) / r.height - 0.5) * 2 * span;
    // Ímã no centro e nos eixos, para acertar o efeito puro sem esforço.
    if (Math.hypot(a, b) < 0.045) a = b = 0;
    else { if (Math.abs(a) < 0.022) a = 0; if (Math.abs(b) < 0.022) b = 0; }
    c.setTip(a, b);
  };
  const pos = { left: `${50 + (t.a / span) * 50}%`, top: `${50 - (t.b / span) * 50}%` };
  return (
    <div class={`face${big ? ' big' : ''}`} role="group" aria-label="Ponto em que o taco toca a branca" onDblClick={() => c.setTip(0, 0)}
      onPointerDown={(e) => { held.current = true; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (held.current) move(e); }} onPointerUp={() => { held.current = false; }} onPointerCancel={() => { held.current = false; }}>
      <svg viewBox="-50 -50 100 100" aria-hidden="true">
        <circle class="g" r="39" /><circle class="g" r="26" /><circle class="g" r="13" />
        <path class="x" d="M-39 0H-5M5 0H39M0-39V-5M0 5V39" />
        {(t.a !== 0 || t.b !== 0) && <line class="v" x1="0" y1="0" x2={(t.a / span) * 50} y2={(-t.b / span) * 50} />}
      </svg>
      <i class="chalk" style={pos} />
    </div>
  );
}

/** Miniatura sempre visível; tocar abre a branca grande com o nome do efeito e a inclinação. */
export function SpinControl({ c }: { c: Controller }) {
  const open = useSignal(false);
  const box = useRef<HTMLDivElement>(null);
  const t = c.tip.value, span = LIMIT / 0.78;
  const max = maxElevation(c.view.value!.game.mode, c.minElev.value), el = c.elevation, min = c.minElev.value;
  const deg = (x: number) => Math.round((x * 180) / Math.PI);
  useEffect(() => {
    if (!open.value) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) open.value = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = false; };
    document.addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); removeEventListener('keydown', esc); };
  }, [open.value]);
  const centered = t.a === 0 && t.b === 0;
  return (
    <div class="spin" ref={box}>
      {open.value && (
        <section class="spin-panel" aria-label="Efeito e inclinação">
          <header><strong>{spinName(t.a, t.b)}</strong><button class="link" disabled={centered} onClick={() => c.setTip(0, 0)}>Centralizar</button></header>
          <CueBallFace c={c} big />
          <p>{spinWhy(t.a, t.b)}</p>
          <div class="tilt">
            <svg viewBox="0 0 100 46" aria-hidden="true">
              <path class="g" d="M6 40H94" /><circle cx="20" cy="33" r="7" />
              <g transform={`rotate(${-deg(el)} 20 33)`}><path class="c" d="M28 33H92" /></g>
            </svg>
            <div>
              <span>Taco a {deg(el)}°{deg(el) >= 25 ? ', salto e curva' : ''}</span>
              <Slider label="Inclinação do taco" value={el} min={0} max={max} step={0.01} floor={min} format={(v) => `${deg(v)} graus`} onInput={(v) => c.setElev(v)} />
              {deg(min) >= 4 && <small>Mínimo de {deg(min)}° aqui: há tabela ou bola atrás. Bater mais em cima alivia.</small>}
            </div>
          </div>
        </section>
      )}
      <button class="spin-mini" aria-expanded={open.value} aria-label={`Efeito: ${spinName(t.a, t.b)}, taco a ${deg(el)} graus`} onClick={() => { open.value = !open.value; }} {...(open.value ? {} : tip('Efeito na branca e inclinação do taco', 'W A S D'))}>
        <span class="face"><i class="chalk" style={{ left: `${50 + (t.a / span) * 50}%`, top: `${50 - (t.b / span) * 50}%` }} /></span>
        <span class="lbl">{centered ? 'Efeito' : spinName(t.a, t.b)}</span>
        {deg(el) >= 4 && <span class={`deg${deg(min) >= 4 ? ' forced' : ''}`}><Icon n="tilt" size={13} />{deg(el)}°</span>}
      </button>
    </div>
  );
}

/** Régua para ajuste fino: arraste longo, giro mínimo. */
export function FineAim({ c }: { c: Controller }) {
  const x = useRef<number | null>(null);
  const pos = useSignal(0);
  return (
    <div class="fine" role="group" aria-label="Ajuste fino da mira" style={{ '--x': `${pos.value}px` }} {...tip('Ajuste fino: arraste para girar a mira bem devagar', '← →')}
      onPointerDown={(e) => { x.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (x.current === null) return; const d = e.clientX - x.current; x.current = e.clientX; pos.value += d; c.rotate(-d * 0.00022); }}
      onPointerUp={() => { x.current = null; }} onPointerCancel={() => { x.current = null; }}><i /></div>
  );
}
