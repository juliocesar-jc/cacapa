import { useSignal } from '@preact/signals';
import type { Side } from '../rules';
import type { Session } from '../room/session';
import { member, type BotLevel, type Config, type Guide } from '../room/state';
import type { CallMode, Mode } from '../rules';
import { goOnline, inviteUrl } from './app';
import { Avatar, copyText, Icon, Pick, toast } from './bits';
import { BOTS, MODES } from './text';

export async function invite(s: Session) {
  if (!s.online.value) goOnline();
  const url = inviteUrl(s.code);
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Caçapa', text: 'Bora uma sinuca?', url }); return; } catch { /* cancelou: copia */ }
  }
  toast((await copyText(url)) ? 'Link copiado. Mande para o seu amigo.' : url, 'good');
}

function Seat({ s, k }: { s: Session; k: Side }) {
  const st = s.state.value!;
  const m = member(st, st.seats[k]);
  const open = useSignal(false);
  const seated = st.seats.includes(s.id);
  const can = s.isHost || seated;
  if (m) {
    return (
      <div class="seat">
        <Avatar photo={s.photos.value[m.id]} nick={m.nick} hue={m.hue} size={52} off={!m.online} />
        <div><strong>{m.nick}</strong><small>{m.bot ? `Bot ${BOTS[m.bot].toLowerCase()}` : m.id === s.id ? 'Você' : m.online ? 'Pronto' : 'Sem conexão'}</small></div>
        {m.bot && can && <button class="icon" aria-label="Tirar bot" onClick={() => s.dispatch({ t: 'bot', seat: k, level: null })}><Icon n="x" size={16} /></button>}
        {m.id === s.id && <button class="icon" aria-label="Levantar da mesa" title="Só assistir" onClick={() => s.dispatch({ t: 'stand' })}><Icon n="x" size={16} /></button>}
      </div>
    );
  }
  return (
    <div class="seat empty">
      {open.value ? (
        <div class="levels">
          {(Object.keys(BOTS) as BotLevel[]).map((l) => <button key={l} onClick={() => { open.value = false; s.dispatch({ t: 'bot', seat: k, level: l }); }}>{BOTS[l]}</button>)}
        </div>
      ) : (
        <>
          {!seated && <button class="primary" onClick={() => s.dispatch({ t: 'sit', seat: k })}>Sentar aqui</button>}
          {can && <button onClick={() => { open.value = true; }}>Chamar bot</button>}
          {seated && <button onClick={() => void invite(s)}>Convidar amigo</button>}
        </>
      )}
    </div>
  );
}

export function Lobby({ s }: { s: Session }) {
  const st = s.state.value!;
  const c = st.config;
  const host = s.isHost;
  const set = (patch: Partial<Config>) => s.dispatch({ t: 'config', patch });
  const full = st.seats[0] && st.seats[1];
  const seated = st.seats.includes(s.id);
  const groups = c.mode === 'bola8' || c.mode === 'parimpar';
  const last = c.mode === 'parimpar' ? '1' : '8';
  return (
    <section class="lobby" aria-label="Preparar partida">
      <div class="seats"><Seat s={s} k={0} /><span class="vs">contra</span><Seat s={s} k={1} /></div>
      <fieldset disabled={!host}>
        <legend>{host ? 'Escolha o jogo' : `${member(st, st.host)?.nick ?? 'O anfitrião'} escolhe o jogo`}</legend>
        <div class="modes" role="radiogroup" aria-label="Jogo">
          {(Object.keys(MODES) as Mode[]).map((m) => (
            <button key={m} role="radio" aria-checked={c.mode === m} onClick={() => set({ mode: m })}><strong>{MODES[m].name}</strong><small>{MODES[m].line}</small></button>
          ))}
        </div>
        <dl class="opts">
          <dt>Vence quem fizer</dt><dd><Pick label="Partidas" value={c.raceTo} options={[[1, '1'], [2, '2'], [3, '3'], [5, '5'], [7, '7']]} onPick={(v) => set({ raceTo: v })} /></dd>
          <dt>Tempo por tacada</dt><dd><Pick label="Tempo" value={c.clock} options={[[0, 'Livre'], [30, '30 s'], [45, '45 s'], [60, '60 s'], [90, '90 s']]} onPick={(v) => set({ clock: v })} /></dd>
          <dt>Linha de mira</dt><dd><Pick<Guide> label="Mira" value={c.guide} options={[['completa', 'Completa'], ['parcial', 'Parcial'], ['desligada', 'Desligada']]} onPick={(v) => set({ guide: v })} /></dd>
          {groups && <><dt>Cantar caçapa</dt><dd><Pick<CallMode> label="Cantar" value={c.call} options={[['livre', 'Não'], ['final', `Só na ${last}`], ['todas', 'Sempre']]} onPick={(v) => set({ call: v })} /></dd></>}
          {c.raceTo > 1 && <><dt>Próxima saída</dt><dd><Pick label="Saída" value={c.breakRule} options={[['alternate', 'Alternada'], ['winner', 'Do vencedor']]} onPick={(v) => set({ breakRule: v })} /></dd></>}
        </dl>
      </fieldset>
      <footer>
        {(seated || host) ? <button class="primary big" disabled={!full} onClick={() => s.dispatch({ t: 'start' })}>{full ? 'Começar' : 'Falta um jogador'}</button> : <p>Você está assistindo. A partida começa quando os jogadores quiserem.</p>}
        <button onClick={() => void invite(s)}><Icon n="link" /> Copiar convite</button>
      </footer>
    </section>
  );
}
