import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { Controller } from '../game/controller';
import { finalBall, lowest, maxElevation, needsPocket, onFinal, remaining, type GameState, type Side } from '../rules';
import type { Session } from '../room/session';
import { autoLevel, CLAIM_AFTER, member } from '../room/state';
import { settings } from '../room/profile';
import { Avatar, Ball, clock, Icon, useTick } from './bits';
import { aimText, DECISIONS, groupName, handText, lastShotText, objective, optionText, REASONS } from './text';

const nickOf = (s: Session, id?: string) => member(s.state.value!, id ?? null)?.nick ?? 'Jogador';

function Plate({ s, c, k }: { s: Session; c: Controller; k: Side }) {
  const v = c.view.value!, st = s.state.value!, g = v.game;
  const id = v.players[k], m = member(st, id);
  const on = g.phase !== 'over' && (g.pending ? g.pending.who === k : g.turn === k);
  const down = c.down.value;
  const grp = g.groups[k];
  const f = finalBall(g.mode);
  const balls = grp ? [...remaining(g, grp).sort((a, b) => a - b)] : [];
  const link = s.links.value[id];
  return (
    <div class={`plate p${k}${on ? ' on' : ''}`}>
      <Avatar photo={s.photos.value[id]} nick={m?.nick ?? '?'} hue={m?.hue ?? 0} size={42} off={m ? !m.online : true} />
      <div class="who">
        <strong>{m?.nick ?? 'Saiu'}{id === s.id && <em> (você)</em>}</strong>
        <div class="balls">
          {g.mode === 'brasileira' ? <span class="note">{on && g.run > 0 ? `Tacada de ${g.run}` : g.fouls[k] > 0 ? 'Vem de falta' : ' '}</span>
            : g.mode === 'bola9' ? <span class="note">{g.fouls[k] ? `${g.fouls[k]} ${g.fouls[k] === 1 ? 'falta' : 'faltas seguidas'}` : ' '}</span>
              : grp ? <>{balls.map((b) => <Ball key={b} id={b} mode={g.mode} hit={down.includes(b)} />)}{onFinal(g, k) && <Ball id={f} mode={g.mode} hit={down.includes(f)} />}<span class="sr">{groupName(g.mode, grp)}</span></>
                : <span class="note">Mesa aberta</span>}
        </div>
      </div>
      {g.mode === 'brasileira' && <b class="points" aria-label="pontos">{g.score[k]}</b>}
      {link && id !== s.id && <i class={`net ${link.direct ? 'ok' : 'relay'}`} title={link.direct ? `Conexão direta${link.rtt ? `, ${Math.round(link.rtt)} ms` : ''}` : 'Conexão pelo ponto de encontro (mais lenta)'} />}
      {autoLevel(m) && !m?.bot && <i class="sub">bot jogando</i>}
    </div>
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
  return (
    <header class="score">
      <Plate s={s} c={c} k={0} />
      <div class="mid">
        {race > 1 && m ? <><b>{m.wins[0]}</b><small>até {race}</small><b>{m.wins[1]}</b></>
          : g.mode === 'bola9' || g.mode === 'brasileira' ? <div class="vez"><small>{g.mode === 'bola9' ? 'menor' : 'da vez'}</small>{lowest(g) < 99 && <Ball id={lowest(g)} mode={g.mode} />}</div>
            : <small>contra</small>}
      </div>
      <Plate s={s} c={c} k={1} />
      <ShotClock s={s} c={c} />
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
  const mine = c.mySide === g.turn && !g.pending;
  const who = g.pending ? g.pending.who : g.turn;
  const auto = autoLevel(member(st, v.players[who]));
  const aim = mine ? aimText(g, c.target.value, c.push.value) : null;
  return (
    <div class="status" aria-live="polite">
      {last && <p class={`last ${last.tone}`}>{cap(last.text)}</p>}
      <p class="now">
        {g.pending && g.pending.who !== c.mySide ? `${cap(name(who))} está decidindo.`
          : mine ? <><b>Sua vez.</b> {objective(g)}{g.inHand && <> {handText(g.inHand)}</>}</>
            : !g.pending ? <><b>Vez de {name(who)}.</b> {auto ? 'O bot está pensando.' : objective(g)}</> : null}
      </p>
      {aim && !aim.ok && <p class="warn">{aim.text}</p>}
      {aim?.ok && g.mode === 'brasileira' && aim.text.includes('castigo') && <p class="warn soft">{aim.text}</p>}
    </div>
  );
}

function PowerBar({ s, c }: { s: Session; c: Controller }) {
  const from = useRef<number | null>(null);
  const el = useRef<HTMLDivElement>(null);
  const p = c.power.value;
  const fire = () => { from.current = null; const e = c.shoot(); if (e) s.onError(e); };
  return (
    <div class={`power${from.current !== null || c.charging.value ? ' live' : ''}`}>
      <div
        ref={el} class="track" role="slider" tabIndex={0} aria-label="Força: arraste para baixo e solte" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)} aria-orientation="vertical"
        onPointerDown={(e) => { from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); c.setPower(0); }}
        onPointerMove={(e) => { if (from.current !== null) c.setPower((e.clientY - from.current) / (el.current!.clientHeight * 0.86)); }}
        onPointerUp={() => { if (from.current !== null) fire(); }}
        onPointerCancel={() => { from.current = null; c.setPower(0); }}
      >
        <i style={{ height: `${p * 100}%` }} />
        <span class="stick" style={{ transform: `translateY(${p * 86}%)` }} />
      </div>
      <b>{p > 0 ? `${Math.round(p * 100)}%` : 'Força'}</b>
    </div>
  );
}

function SpinPad({ c }: { c: Controller }) {
  const t = c.tip.value;
  const held = useRef(false);
  const move = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    c.setTip(((e.clientX - r.left) / r.width - 0.5) * 2 * 0.62, -((e.clientY - r.top) / r.height - 0.5) * 2 * 0.62);
  };
  const el = c.elevation, max = maxElevation(c.view.value!.game.mode);
  const deg = (x: number) => Math.round((x * 180) / Math.PI);
  return (
    <div class="spin">
      <div class="pad" title="Onde o taco toca a branca. Duplo clique centraliza." role="group" aria-label="Efeito" onPointerDown={(e) => { held.current = true; e.currentTarget.setPointerCapture(e.pointerId); move(e); }} onPointerMove={(e) => { if (held.current) move(e); }} onPointerUp={() => { held.current = false; }} onPointerCancel={() => { held.current = false; }} onDblClick={() => c.setTip(0, 0)}>
        <i class="lim" /><i class="dot" style={{ left: `${50 + (t.a / 0.62) * 50}%`, top: `${50 - (t.b / 0.62) * 50}%` }} />
      </div>
      <label>Taco {deg(el)}°<input type="range" min={0} max={max} step={0.01} value={el} aria-label="Elevação do taco" onInput={(e) => c.setElev(Number(e.currentTarget.value))} /></label>
    </div>
  );
}

/** Régua para ajuste fino: arraste longo, giro mínimo. */
function FineAim({ c }: { c: Controller }) {
  const x = useRef<number | null>(null);
  const pos = useSignal(0);
  return (
    <div class="fine" title="Ajuste fino da mira" role="group" aria-label="Ajuste fino da mira" style={{ backgroundPositionX: `${pos.value}px` }}
      onPointerDown={(e) => { x.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (x.current === null) return; const d = e.clientX - x.current; x.current = e.clientX; pos.value += d; c.rotate(-d * 0.00022); }}
      onPointerUp={() => { x.current = null; }} onPointerCancel={() => { x.current = null; }}><i /></div>
  );
}

export function Controls({ s, c }: { s: Session; c: Controller }) {
  const v = c.view.value!, g = v.game, st = s.state.value!;
  const mine = c.myTurn;
  const groups = g.mode === 'bola8' || g.mode === 'parimpar';
  const cams = [['mira', 'aim', 'Mira'], ['topo', 'top', 'De cima'], ['livre', 'orbit', 'Livre']] as const;
  const m = st.match, side = c.mySide;
  const ext = mine && side !== null && m?.deadline && !m.extension[side];
  return (
    <>
      <nav class="cams" aria-label="Câmera">
        {cams.map(([k, i, t], n) => <button key={k} aria-pressed={c.cam.value === k} title={`${t} (tecla ${n + 1})`} onClick={() => c.setCam(k)}><Icon n={i} /><span>{t}</span></button>)}
      </nav>
      {mine && (
        <>
          <div class="calls">
            {g.canPass && <button onClick={() => s.option('pass')} title={optionText('pass', g).hint}>Devolver a vez</button>}
            {g.canPush && <button aria-pressed={c.push.value} onClick={() => c.setPush(!c.push.value)} title="Suspende bola errada e tabela nesta tacada">Push-out</button>}
            {groups && g.call === 'todas' && g.phase === 'play' && <button aria-pressed={c.safety.value} onClick={() => { c.safety.value = !c.safety.value; }} title="Passa a vez mesmo se encaçapar">Defesa</button>}
            {needsPocket(g) && !c.safety.value && <span class="tag">{c.pocket.value === null ? 'Escolha a caçapa' : `Caçapa: ${c.stage.g.pockets[c.pocket.value].name}`}</span>}
            {g.inHand && c.cam.value === 'topo' && <button onClick={() => c.setCam('mira')}>Mirar daqui</button>}
            {ext && <button onClick={() => s.dispatch({ t: 'extend' })} title="Uma vez por partida">+30 s</button>}
          </div>
          <FineAim c={c} />
          <SpinPad c={c} />
          <PowerBar s={s} c={c} />
          {settings.value.hints && <p class="help">Arraste para mirar. Puxe a força para baixo e solte.</p>}
        </>
      )}
    </>
  );
}

export function Decision({ s, c }: { s: Session; c: Controller }) {
  const v = c.view.value!, p = v.game.pending;
  if (!p || v.animating || p.who !== c.mySide || s.state.value!.phase !== 'playing') return null;
  return (
    <section class="card decide" role="alertdialog" aria-label="Sua decisão">
      <h2>{DECISIONS[p.kind]}</h2>
      <div class="choices">{p.options.map((o, i) => { const t = optionText(o, v.game); return <button key={o} class={i === 0 ? 'primary' : ''} onClick={() => s.option(o)}><strong>{t.label}</strong><small>{t.hint}</small></button>; })}</div>
    </section>
  );
}

export function Paused({ s, c }: { s: Session; c: Controller }) {
  useTick(500);
  const st = s.state.value!, m = st.match;
  if (!m || m.pausedAt === null || (st.phase !== 'playing' && st.phase !== 'frameEnd')) return null;
  const away = m.players.map((p) => member(st, p)).filter((q) => q && !q.online && !q.auto);
  if (!away.length) return null;
  const side = c.mySide;
  const o = away.find((q) => q!.id !== s.id)!;
  const gone = s.now() - (o?.lostAt ?? s.now());
  const wait = CLAIM_AFTER - gone;
  return (
    <section class="card pause" role="alertdialog" aria-label="Partida pausada">
      <h2>{away.length > 1 ? 'Os dois jogadores caíram' : `${o?.nick} caiu`}</h2>
      <p>A partida está pausada e o relógio parou. A mesa espera a volta por até 3 minutos ({clock(gone)}).</p>
      {side !== null && (
        <div class="choices">
          <button class="primary" onClick={() => s.dispatch({ t: 'sub', level: 'clube' })}><strong>Bot no lugar</strong><small>Joga até {o?.nick} voltar</small></button>
          <button disabled={wait > 0} onClick={() => s.dispatch({ t: 'claim' })}><strong>Vencer por W.O.</strong><small>{wait > 0 ? `Libera em ${clock(wait)}` : 'Encerra a partida'}</small></button>
        </div>
      )}
    </section>
  );
}

export function Ending({ s, c }: { s: Session; c: Controller }) {
  const st = s.state.value!, v = c.view.value;
  useTick(500, st.nextAt !== null);
  if (!v || v.animating || (st.phase !== 'result' && st.phase !== 'frameEnd')) return null;
  const left = st.nextAt === null ? 0 : Math.max(0, Math.ceil((st.nextAt - s.now()) / 1000));
  const g: GameState = v.game;
  if (st.phase === 'frameEnd') {
    const w = g.winner === null ? '' : nickOf(s, v.players[g.winner]);
    return <section class="card end"><h2>{w} venceu a partida {st.match!.frame}</h2><p>{g.reason ? cap(REASONS[g.reason]) : ''}. Placar: {st.match!.wins.join(' a ')}. Próxima em {left} s.</p></section>;
  }
  const r = st.result;
  if (!r) return null;
  const me = s.id;
  const seated = st.seats.includes(me);
  const next = st.queue.find((q) => member(st, q)?.online);
  const asked = st.rematch.includes(me);
  const queued = st.queue.includes(me);
  return (
    <section class="card end">
      <h2>{!r.winner ? 'Partida encerrada' : r.winner === me ? 'Você venceu!' : `${nickOf(s, r.winner)} venceu`}</h2>
      <p>{cap(REASONS[r.reason as keyof typeof REASONS] ?? '')}{g.mode === 'brasileira' ? `, ${g.score[0]} a ${g.score[1]}` : r.wins[0] + r.wins[1] > 1 ? `, ${r.wins[0]} a ${r.wins[1]}` : ''}.</p>
      {next ? <p class="next">{next === me ? 'Você entra' : `${nickOf(s, next)} entra`} contra {r.winner === me ? 'você' : nickOf(s, r.winner ?? undefined)} em {left} s.</p> : null}
      <div class="choices">
        {seated && !next && <button class="primary" disabled={asked} onClick={() => s.dispatch({ t: 'rematch' })}><strong>{asked ? 'Esperando o adversário' : 'Revanche'}</strong><small>Mesmas regras</small></button>}
        {seated && !next && <button onClick={() => s.dispatch({ t: 'stand' })}><strong>Levantar</strong><small>Volta para a preparação da mesa</small></button>}
        {!seated && <button class={queued ? '' : 'primary'} onClick={() => s.dispatch({ t: 'queue', on: !queued })}><strong>{queued ? 'Sair da fila' : 'Entrar na fila'}</strong><small>{queued ? `Você é o ${st.queue.indexOf(me) + 1}º` : 'Joga contra quem ganhar'}</small></button>}
      </div>
    </section>
  );
}
const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : '');

/** Mantém a mesa centralizada no espaço que a interface deixa livre. */
export function useInset(c: Controller, drawer: boolean, playing: boolean, lobby: boolean) {
  useEffect(() => {
    const f = () => {
      const w = innerWidth, h = innerHeight, small = w < 820, low = h < 520;
      c.stage.inset = lobby && !small ? { top: 0, bottom: 0, left: 470, right: drawer ? 350 : 0 }
        : { top: playing ? (low ? 62 : 118) : 0, bottom: playing ? (low ? 10 : small ? 150 : 84) : 0, left: low || small ? 8 : 24, right: (drawer && !small ? 350 : 0) + (playing ? (small && !low ? 8 : 112) : 0) };
    };
    f();
    addEventListener('resize', f);
    return () => removeEventListener('resize', f);
  }, [c, drawer, playing, lobby]);
}
