/** Aparência: taco de cada um, pano e salão da mesa. Tudo liberado desde o começo. */
import type { Session } from '../room/session';
import type { Config } from '../room/state';
import { profile, saveProfile, saveSettings } from '../room/profile';
import { CLOTH_LIST, CLOTH_NAMES, CLOTHS, CUE_LIST, CUE_NAMES, HALL_LIST, HALL_NAMES, STYLES, type CueStyle } from '../render/look';
import { tip } from './controls';

const rgb = (c: readonly number[]) => `rgb(${c.join(' ')})`;
/** O punho do taco, como fica na mesa. */
function CueArt({ k }: { k: CueStyle }) {
  const s = STYLES[k], v = s.veneers;
  return (
    <svg class="cue-art" viewBox="0 0 120 16" aria-hidden="true" preserveAspectRatio="none">
      <path d="M0 5h50v6H0z" fill="#e6bd80" />
      <path d="M50 4.5h3v7h-3z" fill={s.metal} />
      <path d="M53 4.3h24v7.4H53z" fill={rgb(s.point)} />
      {v.map((c, i) => <path key={c} d={`M77 ${3.9 + i * 0.7}L${55 + i * 4} 8L77 ${12.1 - i * 0.7}z`} fill={c} />)}
      <path d="M77 6L68 8l9 2z" fill={rgb(s.dark)} />
      <path d="M77 3.9h22v8.2H77z" fill={s.wrap} />
      <path d="M79 4v8M82 4v8M85 4v8M88 4v8M91 4v8M94 4v8M97 4v8" stroke={s.fleck} stroke-width=".7" opacity=".6" />
      <path d="M99 3.7h2v8.6h-2zM114 3.5h2v9h-2z" fill={s.metal} />
      <path d="M101 3.6h13v8.8h-13z" fill={rgb(s.dark)} />
      <path d="M116 3.6q4 0 4 4.4t-4 4.4z" fill="#15110e" />
    </svg>
  );
}

export function CuePick({ onPick }: { onPick?: () => void }) {
  const mine = profile.value.cue;
  return (
    <div class="look-row">
      <h3>Seu taco</h3>
      <div class="cues" role="radiogroup" aria-label="Seu taco">
        {CUE_LIST.map((k) => <button key={k} type="button" role="radio" aria-checked={mine === k} onClick={() => { saveProfile({ cue: k }); onPick?.(); }}><CueArt k={k} /><span>{CUE_NAMES[k]}</span></button>)}
      </div>
    </div>
  );
}

export function TablePick({ s }: { s: Session }) {
  const c = s.state.value!.config, off = !s.isHost;
  const set = (patch: Partial<Config>) => { s.dispatch({ t: 'config', patch }); saveSettings(patch as { cloth?: Config['cloth']; hall?: Config['hall'] }); };
  return (
    <>
      <div class="look-row">
        <h3>Salão</h3>
        <div class="halls" role="radiogroup" aria-label="Salão">
          {HALL_LIST.map((h) => <button key={h} type="button" role="radio" class={`hall ${h}`} aria-checked={c.hall === h} disabled={off} onClick={() => set({ hall: h })} {...tip(HALL_NAMES[h][1])}><span>{HALL_NAMES[h][0]}</span></button>)}
        </div>
      </div>
      <div class="look-row">
        <h3>Pano</h3>
        <div class="cloths" role="radiogroup" aria-label="Cor do pano">
          {CLOTH_LIST.map((k) => <button key={k} type="button" role="radio" aria-checked={c.cloth === k} aria-label={CLOTH_NAMES[k]} disabled={off} style={{ '--c': CLOTHS[k] }} onClick={() => set({ cloth: k })} {...tip(CLOTH_NAMES[k])} />)}
        </div>
      </div>
    </>
  );
}
