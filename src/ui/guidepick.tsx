/** Escolha das linhas de mira: cada modo com a foto da mesma tacada e uma frase. */
import type { Guide } from '../room/state';
import { useArrows } from './bits';
import completa from './miras/completa.webp';
import desligada from './miras/desligada.webp';
import parcial from './miras/parcial.webp';
import { GUIDES, OPTIONS } from './text';

const PHOTO: Record<Guide, string> = { completa, parcial, desligada };

export function GuidePick({ value, onPick, disabled }: { value: Guide; onPick: (v: Guide) => void; disabled?: boolean }) {
  const keys = useArrows(GUIDES.map((g) => g.id), value, onPick, disabled);
  return (
    <div class="guides" role="radiogroup" aria-label={OPTIONS.guide.name} {...keys}>
      {GUIDES.map((g) => (
        <button key={g.id} type="button" role="radio" aria-checked={g.id === value} tabIndex={g.id === value ? 0 : -1} disabled={disabled} onClick={() => onPick(g.id)}>
          <img src={PHOTO[g.id]} alt={g.alt} width={480} height={320} decoding="async" draggable={false} />
          <span><strong>{g.name}</strong><small>{g.line}</small></span>
        </button>
      ))}
    </div>
  );
}
