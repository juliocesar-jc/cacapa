/** Música do fim da partida: cada um ouve a sua, só quando as bolas param. */
import { useEffect, useRef } from 'preact/hooks';
import { sfx } from '../audio/sfx';
import { buzz } from '../game/haptics';
import type { Controller } from '../game/controller';
import { endingFor } from '../room/ending';
import type { Session } from '../room/session';

export function useEnding(s: Session, c: Controller) {
  const st = s.state.value, v = c.view.value, saw = useRef('');
  const m = st?.match, still = !!m && !!v && !v.animating && v.match === m.id && v.shotNo === m.shotNo;
  // Só toca para quem viu a partida em andamento: quem chega ou recarrega no placar não ouve nada.
  useEffect(() => {
    if (!st || !m) return;
    if (st.phase === 'playing') { saw.current = m.id; return; }
    if (!still || saw.current !== m.id) return;
    saw.current = '';
    const e = endingFor(st, s.id);
    if (!e) return;
    sfx.ui(e.cue);
    if (e.won) buzz('win');
  }, [st?.phase, m?.id, still]);
}
