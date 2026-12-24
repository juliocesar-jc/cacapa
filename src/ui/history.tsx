/** Histórico deste aparelho: números, placar com cada um, conquistas e últimas partidas. */
import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { sfx } from '../audio/sfx';
import type { Controller } from '../game/controller';
import { award, BADGES, clearHistory, history, recordMatch, trickBadges, type Badge } from '../room/history';
import type { Session } from '../room/session';
import { Avatar, Dialog, Icon, toast } from './bits';
import { botTag, MODES } from './text';

/** `wait`: deixa a música do fim da partida terminar antes. */
export function cheer(list: Badge[], wait = 700) {
  list.forEach((b, i) => setTimeout(() => { toast(`Conquista: ${b.name}`, 'good', 5200); sfx.ui('star'); }, wait + i * 1700));
}

/** Acompanha a mesa e guarda o que é meu. */
export function useHistory(s: Session, c: Controller) {
  const st = s.state.value, still = !c.view.value?.animating, shot = c.reel.value[0];
  useEffect(() => { if (st?.phase === 'result' && still) cheer(recordMatch(st, s.id), 3000); }, [st?.phase, st?.match?.id, still]);
  useEffect(() => { if (shot?.ok && shot.by === s.id) cheer(award(trickBadges(shot.trick?.kind))); }, [shot]);
}

const day = (t: number) => new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });

export function HistoryDialog({ onClose }: { onClose: () => void }) {
  const h = history.value, tab = useSignal<'placar' | 'conquistas' | 'partidas'>('placar'), sure = useSignal(false);
  const foes = Object.entries(h.foes).sort((a, b) => Number(!!a[1].bot) - Number(!!b[1].bot) || b[1].at - a[1].at), got = BADGES.filter((b) => h.badges[b.id]).length;
  return (
    <Dialog wide title="Histórico" onClose={onClose}>
      <dl class="totals">
        <div><dt>Vitórias</dt><dd>{h.won}<small> de {h.games}</small></dd></div>
        <div><dt>Maior sequência de bolas</dt><dd>{h.bestRun}</dd></div>
        <div><dt>Vitórias seguidas</dt><dd>{h.bestStreak}</dd></div>
        <div><dt>Bolas mortas</dt><dd>{h.potted}</dd></div>
      </dl>
      <div class="pick" role="tablist" aria-label="Histórico">
        {([['placar', 'Placar'], ['conquistas', `Conquistas ${got}/${BADGES.length}`], ['partidas', 'Partidas']] as const).map(([k, t]) => <button key={k} role="tab" aria-selected={tab.value === k} onClick={() => { tab.value = k; }}>{t}</button>)}
      </div>
      <div class="history" key={tab.value}>
        {tab.value === 'placar' && (foes.length ? (
          <ul class="people">
            {foes.map(([id, f]) => (
              <li key={id}><Avatar nick={f.nick} hue={f.hue} size={36} /><div><strong>{f.nick}</strong><small>{f.bot ? botTag(f.bot) : `Última em ${day(f.at)}`}</small></div><b class={`duel${f.won > f.lost ? ' up' : ''}`} aria-label={`Você ${f.won}, ${f.nick} ${f.lost}`}>{f.won} a {f.lost}</b></li>
            ))}
          </ul>
        ) : <p class="hint">Jogue uma partida e o placar contra cada adversário aparece aqui.</p>)}
        {tab.value === 'conquistas' && <ul class="badges">{BADGES.map((b) => <li key={b.id} class={h.badges[b.id] ? 'got' : ''}><Icon n={h.badges[b.id] ? 'cup' : 'target'} size={22} /><div><strong>{b.name}</strong><small>{b.how}</small></div></li>)}</ul>}
        {tab.value === 'partidas' && (h.log.length ? (
          <ul class="games">
            {h.log.map((g) => <li key={g.id} class={g.won ? 'won' : ''}><b>{g.won ? 'Vitória' : 'Derrota'}</b><div><strong>{g.nick}</strong><small>{MODES[g.mode].name}, {day(g.at)}</small></div><span>{g.wins.join(' a ')}</span></li>)}
          </ul>
        ) : <p class="hint">Suas últimas 40 partidas ficam aqui.</p>)}
      </div>
      <footer class="history-foot">
        <p class="hint">Fica só neste aparelho. Limpar os dados do navegador apaga.</p>
        {h.games + got > 0 && (sure.value
          ? <span class="row"><button class="danger" onClick={() => { clearHistory(); sure.value = false; }}>Apagar tudo</button><button onClick={() => { sure.value = false; }}>Manter</button></span>
          : <button class="link" onClick={() => { sure.value = true; }}>Apagar histórico</button>)}
      </footer>
    </Dialog>
  );
}
