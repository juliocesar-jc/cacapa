import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import type { CallMode, Mode, Side } from '../rules';
import type { Session } from '../room/session';
import { cupSize } from '../room/cup';
import { entrants, member, ready, type BotLevel, type Config } from '../room/state';
import { Avatar, Icon, Pick } from './bits';
import { Entrants } from './cup';
import { tip } from './controls';
import { CuePick, TablePick } from './look';
import { GuidePick } from './guidepick';
import { Leave } from './motion';
import { BOTS, botTag, FORMAT_NAMES, MODES, OPTIONS } from './text';

const LEVEL_TIPS: Record<BotLevel, string> = {
  iniciante: 'Erra bastante e deixa bola fácil', boteco: 'Mata as fáceis, sofre nas longas', clube: 'Joga posição e sabe defender', profissional: 'Quase não erra e pune qualquer vacilo',
  baianinho: 'O mais absurdo de todos: tabela, combinada, curva e salto. Homenagem de fã ao bruxo da sinuca',
};

function Seat({ s, k, mate }: { s: Session; k: Side; mate?: boolean }) {
  const st = s.state.value!;
  const m = member(st, (mate ? st.mates : st.seats)[k]), spot = { seat: k, ...(mate ? { mate } : {}) };
  const open = useSignal(false);
  const seated = st.seats.includes(s.id) || st.mates.includes(s.id);
  const can = s.isHost || seated;
  if (open.value && can && (!m || m.bot)) {
    return (
      <div class="seat empty">
        <div class="levels" role="group" aria-label="Nível do bot">
          {(Object.keys(BOTS) as BotLevel[]).map((l) => <button key={l} class={l === 'baianinho' ? 'boss' : ''} aria-pressed={m?.bot === l} onClick={() => { open.value = false; s.dispatch({ t: 'bot', ...spot, level: l }); }} {...tip(LEVEL_TIPS[l])}>{BOTS[l]}</button>)}
          <button class="link" onClick={() => { open.value = false; }}>Voltar</button>
        </div>
      </div>
    );
  }
  if (m) {
    return (
      <div class="seat">
        <Avatar photo={s.photos.value[m.id]} nick={m.nick} hue={m.hue} size={52} off={!m.online} />
        <div><strong>{m.nick}</strong><small>{m.bot ? botTag(m.bot) : m.id === s.id ? 'Você' : m.online ? 'Na mesa' : 'Sem conexão'}</small></div>
        {m.bot && can && <button class="link" onClick={() => { open.value = true; }}>Trocar nível</button>}
        {m.bot && can && <button class="icon" aria-label="Tirar o bot" onClick={() => s.dispatch({ t: 'bot', ...spot, level: null })} {...tip('Tirar o bot e abrir a vaga')}><Icon n="x" size={16} /></button>}
        {m.id === s.id && <button class="icon" aria-label="Levantar da mesa" onClick={() => s.dispatch({ t: 'stand' })} {...tip('Levantar e só assistir')}><Icon n="x" size={16} /></button>}
      </div>
    );
  }
  return (
    <div class="seat empty">
      {(!seated || st.config.format === 'duplas') && <button class={seated ? 'link' : 'primary'} onClick={() => s.dispatch({ t: 'sit', ...spot })}>{seated ? 'Vir para cá' : 'Sentar aqui'}</button>}
      {seated && st.config.format !== 'duplas' && <span class="hint">Vaga aberta</span>}
      {can && <button onClick={() => { open.value = true; }}>Chamar bot</button>}
    </div>
  );
}

/** Uma regra da sala: nome com tooltip, "?" que abre a explicação ali mesmo e as opções. */
function Option({ k, open, wide, children }: { wide?: boolean; k: keyof typeof OPTIONS; open: { value: string }; children: ComponentChildren }) {
  const o = OPTIONS[k], on = open.value === k;
  return (
    <div class={`opt${wide ? ' wide' : ''}`}>
      <div class="opt-name">
        <span {...tip(o.tip)}>{o.name}</span>
        <button type="button" class="icon ask" aria-label={`Explicar: ${o.name}`} aria-expanded={on} onClick={() => { open.value = on ? '' : k; }} {...(on ? {} : tip('Explicar melhor'))}><Icon n="help" size={17} /></button>
      </div>
      {children}
      <Leave>{on && <p class="more">{o.more}</p>}</Leave>
    </div>
  );
}

export function Lobby({ s, onRules, onInvite }: { s: Session; onRules: () => void; onInvite: () => void }) {
  const st = s.state.value!;
  const c = st.config;
  const host = s.isHost;
  const open = useSignal('');
  const set = (patch: Partial<Config>) => s.dispatch({ t: 'config', patch });
  const cup = cupSize(c.format) > 0, pairs = c.format === 'duplas';
  const full = ready(st);
  const seated = cup ? entrants(st).includes(s.id) : st.seats.includes(s.id) || st.mates.includes(s.id);
  const free = pairs ? [...st.seats, ...st.mates].filter((q) => !q).length : 1;
  const queued = st.queue.includes(s.id);
  const groups = c.mode === 'bola8' || c.mode === 'parimpar';
  const last = c.mode === 'parimpar' ? '1' : '8';
  const off = !host;
  return (
    <section class="lobby" aria-label="Preparar partida">
      <div class="lobby-body">
        {cup ? <Entrants s={s} /> : (
          <div class={`seats${pairs ? ' pairs' : ''}`}>
            <div class="side"><Seat s={s} k={0} />{pairs && <Seat s={s} k={0} mate />}</div><span class="vs">contra</span><div class="side"><Seat s={s} k={1} />{pairs && <Seat s={s} k={1} mate />}</div>
          </div>
        )}
        <section class="setup">
          <header><h2>{host ? 'Escolha o jogo' : `${member(st, st.host)?.nick ?? 'O anfitrião'} escolhe o jogo`}</h2></header>
          <div class="modes" role="radiogroup" aria-label="Jogo">
            {(Object.keys(MODES) as Mode[]).map((m) => (
              <button key={m} role="radio" aria-checked={c.mode === m} disabled={off} onClick={() => set({ mode: m })}><strong>{MODES[m].name}</strong><small>{MODES[m].line}</small></button>
            ))}
          </div>
          <button class="link howto" onClick={onRules}><Icon n="book" size={16} />Como se joga {MODES[c.mode].name.toLowerCase()}</button>
          <div class="opts">
            <Option k="format" open={open} wide><Pick label="Formato" disabled={off} value={c.format} options={FORMAT_NAMES} onPick={(v) => set({ format: v })} /></Option>
            <Option k="guide" open={open} wide><GuidePick value={c.guide} disabled={off} onPick={(v) => set({ guide: v })} /></Option>
            <Option k="clock" open={open}><Pick label="Tempo por tacada" disabled={off} value={c.clock} options={[[0, 'Livre'], [30, '30 s'], [45, '45 s'], [60, '60 s'], [90, '90 s']]} onPick={(v) => set({ clock: v })} /></Option>
            <Option k="raceTo" open={open}><Pick label="Partidas para vencer" disabled={off} value={c.raceTo} options={[[1, '1'], [2, '2'], [3, '3'], [5, '5'], [7, '7']]} onPick={(v) => set({ raceTo: v })} /></Option>
            {groups && <Option k="call" open={open}><Pick<CallMode> label="Cantar caçapa" disabled={off} value={c.call} options={[['livre', 'Não', 'Vale onde cair'], ['final', `Só na ${last}`, `Aponte a caçapa só na bola ${last}`], ['todas', 'Sempre', 'Aponte a caçapa em toda tacada']]} onPick={(v) => set({ call: v })} /></Option>}
            {c.raceTo > 1 && <Option k="breakRule" open={open}><Pick label="Próxima saída" disabled={off} value={c.breakRule} options={[['alternate', 'Alternada', 'Cada um sai uma vez'], ['winner', 'Do vencedor', 'Quem ganhou sai de novo']]} onPick={(v) => set({ breakRule: v })} /></Option>}
          </div>
        </section>
        <section class="setup looks"><CuePick onPick={() => s.updateProfile()} /><TablePick s={s} /></section>
      </div>
      <footer>
        {seated || host ? <button class={full ? 'primary' : ''} disabled={!full} onClick={() => s.dispatch({ t: 'start' })}>{full ? (cup ? 'Sortear a chave e começar' : 'Começar') : free > 1 ? `Faltam ${free} jogadores` : 'Falta um jogador'}</button>
          : <><p>Você está assistindo. {cup ? 'Entre no campeonato para jogar.' : full ? 'Entre na fila para jogar contra quem vencer.' : 'Há uma vaga na mesa.'}</p>{full && !cup && <button class={queued ? '' : 'primary'} onClick={() => s.dispatch({ t: 'queue', on: !queued })}>{queued ? 'Sair da fila' : 'Entrar na fila'}</button>}</>}
        <button class={full ? '' : 'primary'} onClick={onInvite}><Icon n="qr" /> Convidar</button>
      </footer>
    </section>
  );
}
