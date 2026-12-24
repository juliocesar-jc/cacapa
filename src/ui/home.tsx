import { useSignal } from '@preact/signals';
import { profile, saveProfile, shrinkPhoto } from '../room/profile';
import { cleanCode } from '../room/session';
import { enter, invited, makeCode, openDrills } from './app';
import { Avatar, Icon, toast } from './bits';
import { HistoryDialog } from './history';
import { InstallLink } from './install';
import { CuePick } from './look';
import { Leave } from './motion';
import { history as past } from '../room/history';
import { tip } from './controls';

export function ProfileForm({ onChange }: { onChange?: () => void }) {
  const p = profile.value;
  const pick = async (e: Event) => {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    try { saveProfile({ avatar: await shrinkPhoto(f) }); onChange?.(); } catch { toast('Não consegui abrir essa imagem. Tente JPG ou PNG.', 'foul'); }
  };
  return (
    <div class="profile">
      <label class="photo" {...tip('Escolher foto')}>
        <Avatar photo={p.avatar} nick={p.nick || '?'} hue={p.hue} size={56} />
        <span class="badge"><Icon n="plus" size={14} /></span>
        <input type="file" accept="image/*" onChange={pick} aria-label="Escolher foto" />
      </label>
      <div class="field">
        <label for="nick">Seu nick</label>
        <input id="nick" value={p.nick} maxLength={18} autoComplete="nickname" placeholder="Como te chamam?" onInput={(e) => saveProfile({ nick: e.currentTarget.value })} onBlur={() => onChange?.()} />
      </div>
      {p.avatar && <button class="link" onClick={() => { saveProfile({ avatar: '' }); onChange?.(); }}>Tirar foto</button>}
    </div>
  );
}

export function Home() {
  const code = useSignal('');
  const need = useSignal(false), hist = useSignal(false);
  const go = (fn: () => void) => () => {
    if (!profile.value.nick.trim()) {
      need.value = true;
      document.getElementById('nick')?.focus();
      return;
    }
    fn();
  };
  const inv = invited.value;
  return (
    <main class="home">
      <h1>Caçapa</h1>
      <p class="lead">{inv ? <>Guardaram seu lugar na mesa <b>{inv}</b>.</> : 'Sinuca de verdade, com os amigos, direto no navegador.'}</p>
      <ProfileForm />
      {need.value && !profile.value.nick.trim() && <p class="error" role="alert">Escreva um nick para entrar.</p>}
      {inv && <CuePick />}
      {inv ? (
        <div class="actions">
          <button class="primary big" onClick={go(() => void enter(inv, { creator: false, online: true }))}>Entrar na mesa</button>
          <button class="ghost" onClick={() => { invited.value = ''; history.replaceState(null, '', '#/'); }}>Ir para o início</button>
        </div>
      ) : (
        <>
          <div class="actions">
            <button class="primary big" onClick={go(() => void enter(makeCode(), { creator: true, online: true }))}>Jogar com amigos</button>
            <button class="big" onClick={go(() => void enter(makeCode(), { creator: true, online: false, bot: 'boteco' }))}>Jogar contra o bot</button>
            <button class="big" onClick={openDrills}>Desafios</button>
          </div>
          <form class="join" onSubmit={(e) => { e.preventDefault(); const c = cleanCode((code.value.split('/m/')[1] ?? code.value)); if (c.length < 4) return toast('Cole o link ou o código da mesa.', 'foul'); go(() => void enter(c, { creator: false, online: true }))(); }}>
            <label for="code">Recebeu um código?</label>
            <div class="row"><input id="code" value={code.value} placeholder="Código ou link da mesa" onInput={(e) => { code.value = e.currentTarget.value; }} /><button type="submit">Entrar</button></div>
          </form>
          <button class="link past" onClick={() => { hist.value = true; }}><Icon n="cup" size={18} />{past.value.games ? `Histórico: ${past.value.won} ${past.value.won === 1 ? 'vitória' : 'vitórias'}` : 'Histórico e conquistas'}</button>
        </>
      )}
      {!inv && <InstallLink />}
      <Leave>{hist.value && <HistoryDialog onClose={() => { hist.value = false; }} />}</Leave>
    </main>
  );
}
