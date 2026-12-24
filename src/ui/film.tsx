/** Replay: rever a jogada em câmera lenta e mandar o lance por link. */
import { useSignal } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { decodeClip, encodeClip, faithful, type Clip } from '../game/clip';
import type { Controller } from '../game/controller';
import { simulate } from '../physics/sim';
import { tableOf } from '../rules';
import { trickOf } from '../ai/magic';
import { tableGeometry } from '../physics/table';
import { copyText, Icon, toast, useTick } from './bits';
import { tip } from './controls';
import { Leave, useLeaving } from './motion';
import { MODES, TRICK_NAMES } from './text';

export const clipUrl = (c: Clip) => `${location.origin}${location.pathname}#/r/${encodeClip(c)}`;
/** Lance vindo do endereço. `null` quando não há; `'ruim'` quando o link não serve. */
export function readClip(): Clip | 'ruim' | null {
  const m = /^#\/r\/(.*)$/.exec(location.hash);
  return m ? decodeClip(m[1]) ?? 'ruim' : null;
}

export async function shareClip(c: Clip, what: string) {
  const url = clipUrl(c), text = `${c.who || 'Alguém'}: ${what.toLowerCase()} no Caçapa`;
  if ('share' in navigator && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Caçapa', text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  toast((await copyText(url)) ? 'Link do lance copiado. Quem abrir vê a jogada, sem precisar entrar na mesa.' : 'O navegador não deixou copiar o link.', 'good', 5000);
}

const CAMS = [['filme', 'film', 'Cinema'], ['topo', 'top', 'De cima'], ['livre', 'orbit', 'Livre']] as const;

export function FilmBar({ c, onClose, closeText = 'Voltar ao jogo' }: { c: Controller; onClose: () => void; closeText?: string }) {
  useTick(500);
  // Saindo de cena o replay já acabou: a barra some mostrando o último lance.
  const kept = useRef(c.film.value), film = (kept.current = c.film.value ?? kept.current)!, out = useLeaving(), ended = c.filmEnded.value;
  const info = useMemo(() => {
    const kind = tableOf(film.mode), sim = simulate(kind, film.balls, film.shot);
    const t = trickOf(sim, tableGeometry(kind)), pots = sim.events.filter((e) => e.k === 'pocket' && e.a !== 0).length;
    return { name: t ? TRICK_NAMES[t.kind] : pots > 1 ? `${pots} bolas` : pots ? 'Bola na caçapa' : 'Tacada', same: faithful(film, sim) };
  }, [film]);
  const reel = c.reel.value, at = reel.findIndex((r) => r.clip === film);
  const cam = CAMS.findIndex(([k]) => k === c.cam.value), next = CAMS[(cam + 1) % CAMS.length];
  const live = c.waiting();
  const go = (d: number) => { const r = reel[at + d]; if (r) c.showFilm(r.clip); };
  return (
    <section class={`film${out ? ' leaving' : ''}`} aria-label="Replay">
      <div class="film-head">
        <Icon n="replay" />
        <p><strong>{info.name}</strong><small>{film.who ? `Jogada de ${film.who}` : 'Jogada'}, {MODES[film.mode].name}</small></p>
        {at >= 0 && reel.length > 1 && (
          <span class="film-reel">
            <button class="icon" aria-label="Jogada anterior" disabled={at === reel.length - 1} onClick={() => go(1)} {...tip('Jogada anterior')}><Icon n="left" /></button>
            <button class="icon" aria-label="Jogada seguinte" disabled={at === 0} onClick={() => go(-1)} {...tip('Jogada seguinte')}><Icon n="right" /></button>
          </span>
        )}
      </div>
      {!info.same && <p class="hint">A física do jogo mudou desde que este link foi feito: o lance pode sair diferente.</p>}
      <div class="film-acts">
        <button class={ended ? 'primary' : ''} onClick={() => c.showFilm(film)}><Icon n="replay" />{ended ? 'Ver de novo' : 'Do início'}</button>
        <button aria-pressed={c.filmSlow.value} onClick={() => { c.filmSlow.value = !c.filmSlow.value; }} {...tip('Devagar no contato e na caçapa')}><Icon n="slow" />Lenta</button>
        <button aria-label={`Câmera: ${next[2]}`} onClick={() => c.setCam(next[0])} {...tip(`Trocar para: ${next[2].toLowerCase()}`)}><Icon n={next[1]} />{next[2]}</button>
        <button onClick={() => void shareClip(film, info.name)} {...tip('Quem abrir o link vê esta jogada')}><Icon n="share" />Mandar lance</button>
        <button class={live && !ended ? 'primary' : ''} onClick={onClose}><Icon n="x" />{live === 'minha' ? 'Sua vez: voltar' : live ? 'Ver a tacada nova' : closeText}</button>
      </div>
    </section>
  );
}

/** Por cima da mesa, em qualquer tela do jogo. */
export function FilmLayer({ c }: { c: Controller }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && c.film.value) c.closeFilm(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [c]);
  return <Leave>{c.film.value && <FilmBar c={c} onClose={() => c.closeFilm()} />}</Leave>;
}

/** Quem abriu um link de lance: a jogada e o convite para jogar. */
export function FilmScreen({ c, clip, onClose }: { c: Controller; clip: Clip; onClose: () => void }) {
  const ready = useSignal(false);
  useEffect(() => {
    const f = () => { const small = innerWidth <= 820; c.stage.side = { left: 0, right: 0 }; c.stage.inset = { top: small ? 40 : 60, bottom: small ? 190 : 130, left: 0, right: 0 }; };
    f();
    addEventListener('resize', f);
    c.showFilm(clip);
    ready.value = true;
    return () => { removeEventListener('resize', f); c.closeFilm(); };
  }, [clip]);
  return (
    <main class="room film-room">
      <h1 class="film-logo">Caçapa</h1>
      {ready.value && c.film.value && <FilmBar c={c} onClose={onClose} closeText="Jogar também" />}
    </main>
  );
}
