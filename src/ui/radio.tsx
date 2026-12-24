/** Rádio da sala: o que toca agora, a fila e o som. */
import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { canCapture, captureSpeaker, openSpeakerWindow, radioGesture, radioStatus, realSpeaker, setRadioOn, stopRealSpeaker } from '../radio/player';
import { parseVideos, STATIONS, videoTitle } from '../radio/yt';
import { addRecent, recents, saveSettings, settings } from '../room/profile';
import type { Session } from '../room/session';
import type { RadioOp, Track } from '../room/state';
import { clock, copyText, Icon, toast, useTick } from './bits';
import { Leave, useFlip, useLeaving } from './motion';
import { Check, percent, Slider, SliderRow, tip } from './controls';

const thumb = (vid: string, big = false) => `https://i.ytimg.com/vi/${vid}/${big ? 'mqdefault' : 'default'}.jpg`;
const link = (vid: string) => `https://youtu.be/${vid}`;
const isUrl = (t: string) => /^https?:|youtu\.?be/i.test(t);

export function RadioDock({ s, yt, onOpen, open }: { s: Session; yt: { current: HTMLDivElement | null }; onOpen: () => void; open: boolean }) {
  const r = s.state.value?.radio, cur = r?.current;
  const st = radioStatus.value, on = settings.value.radioOn;
  const op = (o: RadioOp) => s.dispatch({ t: 'radio', op: o });
  const locked = s.state.value?.config.radio === 'anfitriao' && !s.isHost;
  // Avisa quando outra pessoa coloca música.
  const known = useRef<Set<string> | null>(null);
  const all = r ? [...(r.current ? [r.current] : []), ...r.queue] : [];
  const key = all.map((t) => t.id).join();
  useEffect(() => {
    if (!r) return;
    const fresh = known.current && on ? all.filter((t) => !known.current!.has(t.id) && t.from !== s.id) : [];
    known.current = new Set(all.map((t) => t.id));
    if (fresh.length === 1) toast(`${fresh[0].by} colocou ${fresh[0].title || 'uma música'}`);
    else if (fresh.length > 1) toast(`${fresh[0].by} colocou ${fresh.length} músicas`);
  }, [key, !!r]);
  const paused = r?.pausedAt !== null;
  // Com o vídeo aberto, a caixa cresce: o que mora em cima dela sobe junto.
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const o = new ResizeObserver(() => document.documentElement.style.setProperty('--dock-h', `${box.current?.offsetHeight ?? 0}px`));
    o.observe(box.current!);
    return () => { o.disconnect(); document.documentElement.style.removeProperty('--dock-h'); };
  }, []);
  return (
    <section ref={box} class={`dock${cur && on ? '' : ' idle'}${open ? ' big' : ''}`} aria-label="Rádio">
      <div class="video" ref={yt} hidden={!cur || !on || realSpeaker.value !== 'off'} />
      <button class="title" aria-expanded={open} onClick={onOpen} {...(open ? {} : tip(cur ? 'Abrir a rádio' : 'Cole um link do YouTube e todo mundo ouve junto'))}>
        {!on ? <><Icon n="radio" /><span>Rádio desligada para você</span></> : cur ? <span class="two" key={cur.id}><strong>{cur.title || 'Carregando vídeo'}</strong><small>{st === 'offline' ? 'O YouTube não respondeu, tentando de novo' : paused ? 'Pausada' : `Pedido de ${cur.by}`}</small></span> : <><Icon n="radio" /><span>Colocar música</span></>}
      </button>
      {cur && on && (st === 'blocked' ? <button class="primary" onClick={radioGesture}><Icon n="sound" /> Ativar som</button> : !locked && (
        <>
          <button class="icon" aria-label={paused ? 'Tocar' : 'Pausar'} onClick={() => op({ o: 'pause', on: !paused })} {...tip(paused ? 'Tocar para todos' : 'Pausar para todos')}><Icon n={paused ? 'play' : 'pause'} /></button>
          <button class="icon" aria-label="Próxima" onClick={() => op({ o: 'skip', id: cur.id })} {...tip('Próxima música')}><Icon n="next" /></button>
        </>
      ))}
    </section>
  );
}

/** Campo único: cola link e mostra a prévia; escreve nome e abre a busca do YouTube. */
function AddMusic({ s, locked }: { s: Session; locked: boolean }) {
  const text = useSignal('');
  const busy = useSignal(false);
  const found = useSignal<{ ids: string[]; title: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const st = s.state.value!, cur = st.radio.current;
  const inQueue = (vid: string) => cur?.vid === vid || st.radio.queue.some((q) => q.vid === vid);
  const look = async (t: string) => {
    text.value = t;
    const ids = parseVideos(t).slice(0, 20);
    if (!ids.length) { found.value = null; return; }
    if (found.value?.ids.join() === ids.join()) return;
    found.value = { ids, title: '' };
    const title = await videoTitle(ids[0]);
    if (found.value?.ids[0] === ids[0]) found.value = { ids, title };
  };
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (parseVideos(t).length) return void look(t);
      toast('O que está copiado não é um link do YouTube.', 'foul');
    } catch { toast('O navegador não deixou ler o que foi copiado. Cole no campo com Ctrl+V.'); }
    input.current?.focus();
  };
  const add = async (now: boolean) => {
    const f = found.value;
    if (!f || busy.value) return;
    busy.value = true;
    radioGesture();
    for (const [i, vid] of f.ids.entries()) {
      const title = i === 0 && f.title ? f.title : await videoTitle(vid);
      s.dispatch({ t: 'radio', op: { o: 'add', vid, title, ...(now && i === 0 ? { now: true } : {}) } });
      addRecent({ vid, title });
    }
    busy.value = false;
    text.value = '';
    found.value = null;
  };
  const t = text.value.trim(), f = found.value;
  const search = () => { window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(t)}`, '_blank', 'noopener,noreferrer'); toast('Achou? Copie o link do vídeo, volte aqui e toque em Colar.'); };
  return (
    <>
      <form class="add" onSubmit={(e) => { e.preventDefault(); if (f) void add(false); else if (t && !isUrl(t)) search(); else if (t) toast('Esse link não é de um vídeo do YouTube.', 'foul'); }}>
        <div class="with-icon">
          <Icon n="search" size={17} />
          <input ref={input} value={text.value} placeholder="Link ou música" aria-label="Link do YouTube ou nome da música" onInput={(e) => void look(e.currentTarget.value)} />
          {t && <button type="button" class="icon" aria-label="Limpar" onClick={() => { text.value = ''; found.value = null; input.current?.focus(); }}><Icon n="x" size={15} /></button>}
        </div>
        {!t && 'clipboard' in navigator && <button type="button" onClick={() => void paste()} {...tip('Usa o link que você copiou')}><Icon n="paste" size={17} />Colar</button>}
        {t && !f && !isUrl(t) && <button type="submit" class="primary">Buscar</button>}
      </form>
      {t && !f && !isUrl(t) && <p class="hint">Abre o YouTube em outra aba. Copie o link do vídeo, volte e toque em Colar.</p>}
      {t && !f && isUrl(t) && <p class="hint">Continue: o link ainda não aponta para um vídeo do YouTube.</p>}
      <Leave>{f && (
        <div class="found">
          <img src={thumb(f.ids[0], true)} alt="" />
          <div>
            <strong>{f.ids.length > 1 ? `${f.ids.length} vídeos` : f.title || 'Procurando o título'}</strong>
            {inQueue(f.ids[0]) && <small>Já está na rádio</small>}
            <div class="row">
              <button class="primary" disabled={busy.value} onClick={() => void add(false)}>{cur ? 'Pôr na fila' : 'Tocar'}</button>
              {cur && !locked && <button disabled={busy.value} onClick={() => void add(true)}>Tocar agora</button>}
            </div>
          </div>
        </div>
      )}</Leave>
    </>
  );
}

function Now({ s, cur, locked }: { s: Session; cur: Track; locked: boolean }) {
  useTick(500);
  const r = s.state.value!.radio;
  const drag = useSignal<number | null>(null);
  const op = (o: RadioOp) => s.dispatch({ t: 'radio', op: o });
  const live = Math.max(0, ((r.pausedAt ?? s.now()) - r.startedAt) / 1000);
  const pos = drag.value ?? Math.min(live, cur.dur || live);
  return (
    <section class={`playing${useLeaving() ? ' leaving' : ''}`} aria-label="Tocando agora">
      <strong class="copyable">{cur.title || 'Carregando vídeo'}</strong>
      <small>{r.pausedAt !== null ? 'Pausada, ' : ''}pedido de {cur.by}</small>
      <Slider label="Posição da música" value={cur.dur ? pos : 0} min={0} max={cur.dur || 1} step={1} disabled={!cur.dur || locked} format={(v) => clock(v * 1000)}
        onInput={(v) => { drag.value = v; }} onCommit={(v) => { drag.value = null; op({ o: 'seek', id: cur.id, pos: v }); }} />
      <div class="now-foot">
        <small class="time">{clock(pos * 1000)}{cur.dur ? ` de ${clock(cur.dur * 1000)}` : ''}</small>
        <button class="link" onClick={() => void copyText(link(cur.vid)).then((ok) => toast(ok ? 'Link da música copiado.' : link(cur.vid), 'good'))}><Icon n="copy" size={15} />Copiar link</button>
      </div>
    </section>
  );
}

export function RadioPanel({ s }: { s: Session }) {
  const st = s.state.value!, r = st.radio, cur = r.current;
  const op = (o: RadioOp) => s.dispatch({ t: 'radio', op: o });
  const locked = st.config.radio === 'anfitriao' && !s.isHost;
  const quick = (vid: string, title: string) => { radioGesture(); op({ o: 'add', vid, title }); addRecent({ vid, title }); };
  const list = useFlip<HTMLOListElement>(r.queue.map((q) => q.id).join());
  const old = recents.value.filter((q) => q.vid !== cur?.vid && !r.queue.some((t) => t.vid === q.vid)).slice(0, 5);
  return (
    <div class="pane radio">
      <AddMusic s={s} locked={locked} />
      <Leave>{cur && <Now key={cur.id} s={s} cur={cur} locked={locked} />}</Leave>
      {(cur || r.queue.length > 0) && <h3>A seguir</h3>}
      {r.queue.length > 0 ? (
        <ol class="queue" ref={list}>
          {r.queue.map((q, i) => (
            <li key={q.id} data-key={q.id}>
              <img src={thumb(q.vid)} alt="" loading="lazy" />
              <div><strong>{q.title || 'Vídeo sem título'}</strong><small>{q.by}</small></div>
              {!locked && (
                <span class="acts">
                  <button class="icon" aria-label={`Tocar agora: ${q.title}`} onClick={() => op({ o: 'play', id: q.id })} {...tip('Tocar agora')}><Icon n="play" size={15} /></button>
                  <button class="icon" aria-label={`Subir na fila: ${q.title}`} disabled={i === 0} onClick={() => op({ o: 'move', id: q.id, to: i - 1 })} {...tip('Subir na fila')}><Icon n="up" size={16} /></button>
                </span>
              )}
              {(!locked || q.from === s.id) && <button class="icon" aria-label={`Tirar da fila: ${q.title}`} onClick={() => op({ o: 'remove', id: q.id })} {...tip('Tirar da fila')}><Icon n="x" size={16} /></button>}
            </li>
          ))}
        </ol>
      ) : cur && <p class="hint">Nada na fila. Quando esta acabar, a rádio para.</p>}

      <h3>{cur ? 'Estações prontas' : 'Comece com uma estação'}</h3>
      <div class="stations">
        {STATIONS.map((q) => <button key={q.vid} onClick={() => quick(q.vid, q.title)} {...tip(cur ? 'Pôr na fila' : 'Tocar')}><img src={thumb(q.vid)} alt="" loading="lazy" /><span>{q.name}</span></button>)}
      </div>
      {old.length > 0 && <><h3>Você já colocou</h3><ul class="recent">{old.map((q) => <li key={q.vid}><button onClick={() => quick(q.vid, q.title)}><Icon n="plus" size={15} /><span>{q.title || q.vid}</span></button></li>)}</ul></>}

      <h3>Som para você</h3>
      <SliderRow label="Volume da rádio" value={settings.value.music} min={0} max={1} step={0.01} format={percent} onInput={(music) => saveSettings({ music })}>Volume</SliderRow>
      <Speaker />
      {s.isHost && <Check checked={st.config.radio === 'anfitriao'} onChange={(on) => s.dispatch({ t: 'config', patch: { radio: on ? 'anfitriao' : 'todos' } })}>Só eu controlo a fila (todos podem pedir)</Check>}
    </div>
  );
}

export function Speaker() {
  const v = settings.value, real = realSpeaker.value;
  return (
    <div class="speaker">
      <Check checked={v.radioOn} onChange={setRadioOn}>Ouvir a rádio</Check>
      <Check checked={v.speaker} onChange={(on) => { saveSettings({ speaker: on }); if (!on && real !== 'off') stopRealSpeaker(); }}>Efeito de caixa de som</Check>
      {v.speaker && v.radioOn && canCapture && (
        <details open={real !== 'off'}>
          <summary>Som avançado</summary>
          <div class="real">
            {real === 'off' && <><p class="hint">Passa a música de verdade pela caixa, com eco do salão. O vídeo vai para uma janelinha e o jogo capta o áudio dela.</p><button onClick={() => { if (!openSpeakerWindow()) toast('O navegador bloqueou a janela. Libere pop-ups para este site.', 'foul'); }}>Usar caixa de som real</button></>}
            {real === 'window' && <><p class="hint">Agora escolha a guia <b>Caçapa Rádio</b> e deixe marcado o compartilhamento de áudio.</p><button class="primary" onClick={async () => { const e = await captureSpeaker(); if (e) toast(e, 'foul', 6000); }}>Ligar na caixa</button><button onClick={stopRealSpeaker}>Cancelar</button></>}
            {real === 'on' && <><p class="hint">Caixa de som real ligada.</p><button onClick={stopRealSpeaker}>Desligar</button></>}
          </div>
        </details>
      )}
    </div>
  );
}
