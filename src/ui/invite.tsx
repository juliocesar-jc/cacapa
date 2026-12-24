/** Convite: QR code para quem está perto, link para quem está longe. */
import { useSignal } from '@preact/signals';
import { useEffect, useMemo } from 'preact/hooks';
import type { Session } from '../room/session';
import { goOnline, inviteUrl } from './app';
import { Avatar, copyText, Dialog, Icon, toast } from './bits';
import { qrPath } from './qr';

export function Qr({ text, label }: { text: string; label: string }) {
  const { d, size, hole } = useMemo(() => qrPath(text), [text]);
  // Quatro módulos de margem clara: sem ela, muita câmera não reconhece.
  return (
    <svg class="qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={label}>
      <rect x="-4" y="-4" width={size + 8} height={size + 8} rx="3" fill="#fffaf0" />
      <path d={d} fill="#17110d" />
      {[[0, 0], [size - 7, 0], [0, size - 7]].map(([x, y]) => (
        <g key={`${x},${y}`} transform={`translate(${x} ${y})`}>
          <rect x=".5" y=".5" width="6" height="6" rx="1.7" fill="none" stroke="#17110d" />
          <rect x="2" y="2" width="3" height="3" rx=".9" fill="#17110d" />
        </g>
      ))}
      <g transform={`translate(${size / 2} ${size / 2}) scale(${hole - 0.5})`}>
        <circle r="1" fill="#17110d" /><circle r=".56" fill="#fffaf0" />
        <text y=".29" text-anchor="middle" font-size=".82" font-weight="800" fill="#17110d">8</text>
      </g>
    </svg>
  );
}

export function InviteDialog({ s, onClose }: { s: Session; onClose: () => void }) {
  // Contra o bot a mesa é só local: ao convidar, ela passa a existir para os outros.
  useEffect(() => { if (!s.online.value) goOnline(); }, []);
  const copied = useSignal(false);
  const url = inviteUrl(s.code), st = s.state.value;
  const here = st?.members.filter((m) => m.online && !m.bot) ?? [];
  const copy = async () => {
    if (!(await copyText(url))) return toast('O navegador não deixou copiar. Selecione o link acima.', 'foul');
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 2500);
  };
  const share = async () => { try { await navigator.share({ title: 'Caçapa', text: 'Bora uma sinuca?', url }); } catch { /* desistiu de enviar */ } };
  return (
    <Dialog title="Convidar para a mesa" onClose={onClose}>
      <div class="invite-box">
        <Qr text={url} label="QR code com o link desta mesa" />
        <div class="invite-side">
          <div><h3>Do lado</h3><p>Aponte a câmera do outro celular para o código.</p></div>
          <div><h3>De longe</h3><p class="invite-url copyable">{url.replace(/^https?:\/\//, '')}</p></div>
          <button class="primary" onClick={() => void copy()} aria-live="polite"><Icon n={copied.value ? 'check' : 'copy'} />{copied.value ? 'Link copiado' : 'Copiar link'}</button>
          {'share' in navigator && <button onClick={() => void share()}><Icon n="share" />Enviar por outro app</button>}
        </div>
      </div>
      <div class="invite-here" aria-live="polite">
        <span class="faces">{here.slice(0, 6).map((m) => <Avatar key={m.id} photo={s.photos.value[m.id]} nick={m.nick} hue={m.hue} size={28} />)}</span>
        <p>{s.relays.value === 0 && !here.some((m) => m.id !== s.id) ? 'Ligando a mesa à rede.' : here.length < 2 ? 'Quem abrir o link aparece aqui.' : here.length === 2 ? `${here.find((m) => m.id !== s.id)?.nick} está na mesa.` : `${here.length} pessoas na mesa.`}</p>
      </div>
    </Dialog>
  );
}
