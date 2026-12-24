import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { sfx } from '../audio/sfx';
import type { Controller } from '../game/controller';
import { buzz, canVibrate } from '../game/haptics';
import { replier } from '../ai/talk';
import { attachRadio, detachRadio } from '../radio/player';
import { profile, saveSettings, settings, type Settings } from '../room/profile';
import type { Session } from '../room/session';
import { autoLevel, member, sideOf, teamOf } from '../room/state';
import { exit } from './app';
import { Avatar, Dialog, Icon, Pick, toast, useTick } from './bits';
import { Check, percent, SliderRow, tip } from './controls';
import { HelpDialog } from './help';
import { ProfileForm } from './home';
import { Controls, Decision, Ending, muted, Paused, Scoreboard, StalemateAsk, Status, useInset } from './hud';
import { InviteDialog } from './invite';
import { Lobby } from './lobby';
import { compact, full, leaveFull, Menu, turnScreen, type Item } from './menu';
import { Bracket } from './cup';
import { EmoteButton, Emotes } from './emotes';
import { useEnding } from './ending';
import { HistoryDialog, useHistory } from './history';
import { Leave, useFlip } from './motion';
import { MicButton, VoicePanel } from './voice';
import { RadioDock, RadioPanel, Speaker } from './radio';
import { botTag, MODES, RULES } from './text';

type Tab = 'mesa' | 'chat' | 'radio';
type Modal = 'convite' | 'ajustes' | 'regras' | 'ajuda' | 'sair' | 'desistir' | 'impasse' | 'historico' | null;

export function Room({ s, c }: { s: Session; c: Controller }) {
  const tab = useSignal<Tab | null>(null);
  const modal = useSignal<Modal>(null);
  const seen = useSignal(0);
  const yt = useRef<HTMLDivElement>(null);
  const st = s.state.value;
  const status = s.status.value;
  const playing = !!c.view.value, film = !!c.film.value;
  useInset(c, tab.value !== null, playing, !playing);

  useEffect(() => { attachRadio(yt.current!, s); return () => detachRadio(); }, [s]);
  useEffect(() => { if (status === 'kicked') { exit(true); toast('O anfitrião removeu você da mesa.', 'foul', 7000); } }, [status]);

  const chat = st?.chat ?? [];
  const lastChat = chat.filter((m) => !m.sys).at(-1);
  const unread = tab.value === 'chat' ? 0 : chat.filter((m) => !m.sys && !muted.value.has(m.by) && m.at > seen.value && m.by !== s.id).length;
  useEffect(() => { if (lastChat && lastChat.by !== s.id && !muted.value.has(lastChat.by) && s.now() - lastChat.at < 5000) sfx.ui('msg'); }, [lastChat?.id]);
  useEffect(() => { if (tab.value === 'chat' && lastChat) seen.value = lastChat.at; }, [tab.value, lastChat?.id]);
  useEffect(() => { if (!seen.value && st) seen.value = s.now(); }, [!!st]);

  const board = st ? st.queue.map((q, i) => `${i + 1}. ${member(st, q)?.nick ?? ''}`).join('|') : '';
  useEffect(() => { c.stage.setBoard('Linha de fora', board ? board.split('|') : []); }, [board, c]);

  // "?" abre a ajuda; Esc fecha o painel; depois de um clique, o foco sai do botão para o teclado voltar ao jogo.
  useEffect(() => {
    const typing = (e: Event) => /^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement)?.tagName ?? '');
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && tab.value && !document.querySelector('dialog[open]:not(.leaving)')) tab.value = null;
      if (e.key === '?' && !typing(e) && !document.querySelector('dialog[open]:not(.leaving)')) modal.value = 'ajuda';
    };
    const free = (e: PointerEvent) => { if (e.isPrimary) setTimeout(() => { const a = document.activeElement as HTMLElement | null; if (a?.matches('.room > :not(.drawer, .lobby) :is(button, [role=slider])') && !a.matches(':focus-visible')) a.blur(); }); };
    addEventListener('keydown', key);
    addEventListener('pointerup', free);
    return () => { removeEventListener('keydown', key); removeEventListener('pointerup', free); };
  }, []);
  // Tela pequena: uma decisão ou queda não pode ficar atrás do painel.
  const game = c.view.value?.game;
  const urgent = !!st && st.phase === 'playing' && ((game?.pending && game.pending.who === c.mySide && c.holding) || st.match?.pausedAt != null || (st.match?.stalemate.some(Boolean) && sideOf(st, s.id) !== null));
  const over = !!st && (st.phase === 'result' || st.phase === 'frameEnd');
  useEffect(() => { if ((urgent || over) && compact.value) tab.value = null; }, [!!urgent, over]);

  const open = (t: Tab) => { tab.value = tab.value === t ? null : t; };
  const inMatch = !!st && sideOf(st, s.id) !== null && (st.phase === 'playing' || st.phase === 'frameEnd');
  const mySide = st ? sideOf(st, s.id) : null;
  const rival = st?.match && mySide !== null ? member(st, st.match.players[mySide ? 0 : 1]) : undefined;
  const foes = st?.match && mySide !== null ? teamOf(st.match, mySide ? 0 : 1) : [], rivalBot = foes.length > 0 && foes.every((q) => autoLevel(member(st!, q)));
  const alone = st && s.online.value && s.relays.value === 0 && Object.values(s.links.value).every((l) => !l.direct);

  useHistory(s, c);
  useEnding(s, c);

  const online = st?.members.filter((m) => m.online && !m.bot).length ?? 0;
  const touch = matchMedia('(pointer: coarse)').matches;
  const items: Item[] = [
    ...(st ? [
      ...(playing || compact.value ? [{ id: 'convite', icon: 'qr', name: 'Convidar', hint: 'QR code e link desta mesa', label: true, act: () => { modal.value = 'convite'; } }] : []),
      { id: 'mesa', icon: 'people', name: 'Mesa e fila', hint: 'Quem está na mesa e na fila', count: online, on: tab.value === 'mesa', act: () => open('mesa') },
      { id: 'chat', icon: 'chat', name: 'Conversa', hint: 'Conversa e voz', count: unread, fresh: true, on: tab.value === 'chat', act: () => open('chat') },
      { id: 'radio', icon: 'radio', name: 'Rádio', on: tab.value === 'radio', act: () => open('radio') },
      { id: 'regras', icon: 'book', name: 'Regras', hint: 'Regras deste jogo', act: () => { modal.value = 'regras'; } },
    ] satisfies Item[] : []),
    ...(playing && c.reel.value.length && !c.view.value?.animating ? [{ id: 'rever', icon: 'replay', name: 'Rever jogada', hint: 'Rever a última jogada em câmera lenta', act: () => { const r = c.reel.value[0]; if (r) c.showFilm(r.clip); } }] : []),
    { id: 'ajuda', icon: 'help', name: 'Como jogar', hint: 'Comandos e como jogar', key: '?', act: () => { modal.value = 'ajuda'; } },
    ...(playing ? [{ id: 'livre', icon: 'orbit', name: 'Câmera livre', only: 'small' as const, on: c.cam.value === 'livre', act: () => c.setCam(c.cam.value === 'livre' ? 'topo' : 'livre') }] : []),
    ...(touch ? [{ id: 'girar', icon: 'turn', name: 'Girar a tela', only: 'small' as const, act: () => void turnScreen() }] : []),
    ...(full.value ? [{ id: 'cheia', icon: 'shrink', name: 'Sair da tela cheia', only: 'small' as const, act: leaveFull }] : []),
    { id: 'historico', icon: 'cup', name: 'Histórico', hint: 'Suas vitórias, conquistas e o placar com cada amigo', act: () => { modal.value = 'historico'; } },
    { id: 'ajustes', icon: 'gear', name: 'Ajustes', act: () => { modal.value = 'ajustes'; } },
    { id: 'sair', icon: 'exit', name: 'Sair da mesa', act: () => { if (inMatch) modal.value = 'sair'; else exit(); } },
  ];
  const busy = c.pulling.value || c.charging.value ? ' pulling' : c.aiming.value ? ' aiming' : c.view.value?.animating ? ' rolling' : '';

  return (
    <div class={`room${tab.value ? ' with-drawer' : ''}${busy}${film ? ' filming' : ''}`}>
      {st && playing && (
        <>
          <Scoreboard s={s} c={c} />{!film && <><Status s={s} c={c} /><Controls s={s} c={c} /></>}
          <Decision s={s} c={c} /><StalemateAsk s={s} c={c} /><Paused s={s} c={c} />{!film && <Ending s={s} c={c} />}
        </>
      )}
      {st && !playing && <Lobby s={s} onRules={() => { modal.value = 'regras'; }} onInvite={() => { modal.value = 'convite'; }} />}
      {!st && <Waiting s={s} />}
      {alone && <p class="netbar" role="status">Sem conexão. Tentando voltar para a sala.</p>}

      {st && playing && <><Emotes s={s} c={c} />{!film && <EmoteButton s={s} c={c} />}</>}
      {st && <MicButton s={s} />}
      <Menu items={items} />

      <RadioDock s={s} yt={yt} onOpen={() => open('radio')} open={tab.value === 'radio'} />
      {tab.value !== 'chat' && <Bubbles s={s} />}

      <Leave ms={240}>{st && tab.value && (
        <aside class="drawer" aria-label={tab.value}>
          <div class="tabs" role="tablist">
            {(['mesa', 'chat', 'radio'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab.value === t} onClick={() => { tab.value = t; }}>{{ mesa: 'Mesa', chat: 'Conversa', radio: 'Rádio' }[t]}</button>)}
            <button class="icon" aria-label="Fechar painel" onClick={() => { tab.value = null; }}><Icon n="x" /></button>
          </div>
          {tab.value === 'mesa' && <People s={s} ask={(m) => { modal.value = m; }} />}
          {tab.value === 'chat' && <Chat s={s} />}
          {tab.value === 'radio' && <RadioPanel s={s} />}
        </aside>
      )}</Leave>

      <Leave>
      {modal.value === 'convite' && st && <InviteDialog s={s} onClose={() => { modal.value = null; }} />}
      {modal.value === 'ajustes' && <SettingsDialog s={s} onClose={() => { modal.value = null; }} />}
      {modal.value === 'historico' && <HistoryDialog onClose={() => { modal.value = null; }} />}
      {modal.value === 'regras' && st && (
        <Dialog wide title={`Regras: ${MODES[st.config.mode].name}`} onClose={() => { modal.value = null; }}>
          <ol class="rules">{RULES[st.config.mode].map((r) => <li key={r}>{r}</li>)}</ol>
          <button class="link" onClick={() => { modal.value = 'ajuda'; }}><Icon n="keys" size={16} />Ver os comandos</button>
        </Dialog>
      )}
      {modal.value === 'ajuda' && <HelpDialog onClose={() => { modal.value = null; }} />}
      {modal.value === 'impasse' && st?.match && inMatch && (
        <Dialog title="Remontar a mesa?" onClose={() => { modal.value = null; }}>
          <p>As bolas voltam ao início e <b>o progresso desta partida se perde</b>, para os dois. A mesma pessoa dá a saída.</p>
          <p>{rivalBot ? 'O bot aceita na hora.' : `Só acontece se ${rival?.nick ?? 'o adversário'} aceitar.`} Use quando ninguém consegue avançar sem se prejudicar.</p>
          <div class="choices">
            <button class="primary" autoFocus onClick={() => { modal.value = null; }}><strong>Continuar jogando</strong></button>
            <button class="danger" onClick={() => { modal.value = null; s.dispatch({ t: 'stalemate', on: true }); }}><strong>{rivalBot ? 'Remontar agora' : 'Propor impasse'}</strong></button>
          </div>
        </Dialog>
      )}
      {modal.value === 'desistir' && inMatch && (
        <Dialog title="Desistir da partida?" onClose={() => { modal.value = null; }}>
          <p>{st?.match?.teams ? 'Vale para a dupla inteira: os adversários vencem na hora.' : `${rival?.nick ?? 'O adversário'} vence na hora.`} {st?.cup ? 'Você sai do campeonato, mas continua na sala.' : 'Você continua na sala e pode pedir revanche.'}</p>
          <div class="choices">
            <button class="primary" autoFocus onClick={() => { modal.value = null; }}><strong>Continuar jogando</strong></button>
            <button class="danger" onClick={() => { modal.value = null; s.dispatch({ t: 'concede' }); }}><strong>Desistir</strong></button>
          </div>
        </Dialog>
      )}
      {modal.value === 'sair' && (
        <Dialog title="Sair da mesa?" onClose={() => { modal.value = null; }}>
          <p>A partida está em andamento. {st?.match?.teams ? 'Se você sair, seu parceiro continua sem você.' : st?.cup ? 'Se você sair, está fora do campeonato.' : 'Se você sair, o adversário vence.'} Para só fechar e voltar depois, feche a aba: seu lugar fica guardado por 3 minutos.</p>
          <div class="choices">
            <button class="primary" onClick={() => { modal.value = null; }}><strong>Continuar jogando</strong></button>
            <button onClick={() => { modal.value = null; s.dispatch({ t: 'concede' }); }}><strong>Desistir e ficar</strong><small>Encerra a partida</small></button>
            <button onClick={() => exit()}><strong>Desistir e sair</strong></button>
          </div>
        </Dialog>
      )}
      </Leave>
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

function People({ s, ask }: { s: Session; ask: (m: 'convite' | 'impasse' | 'desistir') => void }) {
  const st = s.state.value!;
  const inQueue = st.queue.includes(s.id), seated = st.seats.includes(s.id) || st.mates.includes(s.id);
  const m = st.match, side = sideOf(st, s.id);
  const queued = useFlip<HTMLOListElement>(st.queue.join());
  const row = (id: string, note: string) => {
    const q = member(st, id);
    if (!q) return null;
    const l = s.links.value[id];
    return (
      <li key={id} data-key={id}>
        <Avatar photo={s.photos.value[id]} nick={q.nick} hue={q.hue} size={34} off={!q.online} />
        <div><strong>{q.nick}{id === s.id && <em> (você)</em>}</strong><small>{q.online ? note : 'Sem conexão'}{id === st.host ? ', anfitrião' : ''}{l && q.online ? (l.direct ? `, direto${l.rtt ? ` ${Math.round(l.rtt)} ms` : ''}` : ', via encontro') : ''}</small></div>
        {s.isHost && id !== s.id && !q.bot && <button class="link" onClick={() => s.kick(id)}>Remover</button>}
      </li>
    );
  };
  const watchers = st.members.filter((q) => !st.seats.includes(q.id) && !st.mates.includes(q.id) && !st.queue.includes(q.id) && !(st.cup && q.bot));
  return (
    <div class="pane">
      <button onClick={() => ask('convite')}><Icon n="qr" />Convidar alguém</button>
      <h3>Na mesa</h3>
      <ul class="people">{[...st.seats, ...st.mates].map((id) => id && row(id, member(st, id)?.bot ? botTag(member(st, id)!.bot!) : 'Jogando'))}</ul>
      {st.cup ? <><h3>Campeonato</h3><Bracket s={s} cup={st.cup} />{s.isHost && st.phase === 'result' && <button onClick={() => s.dispatch({ t: 'endcup' })}>Encerrar o campeonato</button>}</> : <>
      <h3>Linha de fora</h3>
      {st.queue.length ? <ol class="people" ref={queued}>{st.queue.map((id, i) => row(id, i < (st.config.format === 'duplas' ? 2 : 1) ? 'Próximo a jogar' : `${i + 1}º da fila`))}</ol> : <p class="hint">Fila vazia. {st.config.format === 'duplas' ? 'De dois em dois, a fila joga contra os vencedores.' : 'Quem entrar joga contra o vencedor.'}</p>}
      {!seated && <button class={inQueue ? '' : 'primary'} onClick={() => s.dispatch({ t: 'queue', on: !inQueue })}>{inQueue ? 'Sair da fila' : 'Entrar na fila'}</button>}</>}
      {watchers.length > 0 && <><h3>Assistindo</h3><ul class="people">{watchers.map((q) => row(q.id, 'Assistindo'))}</ul></>}
      {m && side !== null && st.phase === 'playing' && (
        <div class="match-actions">
          {m.stalemate[side]
            ? <button onClick={() => s.dispatch({ t: 'stalemate', on: false })}>Retirar proposta de impasse</button>
            : <button onClick={() => ask('impasse')} {...tip('Quando a mesa travou e ninguém avança')}>Propor impasse</button>}
          <button class="danger" onClick={() => ask('desistir')}><Icon n="flag" size={16} />Desistir</button>
        </div>
      )}
      {m && side !== null && m.stalemate[side] && <p class="hint">Esperando resposta à sua proposta de impasse.</p>}
    </div>
  );
}

function Chat({ s }: { s: Session }) {
  useTick(1000);
  const text = useSignal('');
  const end = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const st = s.state.value!, quiet = muted.value;
  const chat = st.chat.filter((m) => !quiet.has(m.by));
  const last = st.chat.at(-1);
  const born = useRef(s.now());
  const typing = last && s.now() - last.at < 4500 ? replier(st, last) : null;
  const hasBot = st.members.some((m) => m.bot);
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) input.current?.focus(); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [last?.id, !!typing]);
  return (
    <div class="pane chat">
      <VoicePanel s={s} />
      <div class="log" aria-live="polite">
        {chat.length === 0 && <p class="hint">{hasBot ? 'Fale com o bot: ele responde, dá dicas e cai em provocação.' : 'Diga oi para a mesa.'}</p>}
        {chat.map((m) => m.sys ? <p key={m.id} class={`sys${m.at > born.current ? ' fresh' : ''}`}>{m.text}</p> : <p key={m.id} class={m.at > born.current ? 'fresh' : ''}><b style={{ color: `hsl(${m.hue} 70% 72%)` }}>{m.nick}</b> {m.text}</p>)}
        {typing && !quiet.has(typing.id) && <p class="sys typing">{typing.nick} está digitando<i /><i /><i /></p>}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (text.value.trim()) s.dispatch({ t: 'chat', text: text.value }); text.value = ''; }}>
        <input ref={input} value={text.value} maxLength={240} placeholder="Mensagem" aria-label="Mensagem" autoComplete="off" onInput={(e) => { text.value = e.currentTarget.value; }} /><button type="submit">Enviar</button>
      </form>
      {hasBot && s.isHost && <Check checked={st.config.botTalk} onChange={(on) => s.dispatch({ t: 'config', patch: { botTalk: on } })}>O bot conversa</Check>}
    </div>
  );
}

function Bubbles({ s }: { s: Session }) {
  useTick(1000);
  const chat = s.state.value?.chat.filter((m) => !m.sys && !muted.value.has(m.by) && s.now() - m.at < 7000).slice(-3) ?? [];
  return <div class="bubbles" aria-hidden="true">{chat.map((m) => <p key={m.id}><b style={{ color: `hsl(${m.hue} 70% 72%)` }}>{m.nick}</b> {m.text}</p>)}</div>;
}

/* ---------------------------------------------------------------- ajustes */

export function SettingsDialog({ s, onClose }: { s: Session; onClose: () => void }) {
  const v = settings.value;
  const before = useRef(JSON.stringify(profile.value));
  const done = () => {
    if (JSON.stringify(profile.value) !== before.current) { before.current = JSON.stringify(profile.value); if (profile.value.nick.trim()) s.updateProfile(); }
  };
  return (
    <Dialog title="Ajustes" onClose={() => { done(); onClose(); }}>
      <ProfileForm onChange={done} />
      <h3>Som</h3>
      <SliderRow label="Volume das bolas e avisos" value={v.sfx} min={0} max={1} step={0.01} format={percent} onInput={(sfx) => saveSettings({ sfx })}>Bolas e avisos</SliderRow>
      <SliderRow label="Volume da rádio" value={v.music} min={0} max={1} step={0.01} format={percent} onInput={(music) => saveSettings({ music })}>Rádio</SliderRow>
      <SliderRow label="Volume da voz" value={v.voice} min={0} max={1} step={0.01} format={percent} onInput={(voice) => saveSettings({ voice })}>Voz dos outros</SliderRow>
      <Speaker />
      <h3>Mesa</h3>
      <dl class="opts">
        <dt>Câmera na tacada</dt><dd><Pick<Settings['shotCam']> label="Câmera" value={v.shotCam} options={[['segue', 'Acompanha', 'Afasta para ver a jogada'], ['topo', 'De cima', 'Vai para a vista de cima'], ['fica', 'Parada', 'Não muda ao tacar']]} onPick={(shotCam) => saveSettings({ shotCam })} /></dd>
        <dt>Qualidade</dt><dd><Pick<Settings['quality']> label="Qualidade" value={v.quality} options={[['auto', 'Auto'], ['baixa', 'Baixa'], ['media', 'Média'], ['alta', 'Alta']]} onPick={(quality) => saveSettings({ quality })} /></dd>
      </dl>
      <SliderRow label="Sensibilidade da mira" value={v.sensitivity} min={0.3} max={2} step={0.05} format={percent} onInput={(sensitivity) => saveSettings({ sensitivity })}>Sensibilidade da mira</SliderRow>
      {canVibrate && <Check checked={v.haptics} onChange={(haptics) => { saveSettings({ haptics }); buzz('turn'); }}>Vibrar nos momentos da jogada</Check>}
      <Check checked={v.hints} onChange={(hints) => saveSettings({ hints })}>Mostrar dicas na mesa</Check>
      <h3>Privacidade</h3>
      <Check checked={v.hideIp} onChange={(hideIp) => { saveSettings({ hideIp }); if (s.online.value) toast('Vale a partir da próxima vez que você entrar numa mesa.'); }}>Esconder meu IP dos outros jogadores</Check>
      <p class="hint">A conexão direta é mais rápida, mas revela seu IP a quem está na mesa. Escondido, tudo passa pelos servidores de encontro, cifrado e com mais atraso.</p>
    </Dialog>
  );
}
