/** Controles da tacada: força, efeito, inclinação e ajuste fino. */
import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { Controller } from '../game/controller';
import { buzz } from '../game/haptics';
import { Speed } from '../game/steer';
import { maxElevation } from '../rules';
import { cueRadius } from '../rules/cue';
import type { Session } from '../room/session';
import { Icon } from './bits';
import { Slider, tip } from './controls';
import { Leave, useLeaving } from './motion';

const zone = (p: number) => (p < 0.3 ? 'Leve' : p < 0.65 ? 'Média' : p < 0.88 ? 'Forte' : 'Pancada');

/** Quanto o dedo anda antes de o taco recuar, e a força abaixo da qual soltar não taca. */
const ARM = 14, CANCEL = 0.05, MARKS = [0.3, 0.65, 0.88];

/** Puxe o taco para baixo e solte. O curso não depende do tamanho do trilho nem de onde o dedo tocou. */
export function PowerBar({ s, c }: { s: Session; c: Controller }) {
  const drag = useRef<{ y: number; travel: number; armed: boolean } | null>(null);
  const held = useSignal(false);
  const p = c.power.value;
  const live = held.value || c.charging.value, out = useLeaving();
  const end = (fire: boolean) => {
    if (!drag.current) return;
    drag.current = null;
    held.value = false;
    c.pulling.value = false;
    if (!fire || c.power.value < CANCEL) return c.setPower(0);
    const e = c.shoot();
    if (e) s.onError(e);
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') end(false); };
    const turn = () => end(false);
    addEventListener('keydown', esc);
    addEventListener('orientationchange', turn);
    return () => { removeEventListener('keydown', esc); removeEventListener('orientationchange', turn); c.pulling.value = false; if (drag.current) c.setPower(0); };
  }, []);
  const pull = (y: number) => {
    const d = drag.current;
    if (!d) return;
    const was = c.power.value, p = Math.max(0, Math.min(1, (y - d.y - ARM) / d.travel));
    c.setPower(p);
    // Marcas que se sentem com o dedo: pegou, passou de cada faixa, chegou ao fim, dá para soltar sem tacar.
    if (!d.armed && p >= CANCEL) { d.armed = true; buzz('notch'); } else if (d.armed && p < CANCEL) { d.armed = false; buzz('cancel'); } else if (p === 1 && was < 1) buzz('full');
    else if (MARKS.some((m) => (was < m) !== (p < m))) buzz('notch');
  };
  const key = (e: KeyboardEvent) => {
    const d = { ArrowDown: 0.05, ArrowUp: -0.05, PageDown: 0.2, PageUp: -0.2 }[e.key];
    if (d) c.setPower(p + d);
    else if (e.key === 'Enter') { const err = c.shoot(); if (err) s.onError(err); } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div class={`power${live ? ' live' : ''}${out ? ' leaving' : ''}`} style={{ '--p': p }}>
      {live && <output class="gauge"><b>{Math.round(p * 100)}</b><small>{p < CANCEL ? 'Solte para cancelar' : zone(p)}</small></output>}
      <div
        class="track" role="slider" tabIndex={0} aria-label="Força da tacada" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)}
        aria-valuetext={`${Math.round(p * 100)}%, ${zone(p).toLowerCase()}. Enter taca.`}
        {...(live ? {} : tip('Puxe para baixo e solte para tacar. Voltar ao topo cancela.', 'Espaço'))}
        onKeyDown={key}
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          // O curso encurta perto da borda, para a força máxima caber sempre.
          drag.current = { y: e.clientY, travel: Math.max(60, Math.min(200, innerHeight - e.clientY - ARM - 12)), armed: false };
          held.value = true;
          c.dropGesture();
          c.pulling.value = true;
          c.setPower(0);
        }}
        onPointerMove={(e) => pull(e.clientY)}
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

/** A bola do painel é a branca vista pelo olho de quem taca, em escala: posição e tamanho da sola são os reais. */
const spot = (c: Controller) => { const t = c.tip.value, d = `${(cueRadius(0) / c.stage.g.spec.R) * 100}%`; return { left: `${50 + t.a * 50}%`, top: `${50 - t.b * 50}%`, width: d, height: d }; };
function CueBallFace({ c, big }: { c: Controller; big?: boolean }) {
  // A medida vale do toque ao soltar: nada que mude na tela no meio do gesto mexe no ponto escolhido.
  const held = useRef<DOMRect | null>(null);
  const move = (e: PointerEvent) => {
    const r = held.current!;
    let a = ((e.clientX - r.left) / r.width - 0.5) * 2, b = -((e.clientY - r.top) / r.height - 0.5) * 2;
    // Ímã no centro e nos eixos, para acertar o efeito puro sem esforço.
    if (Math.hypot(a, b) < 0.045) a = b = 0;
    else { if (Math.abs(a) < 0.022) a = 0; if (Math.abs(b) < 0.022) b = 0; }
    c.setTip(a, b);
  };
  return (
    <div class={`face${big ? ' big' : ''}`} role="group" aria-label="Ponto em que o taco toca a branca" onDblClick={() => c.setTip(0, 0)}
      onPointerDown={(e) => { held.current = e.currentTarget.getBoundingClientRect(); e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (held.current) move(e); }} onPointerUp={() => { held.current = null; }} onPointerCancel={() => { held.current = null; }}>
      <svg viewBox="-50 -50 100 100" aria-hidden="true">
        <path class="out" fill-rule="evenodd" d={`M0-50a50 50 0 1 0 .01 0zM0-${LIMIT * 50}a${LIMIT * 50} ${LIMIT * 50} 0 1 0 .01 0z`} />
        <circle class="g" r={LIMIT * 50} /><circle class="g" r={LIMIT * 25} />
        <path class="x" d={`M${-LIMIT * 50} 0H${LIMIT * 50}M0 ${-LIMIT * 50}V${LIMIT * 50}`} />
      </svg>
      <i class="chalk" style={spot(c)} />
    </div>
  );
}

/** Miniatura sempre visível; tocar abre a branca grande com o nome do efeito e a inclinação. */
export function SpinControl({ c }: { c: Controller }) {
  const open = c.spinning, out = useLeaving();
  const box = useRef<HTMLDivElement>(null);
  const t = c.tip.value;
  const max = maxElevation(c.view.value!.game.mode, c.minElev.value), el = c.elevation, min = c.minElev.value;
  const deg = (x: number) => Math.round((x * 180) / Math.PI);
  useEffect(() => () => { open.value = false; }, [c]);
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
    <div class={`spin${out ? ' leaving' : ''}`} ref={box}>
      <Leave>{open.value && (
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
            </div>
            <small class={deg(min) >= 4 ? 'forced' : ''}>{deg(min) >= 4 ? `Mínimo de ${deg(min)}°: há tabela ou bola atrás. Bater mais em cima alivia.` : 'Erga o taco para fazer curva ou saltar.'}</small>
          </div>
        </section>
      )}</Leave>
      <button class="spin-mini" aria-expanded={open.value} aria-label={`Efeito: ${spinName(t.a, t.b)}, taco a ${deg(el)} graus`} onClick={() => { open.value = !open.value; }} {...(open.value ? {} : tip('Efeito na branca e inclinação do taco', 'W A S D'))}>
        <span class="face"><i class="chalk" style={spot(c)} /></span>
        <span class="lbl">{centered ? 'Efeito' : spinName(t.a, t.b)}</span>
        <span class={`deg${deg(min) >= 4 ? ' forced' : ''}${deg(el) < 4 ? ' none' : ''}`}><Icon n="tilt" size={13} />{deg(el)}°</span>
      </button>
    </div>
  );
}

/** Graus por risco da roda, e pixels entre riscos. */
const STEP = 0.25, GAP = 11;
/** Roda de ajuste fino: gira sem fim, devagar é bem devagar, e cada risco é um "clique" no dedo. */
export function FineAim({ c }: { c: Controller }) {
  const hold = useRef<{ x: number; v: Speed } | null>(null);
  const turn = useSignal(0), out = useLeaving();
  const stop = () => { hold.current = null; c.aiming.value = false; };
  return (
    <div class={`fine${out ? ' leaving' : ''}`} role="group" aria-label="Ajuste fino da mira" style={{ '--x': `${((turn.value / STEP) * GAP).toFixed(1)}px` }} {...tip('Ajuste fino: arraste para girar a mira bem devagar', '← →')}
      onPointerDown={(e) => { if (c.pulling.value) return; const v = new Speed(); v.reset(e.timeStamp); hold.current = { x: e.clientX, v }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        const h = hold.current;
        if (!h || c.pulling.value) return;
        const d = e.clientX - h.x;
        if (!d) return;
        h.x = e.clientX;
        c.aiming.value = c.learned.value = true;
        const was = turn.value;
        turn.value -= c.fine(-d, h.v.add(Math.abs(d), e.timeStamp));
        if (Math.floor(was / STEP) !== Math.floor(turn.value / STEP)) buzz('notch');
      }}
      onPointerUp={stop} onPointerCancel={stop}><i /></div>
  );
}
