import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { sfx } from '../audio/sfx';
import type { Controller } from '../game/controller';
import { attachRadio, canCapture, captureSpeaker, detachRadio, openSpeakerWindow, radioGesture, radioStatus, realSpeaker, setRadioOn, stopRealSpeaker } from '../radio/player';
import { parseVideos, videoTitle } from '../radio/yt';
import { profile, saveSettings, settings, type Settings } from '../room/profile';
import type { Session } from '../room/session';
import { member, sideOf, type RadioOp } from '../room/state';
import { exit } from './app';
import { Avatar, clock, Dialog, Icon, Pick, toast, useTick } from './bits';
import { ProfileForm } from './home';
import { Controls, Decision, Ending, Paused, Scoreboard, Status, useInset } from './hud';
import { invite, Lobby } from './lobby';
import { BOTS, MODES, RULES } from './text';

type Tab = 'mesa' | 'chat' | 'radio';
type Modal = 'ajustes' | 'regras' | 'sair' | null;

export function Room({ s, c }: { s: Session; c: Controller }) {
  const tab = useSignal<Tab | null>(null);
  const modal = useSignal<Modal>(null);
  const seen = useSignal(0);
  const yt = useRef<HTMLDivElement>(null);
  const st = s.state.value;
  const status = s.status.value;
  const playing = !!c.view.value;
  useInset(c, tab.value !== null, playing, !playing);

  useEffect(() => { attachRadio(yt.current!, s); return () => detachRadio(); }, [s]);
  useEffect(() => { if (status === 'kicked') { exit(true); toast('O anfitrião removeu você da mesa.', 'foul', 7000); } }, [status]);

  const chat = st?.chat ?? [];
  const lastChat = chat.filter((m) => !m.sys).at(-1);
  const unread = tab.value === 'chat' ? 0 : chat.filter((m) => !m.sys && m.at > seen.value && m.by !== s.id).length;
  useEffect(() => { if (lastChat && lastChat.by !== s.id && s.now() - lastChat.at < 5000) sfx.ui('msg'); }, [lastChat?.id]);
  useEffect(() => { if (tab.value === 'chat' && lastChat) seen.value = lastChat.at; }, [tab.value, lastChat?.id]);
  useEffect(() => { if (!seen.value && st) seen.value = s.now(); }, [!!st]);

  const board = st ? st.queue.map((q, i) => `${i + 1}. ${member(st, q)?.nick ?? ''}`).join('|') : '';
  useEffect(() => { c.stage.setBoard('Linha de fora', board ? board.split('|') : []); }, [board, c]);

  const open = (t: Tab) => { tab.value = tab.value === t ? null : t; };
  const inMatch = !!st && sideOf(st, s.id) !== null && (st.phase === 'playing' || st.phase === 'frameEnd');
  const alone = st && s.online.value && s.relays.value === 0 && Object.values(s.links.value).every((l) => !l.direct);

  return (
    <div class={`room${tab.value ? ' with-drawer' : ''}`}>
      {st && playing && <><Scoreboard s={s} c={c} /><Status s={s} c={c} /><Controls s={s} c={c} /><Decision s={s} c={c} /><Paused s={s} c={c} /><Ending s={s} c={c} /></>}
      {st && !playing && <Lobby s={s} />}
      {!st && <Waiting s={s} />}
      {alone && <p class="netbar" role="status">Sem conexão. Tentando voltar para a sala.</p>}

      <nav class="top" aria-label="Menu">
        <button class="invite" onClick={() => void invite(s)}><Icon n="link" /><span>Convidar</span></button>
        <button aria-pressed={tab.value === 'mesa'} onClick={() => open('mesa')} title="Quem está na mesa e fila"><Icon n="people" /><span class="count">{st?.members.filter((m) => m.online && !m.bot).length ?? 0}</span></button>
        <button aria-pressed={tab.value === 'chat'} onClick={() => open('chat')} title="Conversa"><Icon n="chat" />{unread > 0 && <span class="count new">{unread}</span>}</button>
        <button aria-pressed={tab.value === 'radio'} onClick={() => open('radio')} title="Rádio"><Icon n="radio" /></button>
        <button onClick={() => { modal.value = 'regras'; }} title="Regras"><Icon n="book" /></button>
        <button onClick={() => { modal.value = 'ajustes'; }} title="Ajustes"><Icon n="gear" /></button>
        <button onClick={() => { if (inMatch) modal.value = 'sair'; else exit(); }} title="Sair da mesa"><Icon n="exit" /></button>
      </nav>

      <RadioDock s={s} yt={yt} onOpen={() => open('radio')} open={tab.value === 'radio'} />
      {tab.value !== 'chat' && <Bubbles s={s} />}

      {st && tab.value && (
        <aside class="drawer" aria-label={tab.value}>
          <div class="tabs" role="tablist">
            {(['mesa', 'chat', 'radio'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab.value === t} onClick={() => { tab.value = t; }}>{{ mesa: 'Mesa', chat: 'Conversa', radio: 'Rádio' }[t]}</button>)}
            <button class="icon" aria-label="Fechar painel" onClick={() => { tab.value = null; }}><Icon n="x" /></button>
          </div>
          {tab.value === 'mesa' && <People s={s} />}
          {tab.value === 'chat' && <Chat s={s} />}
          {tab.value === 'radio' && <RadioPanel s={s} />}
        </aside>
      )}

      {modal.value === 'ajustes' && <SettingsDialog s={s} onClose={() => { modal.value = null; }} />}
      {modal.value === 'regras' && st && (
        <Dialog wide title={`Regras: ${MODES[st.config.mode].name}`} onClose={() => { modal.value = null; }}>
          <ol class="rules">{RULES[st.config.mode].map((r) => <li key={r}>{r}</li>)}</ol>
          <h3>Comandos</h3>
          <dl class="keys">
            <dt>Arrastar</dt><dd>gira a mira (Shift deixa mais lento)</dd><dt>Clicar</dt><dd>mira na bola ou no ponto</dd><dt>← →</dt><dd>ajuste da mira</dd>
            <dt>Espaço</dt><dd>segure para carregar a força, solte para tacar, Esc cancela</dd><dt>W A S D</dt><dd>efeito na branca</dd><dt>Q E</dt><dd>baixa e levanta o taco (massé e salto)</dd><dt>1 2 3</dt><dd>câmeras</dd><dt>Roda</dt><dd>aproxima e afasta</dd>
          </dl>
        </Dialog>
      )}
      {modal.value === 'sair' && (
        <Dialog title="Sair da mesa?" onClose={() => { modal.value = null; }}>
          <p>A partida está em andamento. Se você sair, o adversário vence. Para só fechar e voltar depois, feche a aba: seu lugar fica guardado por 3 minutos.</p>
          <div class="choices">
            <button class="primary" onClick={() => { modal.value = null; }}><strong>Continuar jogando</strong></button>
            <button onClick={() => { modal.value = null; s.dispatch({ t: 'concede' }); }}><strong>Desistir e ficar</strong><small>Encerra a partida</small></button>
            <button onClick={() => exit()}><strong>Desistir e sair</strong></button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Waiting({ s }: { s: Session }) {
  const st = s.status.value;
  return (
    <section class="card wait" role="status">
      {st === 'empty' ? (
        <>
          <h2>Ninguém na mesa ainda</h2>
          <p>{s.relays.value ? 'A mesa abre assim que alguém dela aparecer. Você também pode abrir com este mesmo link.' : 'Não consegui alcançar a rede. Confira sua internet ou se um bloqueador está ativo.'}</p>
          <div class="choices"><button class="primary" onClick={() => s.takeRoom()}><strong>Abrir a mesa</strong></button><button onClick={() => exit()}><strong>Voltar</strong></button></div>
        </>
      ) : st === 'closed' ? (
        <><h2>Não deu para conectar</h2><div class="choices"><button class="primary" onClick={() => exit()}><strong>Voltar</strong></button></div></>
      ) : <><h2>Procurando a mesa</h2><p>{s.relays.value ? 'Conectado. Chamando quem está jogando.' : 'Conectando ao ponto de encontro.'}</p></>}
    </section>
  );
}

function People({ s }: { s: Session }) {
  const st = s.state.value!;
  const inQueue = st.queue.includes(s.id), seated = st.seats.includes(s.id);
  const m = st.match, side = sideOf(st, s.id);
  const row = (id: string, note: string) => {
    const q = member(st, id);
    if (!q) return null;
    const l = s.links.value[id];
    return (
      <li key={id}>
        <Avatar photo={s.photos.value[id]} nick={q.nick} hue={q.hue} size={34} off={!q.online} />
        <div><strong>{q.nick}{id === s.id && <em> (você)</em>}</strong><small>{q.online ? note : 'Sem conexão'}{id === st.host ? ', anfitrião' : ''}{l && q.online ? (l.direct ? `, direto${l.rtt ? ` ${Math.round(l.rtt)} ms` : ''}` : ', via encontro') : ''}</small></div>
        {s.isHost && id !== s.id && !q.bot && <button class="link" onClick={() => s.kick(id)}>Remover</button>}
      </li>
    );
  };
  const watchers = st.members.filter((q) => !st.seats.includes(q.id) && !st.queue.includes(q.id));
  return (
    <div class="pane">
      <h3>Na mesa</h3>
      <ul class="people">{st.seats.map((id) => id && row(id, member(st, id)?.bot ? `Bot ${BOTS[member(st, id)!.bot!].toLowerCase()}` : 'Jogando'))}</ul>
      <h3>Linha de fora</h3>
      {st.queue.length ? <ol class="people">{st.queue.map((id, i) => row(id, i === 0 ? 'Próximo a jogar' : `${i + 1}º da fila`))}</ol> : <p class="hint">Fila vazia. Quem entrar joga contra o vencedor.</p>}
      {!seated && <button class={inQueue ? '' : 'primary'} onClick={() => s.dispatch({ t: 'queue', on: !inQueue })}>{inQueue ? 'Sair da fila' : 'Entrar na fila'}</button>}
      {watchers.length > 0 && <><h3>Assistindo</h3><ul class="people">{watchers.map((q) => row(q.id, 'Assistindo'))}</ul></>}
      {m && side !== null && st.phase === 'playing' && (
        <div class="match-actions">
          <button onClick={() => s.dispatch({ t: 'stalemate', on: !m.stalemate[side] })}>{m.stalemate[side] ? 'Retirar proposta de impasse' : m.stalemate[side ? 0 : 1] ? 'Aceitar impasse e remontar' : 'Propor impasse'}</button>
          <button class="danger" onClick={() => s.dispatch({ t: 'concede' })}>Desistir</button>
        </div>
      )}
      {m?.stalemate.some(Boolean) && <p class="hint">Impasse proposto: se os dois aceitarem, as bolas são remontadas e a mesma pessoa dá a saída.</p>}
    </div>
  );
}

function Chat({ s }: { s: Session }) {
  const text = useSignal('');
  const end = useRef<HTMLDivElement>(null);
  const chat = s.state.value!.chat;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat.length]);
  return (
    <div class="pane chat">
      <div class="log" aria-live="polite">
        {chat.length === 0 && <p class="hint">Diga oi para a mesa.</p>}
        {chat.map((m) => m.sys ? <p key={m.id} class="sys">{m.text}</p> : <p key={m.id}><b style={{ color: `hsl(${m.hue} 70% 72%)` }}>{m.nick}</b> {m.text}</p>)}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (text.value.trim()) s.dispatch({ t: 'chat', text: text.value }); text.value = ''; }}>
        <input value={text.value} maxLength={240} placeholder="Mensagem" aria-label="Mensagem" onInput={(e) => { text.value = e.currentTarget.value; }} /><button type="submit">Enviar</button>
      </form>
    </div>
  );
}

function Bubbles({ s }: { s: Session }) {
  useTick(1000);
  const chat = s.state.value?.chat.filter((m) => !m.sys && s.now() - m.at < 7000).slice(-3) ?? [];
  return <div class="bubbles" aria-hidden="true">{chat.map((m) => <p key={m.id}><b style={{ color: `hsl(${m.hue} 70% 72%)` }}>{m.nick}</b> {m.text}</p>)}</div>;
}

/* ------------------------------------------------------------------ rádio */

function RadioDock({ s, yt, onOpen, open }: { s: Session; yt: { current: HTMLDivElement | null }; onOpen: () => void; open: boolean }) {
  const r = s.state.value?.radio, cur = r?.current;
  const st = radioStatus.value, on = settings.value.radioOn;
  const op = (o: RadioOp) => s.dispatch({ t: 'radio', op: o });
  return (
    <section class={`dock${cur && on ? '' : ' idle'}${open ? ' big' : ''}`} aria-label="Rádio">
      <div class="video" ref={yt} hidden={!cur || !on || realSpeaker.value !== 'off'} />
      <button class="title" onClick={onOpen} title="Abrir rádio">
        {!on ? 'Rádio desligada para você' : cur ? <><strong>{cur.title || 'Carregando vídeo'}</strong><small>{r!.pausedAt !== null ? 'Pausada' : `Pedido de ${cur.by}`}</small></> : <><Icon n="radio" /> Colocar música</>}
      </button>
      {cur && on && (st === 'blocked' ? <button class="primary" onClick={radioGesture}><Icon n="sound" /> Ativar som</button> : (
        <>
          <button class="icon" aria-label={r!.pausedAt !== null ? 'Tocar' : 'Pausar'} onClick={() => op({ o: 'pause', on: r!.pausedAt === null })}><Icon n={r!.pausedAt !== null ? 'play' : 'pause'} /></button>
          <button class="icon" aria-label="Próxima" onClick={() => op({ o: 'skip', id: cur.id })}><Icon n="next" /></button>
        </>
      ))}
    </section>
  );
}

function RadioPanel({ s }: { s: Session }) {
  useTick(1000);
  const st = s.state.value!, r = st.radio, cur = r.current;
  const text = useSignal('');
  const busy = useSignal(false);
  const op = (o: RadioOp) => s.dispatch({ t: 'radio', op: o });
  const locked = st.config.radio === 'anfitriao' && !s.isHost;
  const add = async (e: Event) => {
    e.preventDefault();
    const t = text.value.trim();
    if (!t || busy.value) return;
    const ids = parseVideos(t);
    if (!ids.length) {
      if (/^https?:|youtu/.test(t)) toast('Esse link não é de um vídeo do YouTube.', 'foul');
      else window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(t)}`, '_blank', 'noopener');
      return;
    }
    busy.value = true;
    text.value = '';
    radioGesture();
    for (const vid of ids.slice(0, 20)) op({ o: 'add', vid, title: await videoTitle(vid) });
    busy.value = false;
  };
  const isLink = parseVideos(text.value).length > 0;
  const pos = cur ? Math.max(0, ((r.pausedAt ?? s.now()) - r.startedAt) / 1000) : 0;
  return (
    <div class="pane radio">
      <form onSubmit={(e) => void add(e)}>
        <input value={text.value} placeholder="Cole um link do YouTube" aria-label="Link do YouTube ou busca" onInput={(e) => { text.value = e.currentTarget.value; }} />
        <button type="submit" class="primary" disabled={!text.value.trim() || busy.value}>{!text.value.trim() || isLink ? 'Pôr na fila' : 'Buscar'}</button>
      </form>
      {text.value.trim() && !isLink && <p class="hint">Buscar abre o YouTube em outra aba. Copie o link do vídeo e cole aqui.</p>}
      {cur && (
        <div class="now">
          <strong>{cur.title || 'Carregando vídeo'}</strong>
          <input type="range" min={0} max={cur.dur || 1} step={1} value={Math.min(pos, cur.dur || 1)} disabled={!cur.dur || locked} aria-label="Posição" onChange={(e) => op({ o: 'seek', id: cur.id, pos: Number(e.currentTarget.value) })} />
          <small>{clock(pos * 1000)}{cur.dur ? ` de ${clock(cur.dur * 1000)}` : ''}</small>
        </div>
      )}
      <h3>A seguir</h3>
      {r.queue.length ? (
        <ol class="queue">
          {r.queue.map((q, i) => (
            <li key={q.id}>
              <img src={`https://i.ytimg.com/vi/${q.vid}/default.jpg`} alt="" loading="lazy" />
              <div><strong>{q.title || q.vid}</strong><small>{q.by}</small></div>
              {!locked && <><button class="icon" aria-label="Subir na fila" disabled={i === 0} onClick={() => op({ o: 'move', id: q.id, to: i - 1 })}><Icon n="up" size={16} /></button><button class="icon" aria-label="Tirar da fila" onClick={() => op({ o: 'remove', id: q.id })}><Icon n="x" size={16} /></button></>}
            </li>
          ))}
        </ol>
      ) : <p class="hint">Fila vazia. Todo mundo da sala ouve a mesma música, no mesmo ponto.</p>}
      <h3>Som</h3>
      <label class="slider">Volume<input type="range" min={0} max={1} step={0.01} value={settings.value.music} onInput={(e) => saveSettings({ music: Number(e.currentTarget.value) })} /></label>
      <Speaker />
      {s.isHost && <label class="check"><input type="checkbox" checked={st.config.radio === 'anfitriao'} onChange={(e) => s.dispatch({ t: 'config', patch: { radio: e.currentTarget.checked ? 'anfitriao' : 'todos' } })} />Só eu controlo a fila (todos podem pedir)</label>}
    </div>
  );
}

function Speaker() {
  const v = settings.value, real = realSpeaker.value;
  return (
    <div class="speaker">
      <label class="check"><input type="checkbox" checked={v.radioOn} onChange={(e) => setRadioOn(e.currentTarget.checked)} />Ouvir a rádio</label>
      <label class="check"><input type="checkbox" checked={v.speaker} onChange={(e) => { saveSettings({ speaker: e.currentTarget.checked }); if (!e.currentTarget.checked && real !== 'off') stopRealSpeaker(); }} />Efeito de caixa de som</label>
      {v.speaker && v.radioOn && canCapture && (
        <div class="real">
          {real === 'off' && <><p class="hint">Quer o som passando mesmo pela caixa, com eco do salão? O vídeo vai para uma janelinha e o jogo capta o áudio dela.</p><button onClick={() => { if (!openSpeakerWindow()) toast('O navegador bloqueou a janela. Libere pop-ups para este site.', 'foul'); }}>Usar caixa de som real</button></>}
          {real === 'window' && <><p class="hint">Agora escolha a guia <b>Caçapa Rádio</b> e deixe marcado o compartilhamento de áudio.</p><button class="primary" onClick={async () => { const e = await captureSpeaker(); if (e) toast(e, 'foul', 6000); }}>Ligar na caixa</button><button onClick={stopRealSpeaker}>Cancelar</button></>}
          {real === 'on' && <><p class="hint">Caixa de som real ligada.</p><button onClick={stopRealSpeaker}>Desligar</button></>}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- ajustes */

function SettingsDialog({ s, onClose }: { s: Session; onClose: () => void }) {
  const v = settings.value;
  const before = useRef(JSON.stringify(profile.value));
  const done = () => {
    if (JSON.stringify(profile.value) !== before.current) { before.current = JSON.stringify(profile.value); if (profile.value.nick.trim()) s.updateProfile(); }
  };
  return (
    <Dialog title="Ajustes" onClose={() => { done(); onClose(); }}>
      <ProfileForm onChange={done} />
      <h3>Som</h3>
      <label class="slider">Bolas e avisos<input type="range" min={0} max={1} step={0.01} value={v.sfx} onInput={(e) => saveSettings({ sfx: Number(e.currentTarget.value) })} /></label>
      <label class="slider">Rádio<input type="range" min={0} max={1} step={0.01} value={v.music} onInput={(e) => saveSettings({ music: Number(e.currentTarget.value) })} /></label>
      <Speaker />
      <h3>Mesa</h3>
      <dl class="opts">
        <dt>Cor do pano</dt><dd><Pick<Settings['cloth']> label="Pano" value={v.cloth} options={[['verde', 'Verde'], ['azul', 'Azul'], ['vinho', 'Vinho']]} onPick={(cloth) => saveSettings({ cloth })} /></dd>
        <dt>Câmera na tacada</dt><dd><Pick<Settings['shotCam']> label="Câmera" value={v.shotCam} options={[['segue', 'Abre'], ['topo', 'De cima'], ['fica', 'Parada']]} onPick={(shotCam) => saveSettings({ shotCam })} /></dd>
        <dt>Qualidade</dt><dd><Pick<Settings['quality']> label="Qualidade" value={v.quality} options={[['auto', 'Auto'], ['baixa', 'Baixa'], ['media', 'Média'], ['alta', 'Alta']]} onPick={(quality) => saveSettings({ quality })} /></dd>
      </dl>
      <label class="slider">Sensibilidade da mira<input type="range" min={0.3} max={2} step={0.05} value={v.sensitivity} onInput={(e) => saveSettings({ sensitivity: Number(e.currentTarget.value) })} /></label>
      <label class="check"><input type="checkbox" checked={v.hints} onChange={(e) => saveSettings({ hints: e.currentTarget.checked })} />Mostrar dicas</label>
    </Dialog>
  );
}
