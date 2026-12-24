/** Reações rápidas: um botão, oito caras, um toque. */
import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { sfx } from '../audio/sfx';
import type { Controller } from '../game/controller';
import { EMOTE_MS, EMOTES } from '../room/emotes';
import { member } from '../room/state';
import type { Session } from '../room/session';
import { Icon } from './bits';
import { tip } from './controls';
import { muted } from './hud';
import { compact } from './menu';
import { Leave } from './motion';

/** As caras sobem perto do cartão de quem reagiu; quem assiste reage no canto. */
export function Emotes({ s, c }: { s: Session; c: Controller }) {
  const st = s.state.value!, list = s.emotes.value.filter((e) => !muted.value.has(e.by)), last = list.at(-1);
  useEffect(() => { if (last && s.now() - last.at < EMOTE_MS) sfx.ui('pop'); }, [last?.id]);
  const side = (id: string) => { const p = c.view.value?.players.indexOf(id) ?? -1; return p < 0 ? 'fora' : p ? 'p1' : 'p0'; };
  return (
    <div class="emotes" aria-live="polite">
      {(['p0', 'p1', 'fora'] as const).map((k) => (
        <div key={k} class={`emote-lane ${k}`}>
          {list.filter((e) => side(e.by) === k).slice(-3).map((e) => <p key={e.id} class="emote"><b aria-hidden="true">{EMOTES[e.n][0]}</b><span>{k === 'fora' ? `${member(st, e.by)?.nick ?? ''}: ` : ''}{EMOTES[e.n][1]}</span></p>)}
        </div>
      ))}
    </div>
  );
}

export function EmoteButton({ s, c }: { s: Session; c: Controller }) {
  const open = useSignal(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open.value) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) open.value = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = false; };
    document.addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); removeEventListener('keydown', esc); };
  }, [open.value]);
  // Na tela pequena o canto é dos controles da tacada: na minha vez o botão sai.
  if (compact.value && c.myTurn) return null;
  return (
    <div class="emote-box" ref={box}>
      <Leave>{open.value && (
        <div class="emote-pick" role="group" aria-label="Reações">
          {EMOTES.map(([f, name], n) => <button key={name} aria-label={name} onClick={() => { s.react(n); open.value = false; }} {...tip(name)}>{f}</button>)}
        </div>
      )}</Leave>
      <button class="emote-open" aria-label="Reagir" aria-expanded={open.value} onClick={() => { open.value = !open.value; }} {...(open.value ? {} : tip('Reagir à jogada'))}><Icon n="smile" size={22} /></button>
    </div>
  );
}
