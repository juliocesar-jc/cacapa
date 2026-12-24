/** Modo desafio: a lista de mesas e a mesa em jogo. */
import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { leftOver, inputOf, openTable, shotOf, stepDrill, type Table } from '../drill/drill';
import { best, bestOf, dailyId, dayOf, streak } from '../drill/progress';
import { DrillSession } from '../drill/session';
import { DAILY, FIXED } from '../drill/tables';
import { makeClip } from '../game/clip';
import type { Controller } from '../game/controller';
import { profile, settings } from '../room/profile';
import { sfx } from '../audio/sfx';
import { Ball, Icon } from './bits';
import { tip } from './controls';
import { shareClip } from './film';
import { HelpDialog } from './help';
import { Controls, useInset } from './hud';
import { Menu, type Item } from './menu';
import { Leave, Num } from './motion';
import { cheer } from './history';
import { award, drillBadges } from '../room/history';
import { SettingsDialog } from './room';
import { lastShotText } from './text';

/** A mesa de hoje, com o dia no nome para as estrelas não se misturarem com as do rodízio passado. */
export const today = (day = dayOf()): Table => ({ ...DAILY[((day % DAILY.length) + DAILY.length) % DAILY.length], id: dailyId(day) });

export function Stars({ n, of = 3, big }: { n: number; of?: number; big?: boolean }) {
  return <span class={`stars${big ? ' big' : ''}`} role="img" aria-label={`${n} de ${of} estrelas`}>{Array.from({ length: of }, (_, i) => <i key={i} class={i < n ? 'on' : ''} style={{ '--i': i }}><Icon n="star" size={big ? 34 : 15} /></i>)}</span>;
}

function DrillList({ now, onPick, onExit }: { now: Table | null; onPick: (t: Table) => void; onExit: () => void }) {
  const day = today(), run = streak(), total = FIXED.reduce((n, t) => n + bestOf(t.id), 0);
  void best.value;
  return (
    <section class="lobby drills" aria-label="Desafios">
      <div class="lobby-body">
        <h2>Desafios</h2>
        <p class="hint">Limpe a mesa: mate as lisas e depois a 8. Errar só gasta tacada. Com falta, as bolas voltam para onde estavam.</p>
        <button class={`drill-day${now?.id === day.id ? ' on' : ''}`} onClick={() => onPick(day)}>
          <Icon n="target" size={26} />
          <span><strong>Mesa do dia: {day.name}</strong><small>{day.hint}{run > 1 ? ` ${run} dias seguidos.` : ''}</small></span>
          <Stars n={bestOf(day.id)} />
        </button>
        <h3>Mesas fixas <small>{total} de {FIXED.length * 3} estrelas</small></h3>
        <ol class="drill-grid">
          {FIXED.map((t, i) => (
            <li key={t.id}><button class={now?.id === t.id ? 'on' : ''} onClick={() => onPick(t)}>
              <b>{i + 1}</b><span><strong>{t.name}</strong><small>{t.par} {t.par > 1 ? 'tacadas' : 'tacada'}</small></span><Stars n={bestOf(t.id)} />
            </button></li>
          ))}
        </ol>
      </div>
      <footer><button onClick={onExit}><Icon n="left" />Voltar ao início</button></footer>
    </section>
  );
}

export function DrillScreen({ c, start, onExit }: { c: Controller; start: DrillSession; onExit: () => void }) {
  const s = start, ses = s.asSession(), t = s.table.value;
  const listing = useSignal(true), modal = useSignal<'ajuda' | 'ajustes' | null>(null);
  const v = c.view.value, moving = !!v?.animating, won = s.won.value, film = !!c.film.value;
  useInset(c, false, !listing.value, listing.value);
  // Escolhendo na lista, a mesa aparece inteira, de cima.
  useEffect(() => { if (listing.value && v) c.setCam('topo', false); }, [listing.value, v?.match]);
  // A solução é uma sequência de tacadas: cada replay termina e chama o próximo.
  const show = useRef<{ g: ReturnType<typeof openTable>; k: number } | null>(null);
  const next = () => {
    const q = show.current, l = q && s.table.value.sol[q.k];
    if (!q || !l) { show.current = null; if (c.film.value) c.closeFilm(); return; }
    const shot = shotOf(l), r = stepDrill(q.g, inputOf(shot));
    if (typeof r === 'string') { show.current = null; c.closeFilm(); return; }
    c.showFilm(makeClip({ mode: 'bola8', cloth: settings.value.cloth, hall: settings.value.hall, cue: 'clube', who: 'Solução', balls: q.g.balls, shot }, r.out.sim));
    q.g = r.next;
    q.k++;
  };
  useEffect(() => { if (c.filmEnded.value && show.current) { const id = setTimeout(next, 700); return () => clearTimeout(id); } }, [c.filmEnded.value]);
  useEffect(() => { if (!film) show.current = null; }, [film]);
  useEffect(() => { if (won && !moving) { sfx.ui('star'); cheer(award(drillBadges(won.stars)), 1500); } }, [!!won && !moving]);

  const load = (n: Table) => { show.current = null; if (c.film.value) c.closeFilm(); s.load(n); };
  const pick = (n: Table) => { load(n); listing.value = false; };
  const solve = () => {
    load(t);
    s.peeked.value = true;
    show.current = { g: openTable(t), k: 0 };
    // Espera a mesa nova assentar antes de mostrar.
    requestAnimationFrame(() => requestAnimationFrame(next));
  };
  if (listing.value) return <div class="room"><DrillList now={t} onPick={pick} onExit={onExit} /></div>;

  const at = FIXED.findIndex((q) => q.id === t.id), after = at >= 0 ? FIXED[at + 1] : null;
  const g = v?.game, left = g ? leftOver(g) : 0, k = s.shots.value;
  const can = s.peeked.value ? 1 : k <= t.par ? 3 : k === t.par + 1 ? 2 : 1;
  const last = g && !moving && !won ? lastShotText(g, () => 'você') : null;
  const items: Item[] = [
    { id: 'lista', icon: 'target', name: 'Desafios', hint: 'Escolher outra mesa', act: () => { listing.value = true; load(t); } },
    { id: 'recomeca', icon: 'replay', name: 'Recomeçar', hint: 'Recomeçar esta mesa', act: () => load(t) },
    { id: 'solucao', icon: 'bulb', name: 'Ver solução', hint: 'Mostra como resolver. A tentativa passa a valer uma estrela', act: solve },
    { id: 'ajuda', icon: 'help', name: 'Como jogar', act: () => { modal.value = 'ajuda'; } },
    { id: 'ajustes', icon: 'gear', name: 'Ajustes', act: () => { modal.value = 'ajustes'; } },
    { id: 'sair', icon: 'exit', name: 'Sair', hint: 'Voltar ao início', act: onExit },
  ];
  const busy = c.pulling.value || c.charging.value ? ' pulling' : c.aiming.value ? ' aiming' : moving ? ' rolling' : '';
  const send = () => { const r = c.reel.value[0]; if (r) void shareClip(r.clip, `resolveu ${t.name}`); };
  return (
    <div class={`room drill${busy}${film ? ' filming' : ''}`}>
      <header class="score drill-top">
        <div><strong>{t.name}</strong><small>{t.hint}</small></div>
        <div class="drill-count"><span><Num value={Math.max(k, 0)} /> de {t.par}</span><Stars n={can} /></div>
      </header>
      {v && !film && !won && (
        <div class="status" key={`${k}${last?.text}`}>
          {last && <p class={`last ${last.tone}`}>{last.tone === 'foul' ? `${last.text} As bolas voltaram, e a tacada conta.` : last.text}</p>}
          {!moving && <p class="now">{left > 1 ? <>Faltam {left}: {g!.balls.filter((b) => b.id > 0 && b.id < 8).map((b) => <Ball key={b.id} id={b.id} mode="bola8" />)} e a <Ball id={8} mode="bola8" /></> : 'Só falta a 8.'}</p>}
        </div>
      )}
      {v && !film && <Controls s={ses} c={c} />}
      <Menu items={items} />
      <Leave>{won && !moving && !film && (
        <section class="card end drill-end">
          <Stars n={won.stars} big />
          <h2>{won.stars === 3 ? 'Mesa perfeita!' : 'Mesa limpa!'}</h2>
          <p>{k} {k > 1 ? 'tacadas' : 'tacada'}{won.stars < 3 ? `, e dá para fazer em ${t.par}` : ''}.{won.record && profile.value.nick ? ' Recorde seu.' : ''}</p>
          <div class="choices">
            {after ? <button class="primary" onClick={() => load(after)}><strong>Próxima: {after.name}</strong></button> : <button class="primary" onClick={() => { listing.value = true; load(t); }}><strong>Ver os desafios</strong></button>}
            <button onClick={() => load(t)}><strong>{won.stars < 3 ? 'Tentar três estrelas' : 'Jogar de novo'}</strong></button>
            <button onClick={send} {...tip('Manda a última tacada por link')}><strong>Mandar o lance</strong></button>
          </div>
        </section>
      )}</Leave>
      <Leave>{modal.value === 'ajuda' ? <HelpDialog onClose={() => { modal.value = null; }} /> : modal.value === 'ajustes' ? <SettingsDialog s={ses} onClose={() => { modal.value = null; }} /> : null}</Leave>
    </div>
  );
}
