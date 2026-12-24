/** A chave do campeonato: na preparação, os inscritos; depois, quem pega quem. */
import { champion, cupSize, nextGame, roundName, type Cup } from '../room/cup';
import type { Session } from '../room/session';
import { entrants, member } from '../room/state';
import { Avatar, Icon } from './bits';

export function Bracket({ s, cup }: { s: Session; cup: Cup }) {
  const now = nextGame(cup), top = champion(cup);
  const slot = (k: number | null, won: boolean | null) => {
    const p = k === null ? null : cup.people[k];
    return <span class={`slot${won === false ? ' out' : ''}${won ? ' won' : ''}${p?.id === s.id ? ' me' : ''}`}>{p ? <><Avatar photo={s.photos.value[p.id]} nick={p.nick} hue={p.hue} size={20} /><b>{p.nick}</b></> : <i>a definir</i>}</span>;
  };
  return (
    <div class={`bracket n${cup.people.length}`}>
      {cup.rounds.slice(0, -1).map((r, round) => (
        <section key={round} aria-label={roundName(cup, round)}>
          <h3>{roundName(cup, round)}</h3>
          <ol>
            {cup.rounds[round + 1].map((w, i) => {
              const a = r[i * 2], b = r[i * 2 + 1], live = !!now && now.round === round && now.index === i;
              return <li key={i} class={live ? 'live' : ''}>{slot(a, w === null ? null : w === a)}{slot(b, w === null ? null : w === b)}</li>;
            })}
          </ol>
        </section>
      ))}
      {top && <p class="champ"><Icon n="cup" size={20} /><b>{top.nick}</b> levou o campeonato</p>}
    </div>
  );
}

export function Entrants({ s }: { s: Session }) {
  const st = s.state.value!, size = cupSize(st.config.format), list = entrants(st), mine = list.includes(s.id) || st.queue.includes(s.id) || st.seats.includes(s.id), wait = st.queue.filter((q) => !list.includes(q) && member(st, q)?.online);
  return (
    <section class="entrants">
      <header><h2>Inscritos</h2><span>{list.length} de {size}</span></header>
      <ul>
        {Array.from({ length: size }, (_, i) => {
          const m = member(st, list[i] ?? null);
          return <li key={m?.id ?? i} class={m ? '' : 'free'}>{m ? <><Avatar photo={s.photos.value[m.id]} nick={m.nick} hue={m.hue} size={28} /><b>{m.nick}</b></> : <span>Bot</span>}</li>;
        })}
      </ul>
      <p class="hint">Vaga sem gente vira bot. A chave é sorteada ao começar, uma partida por vez, e todo mundo assiste.{wait.length ? ` Na espera: ${wait.map((q) => member(st, q)!.nick).join(', ')}.` : ''}</p>
      <button class={mine ? 'link' : 'primary'} onClick={() => { if (mine) { s.dispatch({ t: 'stand' }); s.dispatch({ t: 'queue', on: false }); } else s.dispatch({ t: 'queue', on: true }); }}>{mine ? 'Sair do campeonato' : 'Entrar no campeonato'}</button>
    </section>
  );
}
