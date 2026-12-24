import { signal, useSignal, type Signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { Controller } from '../game/controller';
import { finalBall, lowest, needsPocket, onFinal, remaining, type GameState, type Side } from '../rules';
import type { Session } from '../room/session';
import { talking } from '../net/voice';
import { autoLevel, AUTO_WO, CLAIM_AFTER, member, nextUp, teamOf, wonBy } from '../room/state';
import { champion, nextGame, roundName } from '../room/cup';
import { settings } from '../room/profile';
import { Avatar, Ball, clock, Icon, useTick } from './bits';
import { Bracket } from './cup';
import { tip } from './controls';
import { compact } from './menu';
import { Leave, Num, useLeaving } from './motion';
import { FineAim, PowerBar, SpinControl } from './shot';
import { aimText, botTag, DECISIONS, groupName, handText, lastShotText, objective, optionText, REASONS } from './text';

const nickOf = (s: Session, id?: string) => member(s.state.value!, id ?? null)?.nick ?? 'Jogador';

/** Silenciados só para mim, nesta aba. */
export const muted = signal<ReadonlySet<string>>(new Set());

const secs = (ms: number) => (ms > 0 ? `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0).replace('.', ',')} s` : 'sem dados');

/** Ficha do jogador: abre embaixo do próprio cartão, sem parar o jogo. */
function PlayerInfo({ s, c, k }: { s: Session; c: Controller; k: Side }) {
  const v = c.view.value!, st = s.state.value!, id = v.players[k], m = member(st, id);
  const x = st.match?.stats[k];
  const link = s.links.value[id];
  const quiet = muted.value.has(id);
  const level = autoLevel(m);
  const net = !m ? 'Saiu da sala' : m.bot ? botTag(m.bot) : id === s.id ? 'Você' : !m.online ? (level ? 'Caiu, o bot está jogando' : 'Sem conexão') : !link ? 'Conectando' : link.direct ? `Conexão direta${link.rtt ? `, ${Math.round(link.rtt)} ms` : ''}` : 'Conexão pela reserva, mais lenta';
  const mate = st.match?.teams?.[k].map((q) => member(st, q)).find((q) => q && q.id !== id);
  return (
    <section class={`ficha p${k}${useLeaving() ? ' leaving' : ''}`} id={`ficha-${k}`} aria-label={`Sobre ${m?.nick ?? 'o jogador'}`}>
      <p class="info-net">{link && m?.online && <i class={`net ${link.direct ? 'ok' : 'relay'}`} />}{net}{id === st.host ? ', abriu a mesa' : ''}</p>
      {mate && <p class="info-net">Joga em dupla com {mate.id === s.id ? 'você' : mate.nick}. Os números são dos dois.</p>}
      {x && (
        <dl class="stats">
          <div><dt>Encaçapadas</dt><dd>{x.potted}</dd></div>
          <div><dt>Maior sequência</dt><dd>{x.best}</dd></div>
          <div><dt>Faltas</dt><dd>{x.fouls}</dd></div>
          <div><dt>Tempo médio</dt><dd>{secs(x.shots ? x.time / x.shots : 0)}</dd></div>
          <div><dt>Vitórias na mesa</dt><dd>{m?.won ?? 0} de {m?.played ?? 0}</dd></div>
        </dl>
      )}
      {id !== s.id && m && <button class="link" onClick={() => { const n = new Set(muted.value); if (quiet) n.delete(id); else n.add(id); muted.value = n; }}><Icon n={quiet ? 'sound' : 'mute'} size={16} />{quiet ? 'Voltar a ver e ouvir' : 'Silenciar conversa e voz'}</button>}
    </section>
  );
}

function Plate({ s, c, k, open }: { s: Session; c: Controller; k: Side; open: Signal<Side | null> }) {
  const v = c.view.value!, st = s.state.value!, g = v.game;
  const id = v.players[k], m = member(st, id);
  const on = g.phase !== 'over' && (g.pending ? g.pending.who === k : g.turn === k);
  const down = c.down.value;
  const grp = g.groups[k];
  const f = finalBall(g.mode);
  const balls = grp ? [...remaining(g, grp).sort((a, b) => a - b)] : [];
  const link = s.links.value[id];
  const mate = st.match?.teams?.[k].map((q) => member(st, q)).find((q) => q && q.id !== id);
  const shown = open.value === k;
  return (
    <button class={`plate p${k}${on ? ' on' : ''}`} aria-expanded={shown} aria-controls={`ficha-${k}`} onClick={() => { open.value = shown ? null : k; }} {...(shown ? {} : tip('Ver detalhes do jogador'))}>
      <span class={`face-wrap${talking.value.has(id) ? ' talking' : ''}`}><Avatar photo={s.photos.value[id]} nick={m?.nick ?? '?'} hue={m?.hue ?? 0} size={42} off={m ? !m.online : true} />{mate && <span class="mate"><Avatar photo={s.photos.value[mate.id]} nick={mate.nick} hue={mate.hue} size={20} off={!mate.online} /></span>}{link && id !== s.id && <i class={`net ${link.direct ? 'ok' : 'relay'}`} />}</span>
      <span class="who">
        <strong>{m?.nick ?? 'Saiu'}{id === s.id && <em> (você)</em>}</strong>
        <span class="balls">
          {autoLevel(m) && !m?.bot ? <span class="sub">bot jogando</span>
            : g.mode === 'brasileira' ? <span class="note">{on && g.run > 0 ? `Tacada de ${g.run}` : g.fouls[k] > 0 ? 'Vem de falta' : '\u00a0'}</span>
              : g.mode === 'bola9' ? <span class="note">{g.fouls[k] ? `${g.fouls[k]} ${g.fouls[k] === 1 ? 'falta' : 'faltas seguidas'}` : '\u00a0'}</span>
                : grp ? <>{balls.map((b) => <Ball key={b} id={b} mode={g.mode} hit={down.includes(b)} />)}{onFinal(g, k) && <Ball id={f} mode={g.mode} hit={down.includes(f)} />}<span class="sr">{groupName(g.mode, grp)}</span></>
                  : <span class="note">Mesa aberta</span>}
        </span>
      </span>
      {g.mode === 'brasileira' && <Num class="points" value={g.score[k]} />}
      <span class="more-mark"><Icon n="down" size={14} /></span>
    </button>
  );
}

function ShotClock({ s, c }: { s: Session; c: Controller }) {
  useTick(200);
  const st = s.state.value!, m = st.match;
  const v = c.view.value!;
  if (!m?.deadline || st.phase !== 'playing' || v.animating) return <div class="clock" />;
  const left = (m.pausedAt ?? s.now(), m.deadline - (m.pausedAt ?? s.now()));
  const total = Math.max(1, st.config.clock * 1000);
  const f = Math.max(0, Math.min(1, left / total));
  return <div class={`clock${left < 10000 ? ' low' : ''}`} role="timer" aria-label={`${Math.ceil(left / 1000)} segundos`}><span style={{ transform: `scaleX(${f})` }} /><b>{Math.max(0, Math.ceil(left / 1000))}</b></div>;
}

export function Scoreboard({ s, c }: { s: Session; c: Controller }) {
  const v = c.view.value!, st = s.state.value!, m = st.match;
  const g = v.game;
  const race = st.config.raceTo;
  const open = useSignal<Side | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open.value === null) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) open.value = null; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = null; };
    document.addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); removeEventListener('keydown', esc); };
  }, [open.value]);
  return (
    <header class="score" ref={box}>
      <Plate s={s} c={c} k={0} open={open} />
      <div class="mid">
        {st.cup && race === 1 ? <small class="bare">{roundName(st.cup, nextGame(st.cup)?.round ?? st.cup.rounds.length - 2)}</small> : race > 1 && m ? <><Num value={m.wins[0]} /><small>até {race}</small><Num value={m.wins[1]} /></>
          : g.mode === 'bola9' || g.mode === 'brasileira' ? <div class="vez"><small>{g.mode === 'bola9' ? 'menor' : 'da vez'}</small>{lowest(g) < 99 && <Ball id={lowest(g)} mode={g.mode} />}</div>
            : <small class="bare">contra</small>}
      </div>
      <Plate s={s} c={c} k={1} open={open} />
      <ShotClock s={s} c={c} />
      <Leave>{open.value !== null && <PlayerInfo key={open.value} s={s} c={c} k={open.value} />}</Leave>
    </header>
  );
}

/** Uma frase sobre o que aconteceu e outra sobre o que fazer agora. */
export function Status({ s, c }: { s: Session; c: Controller }) {
  const v = c.view.value!, g = v.game, st = s.state.value!;
  const name = (k: Side) => (v.players[k] === s.id ? 'você' : nickOf(s, v.players[k]));
  const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
  if (v.animating || g.phase === 'over' || st.phase !== 'playing') return null;
  const last = lastShotText(g, name);
  const mine = c.mySide === g.turn && c.holding && !g.pending, partner = c.mySide === g.turn && !mine;
  const who = g.pending ? g.pending.who : g.turn;
  const auto = autoLevel(member(st, v.players[who]));
  const text = `${g.turn}${objective(g)}${last?.text ?? ''}`;
  const aim = mine ? aimText(g, c.target.value, c.push.value) : null;
  return (
    <div class="status" aria-live="polite" key={text}>
      {last && <p class={`last ${last.tone}`}>{cap(last.text)}</p>}
      <p class="now">
        {g.pending && !(g.pending.who === c.mySide && c.holding) ? `${cap(name(who))} está decidindo.`
          : mine ? <><b>Sua vez.</b> {objective(g)}{g.inHand && <> {handText(g.inHand)}</>}</>
            : !g.pending ? <><b>Vez de {name(who)}{partner ? ', da sua dupla' : ''}.</b> {auto ? 'O bot está pensando.' : objective(g)}</> : null}
      </p>
      {aim && !aim.ok && <p class="warn">{aim.text}</p>}
      {aim?.ok && g.mode === 'brasileira' && aim.text.includes('castigo') && <p class="warn soft">{aim.text}</p>}
    </div>
  );
}

export function Controls({ s, c }: { s: Session; c: Controller }) {
  const v = c.view.value!, g = v.game, st = s.state.value!;
  const mine = c.myTurn;
  const groups = g.mode === 'bola8' || g.mode === 'parimpar';
  const cams = [['mira', 'aim', 'Mira'], ['topo', 'top', 'De cima'], ['livre', 'orbit', 'Livre']] as const;
  // Tela pequena: um botão só, com a câmera para onde ele leva.
  const next = c.cam.value === 'mira' ? cams[1] : cams[0];
  const m = st.match, side = c.mySide;
  useTick(500, mine && !!m?.deadline);
  const ext = mine && side !== null && m?.deadline && !m.extension[side] && m.deadline - s.now() < 20000;
  const touch = matchMedia('(pointer: coarse)').matches;
  const pocket = c.pocket.value;
  return (
    <>
      <nav class="cams" aria-label="Câmera">
        {compact.value ? <button aria-label={`Câmera: ${next[2].toLowerCase()}`} onClick={() => c.setCam(next[0])}><Icon n={next[1]} size={22} /><span>{next[2]}</span></button> : cams.map(([k, i, t], n) => <button key={k} aria-pressed={c.cam.value === k} aria-label={t} onClick={() => c.setCam(k)} {...tip({ mira: 'Atrás do taco, para executar', topo: 'De cima, para escolher a jogada', livre: 'Gire em volta da mesa' }[k], String(n + 1))}><Icon n={i} /><span>{t}</span></button>)}
      </nav>
      {mine && (
        <>
          <div class="calls">
            {g.canPass && <button onClick={() => s.option('pass')} {...tip(optionText('pass', g).hint)}>Devolver a vez</button>}
            {g.canPush && <button aria-pressed={c.push.value} onClick={() => c.setPush(!c.push.value)} {...tip('Nesta tacada não importa acertar a menor nem tocar tabela. Depois, o adversário joga ou devolve a vez.')}>Push-out</button>}
            {groups && g.call === 'todas' && g.phase === 'play' && <button aria-pressed={c.safety.value} onClick={() => { c.safety.value = !c.safety.value; }} {...tip('Passa a vez mesmo se encaçapar')}>Defesa</button>}
            {needsPocket(g) && !c.safety.value && <span class={`tag${pocket === null ? ' ask-pocket' : ''}`}>{pocket === null ? (touch ? 'Toque na caçapa' : 'Clique na caçapa') : 'Caçapa escolhida'}</span>}
            {g.inHand && c.cam.value === 'topo' && !compact.value && <button onClick={() => c.setCam('mira')}>Mirar daqui</button>}
            {ext && <button onClick={() => s.dispatch({ t: 'extend' })} {...tip('Uma vez por partida')}>+30 s</button>}
          </div>
          {settings.value.hints && side !== null && !c.learned.value && c.cam.value === 'mira' && (m?.stats[side].shots ?? 0) < 3 && <p class="help">{touch ? 'Arraste em qualquer lugar para mirar.' : 'Arraste para mirar. Puxe o taco para baixo e solte.'}</p>}
        </>
      )}
      <Leave>{mine && <FineAim key="fine" c={c} />}</Leave>
      <Leave>{mine && <SpinControl key="spin" c={c} />}</Leave>
      <Leave>{mine && <PowerBar key="power" s={s} c={c} />}</Leave>
    </>
  );
}

export function Decision({ s, c }: { s: Session; c: Controller }) {
  const v = c.view.value!, p = v.game.pending;
  const head = useRef<HTMLHeadingElement>(null);
  const shown = !!p && !v.animating && p.who === c.mySide && c.holding && s.state.value!.phase === 'playing';
  useEffect(() => { if (shown) head.current?.focus({ preventScroll: true }); }, [shown]);
  if (!p || v.animating || p.who !== c.mySide || !c.holding || s.state.value!.phase !== 'playing') return <Leave />;
  return (
    <Leave><section class="card decide" role="alertdialog" aria-label="Sua decisão">
      <h2 ref={head} tabIndex={-1}>{DECISIONS[p.kind]}</h2>
      <div class="choices">{p.options.map((o, i) => { const t = optionText(o, v.game); return <button key={o} class={i === 0 ? 'primary' : ''} onClick={() => s.option(o)}><strong>{t.label}</strong><small>{t.hint}</small></button>; })}</div>
    </section></Leave>
  );
}

/** O outro propôs impasse: pergunta sem tampar a mesa nem agir sozinho. */
export function StalemateAsk({ s, c }: { s: Session; c: Controller }) {
  const st = s.state.value!, m = st.match, side = c.mySide;
  if (!m || side === null || st.phase !== 'playing' || !m.stalemate[side ? 0 : 1] || m.stalemate[side]) return <Leave />;
  return (
    <Leave><section class="card ask-card" role="alertdialog" aria-label="Proposta de impasse">
      <h2>{nickOf(s, m.players[side ? 0 : 1])} propôs impasse</h2>
      <p>Se você aceitar, a mesa é remontada e o progresso desta partida se perde.</p>
      <div class="choices">
        <button class="primary" onClick={() => s.dispatch({ t: 'stalemate', on: false })}>Continuar jogando</button>
        <button onClick={() => s.dispatch({ t: 'stalemate', on: true })}>Aceitar e remontar</button>
      </div>
    </section></Leave>
  );
}

export function Paused({ s, c }: { s: Session; c: Controller }) {
  useTick(500);
  const st = s.state.value!, m = st.match;
  if (!m || m.pausedAt === null || (st.phase !== 'playing' && st.phase !== 'frameEnd')) return <Leave />;
  const away = m.players.map((p) => member(st, p)).filter((q) => q && !q.online && !q.auto);
  if (!away.length) return <Leave />;
  const side = c.mySide;
  const o = away.find((q) => q!.id !== s.id)!;
  const gone = s.now() - (o?.lostAt ?? s.now());
  const wait = CLAIM_AFTER - gone;
  return (
    <Leave><section class="card pause" role="alertdialog" aria-label="Partida pausada">
      <h2>{away.length > 1 ? 'Os dois jogadores caíram' : `${o?.nick} caiu`}</h2>
      <p>O relógio parou e o lugar está guardado: {away.length > 1 ? 'eles têm' : `${o?.nick} tem`} <b>{clock(AUTO_WO - gone)}</b> para voltar.</p>
      {side !== null && (
        <div class="choices">
          <button class="primary" onClick={() => s.dispatch({ t: 'sub', level: 'clube' })}><strong>Bot no lugar</strong><small>Joga até {o?.nick} voltar</small></button>
          <button disabled={wait > 0} onClick={() => s.dispatch({ t: 'claim' })}><strong>Vencer por W.O.</strong><small>{wait > 0 ? `Libera em ${clock(wait)}` : 'Encerra a partida'}</small></button>
        </div>
      )}
    </section></Leave>
  );
}

export function Ending({ s, c }: { s: Session; c: Controller }) {
  const st = s.state.value!, v = c.view.value;
  useTick(500, st.nextAt !== null);
  if (!v || v.animating || (st.phase !== 'result' && st.phase !== 'frameEnd')) return <Leave />;
  const left = st.nextAt === null ? 0 : Math.max(0, Math.ceil((st.nextAt - s.now()) / 1000));
  const g: GameState = v.game;
  if (st.phase === 'frameEnd') {
    const w = g.winner === null ? '' : teamOf(st.match!, g.winner).map((q) => nickOf(s, q)).join(' e ');
    return <Leave><section class="card end" key="frame"><h2>{w} {g.winner !== null && teamOf(st.match!, g.winner).length > 1 ? 'venceram' : 'venceu'} a partida {st.match!.frame}</h2><p>{g.reason ? cap(REASONS[g.reason]) : ''}. Placar: {st.match!.wins.join(' a ')}. Próxima em {left} s.</p></section></Leave>;
  }
  const r = st.result;
  if (!r) return <Leave />;
  const me = s.id;
  const seated = st.seats.includes(me) || st.mates.includes(me);
  const next = nextUp(st);
  const asked = st.rematch.includes(me);
  const queued = st.queue.includes(me);
  const won = wonBy(r, me), pair = (r.winners?.length ?? 0) > 1, top = st.cup && champion(st.cup), game = st.cup && nextGame(st.cup);
  const names = r.winners ? r.winners.map((q) => nickOf(s, q)).join(' e ') : nickOf(s, r.winner ?? undefined);
  const list = (ids: string[]) => ids.map((q) => (q === me ? 'você' : nickOf(s, q))).join(' e ');
  if (st.cup) {
    return (
      <Leave><section class={`card end cup-end${top?.id === me ? ' king' : ''}`}>
        <h2>{top ? (top.id === me ? 'Você é o campeão!' : `${top.nick} é o campeão!`) : won ? 'Você passou de fase!' : `${names} passou`}</h2>
        <Bracket s={s} cup={st.cup} />
        {game && <p class="next">{roundName(st.cup, game.round)}: {st.cup.people[game.a].bot && st.cup.people[game.b].bot ? 'os bots se resolvem e a chave anda' : `${list([st.cup.people[game.a].id])} contra ${list([st.cup.people[game.b].id])}`} em {left} s.</p>}
        {c.reel.value.length > 0 && <button class="link again" onClick={() => c.showFilm(c.reel.value[0].clip)}><Icon n="replay" size={16} />Rever a última jogada</button>}
        {top && (s.isHost ? <div class="choices"><button class="primary" onClick={() => s.dispatch({ t: 'endcup' })}><strong>Voltar à preparação</strong><small>Outro campeonato ou outro jogo</small></button></div> : <p class="hint">{nickOf(s, st.host)} pode abrir outra rodada.</p>)}
      </section></Leave>
    );
  }
  return (
    <Leave><section class={`card end${seated && r.winner && !won ? ' lost' : ''}`}>
      <h2>{!r.winner ? 'Partida encerrada' : won ? (pair ? 'Vocês venceram!' : 'Você venceu!') : `${names} ${pair ? 'venceram' : 'venceu'}`}</h2>
      <p>{cap(REASONS[r.reason as keyof typeof REASONS] ?? '')}{g.mode === 'brasileira' ? `, ${g.score[0]} a ${g.score[1]}` : r.wins[0] + r.wins[1] > 1 ? `, ${r.wins[0]} a ${r.wins[1]}` : ''}.</p>
      {st.match && (
        <table class="sum">
          <thead><tr><th><span class="sr">Número</span></th>{([0, 1] as Side[]).map((k) => <th key={k}>{teamOf(st.match!, k).map((p) => nickOf(s, p)).join(' e ')}</th>)}</tr></thead>
          <tbody>{([['Encaçapadas', 'potted'], ['Maior sequência', 'best'], ['Faltas', 'fouls'], ['Tacadas', 'shots']] as const).map(([t, q]) => <tr key={q}><th>{t}</th>{st.match!.stats.map((x, i) => <td key={i}>{x[q]}</td>)}</tr>)}</tbody>
        </table>
      )}
      {next ? <p class="next">{cap(list(next))} {next.length > 1 ? 'entram' : 'entra'}{r.winner ? ` contra ${won ? (pair ? 'vocês' : 'você') : names}` : ''} em {left} s.</p> : null}
      {c.reel.value.length > 0 && <button class="link again" onClick={() => c.showFilm(c.reel.value[0].clip)}><Icon n="replay" size={16} />Rever a última jogada</button>}
      <div class="choices">
        {seated && !next && <button class="primary" disabled={asked} onClick={() => s.dispatch({ t: 'rematch' })}><strong>{asked ? 'Esperando os outros' : 'Revanche'}</strong><small>Mesmas regras</small></button>}
        {seated && !next && <button onClick={() => s.dispatch({ t: 'stand' })}><strong>Mudar regras</strong><small>Levanta e volta à preparação</small></button>}
        {!seated && <button class={queued ? '' : 'primary'} onClick={() => s.dispatch({ t: 'queue', on: !queued })}><strong>{queued ? 'Sair da fila' : 'Entrar na fila'}</strong><small>{queued ? `Você é o ${st.queue.indexOf(me) + 1}º` : 'Joga contra quem ganhar'}</small></button>}
      </div>
    </section></Leave>
  );
}
const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : '');

/** Mantém a mesa centralizada no espaço que a interface deixa livre. */
export function useInset(c: Controller, drawer: boolean, playing: boolean, lobby: boolean) {
  useEffect(() => {
    const f = () => {
      const w = innerWidth, h = innerHeight, small = w <= 820, tight = compact.value, wide = tight && h <= 520;
      const css = getComputedStyle(document.documentElement), safe = (k: string) => parseFloat(css.getPropertyValue('--safe-' + k)) || 0;
      c.stage.side = playing ? { left: wide ? 68 : 0, right: tight ? 68 : 112 } : { left: 0, right: 0 };
      c.stage.inset = lobby && !small ? { top: 0, bottom: 0, left: 470, right: drawer ? 350 : 0 }
        : tight ? { top: playing ? (wide ? 56 : 74) + safe('t') : 0, bottom: playing ? (wide ? 62 : 84) + safe('b') : 0, left: 8 + safe('l'), right: 8 + safe('r') }
          : { top: playing ? 118 : 0, bottom: playing ? 84 : 0, left: 0, right: drawer ? 350 : 0 };
      // Replay: a barra ocupa a parte de baixo (ou o canto, deitado).
      if (c.film.value) c.stage.inset = wide ? { top: 0, bottom: 0, left: 0, right: 310 } : { top: small ? 64 : 60, bottom: small ? 170 : 110, left: 0, right: 0 };
      // Com o painel de efeito aberto, a branca vai para o espaço que sobra.
      if (c.spinning.value && c.cam.value === 'mira') { if (wide) c.stage.inset.left = 430; else if (tight) c.stage.inset.bottom = 262 + safe('b'); }
    };
    f();
    addEventListener('resize', f);
    return () => removeEventListener('resize', f);
  }, [c, drawer, playing, lobby, compact.value, c.spinning.value, c.cam.value, !!c.film.value]);
}
