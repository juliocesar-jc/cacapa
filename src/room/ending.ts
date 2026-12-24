/** Qual música cada pessoa ouve quando a partida acaba. */
import type { Cue } from '../audio/music';
import { champion } from './cup';
import { sideOf, wonBy, type RoomState } from './state';

export function endingFor(s: RoomState, id: string): { cue: Cue; won: boolean } | null {
  if (s.phase === 'frameEnd') {
    const k = sideOf(s, id), w = s.match?.game.winner ?? null;
    if (w === null) return null;
    return k === null || k === w ? { cue: 'frame', won: k === w } : { cue: 'lose', won: false };
  }
  const r = s.result;
  if (s.phase !== 'result' || !r?.winner) return null;
  const won = wonBy(r, id), played = won || sideOf(s, id) !== null || r.loser === id;
  if (played && !won) return { cue: 'lose', won };
  return { cue: (s.cup ? champion(s.cup) : s.config.raceTo > 1) ? 'title' : 'win', won };
}
