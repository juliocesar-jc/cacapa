import { signal, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { setSfxVolume, unlock } from '../audio/sfx';
import { Controller } from '../game/controller';
import { radioLevel, radioPosition, radioStatus, attachRadio, detachRadio, radioGesture } from '../radio/player';
import { identity, profile, settings } from '../room/profile';
import type { BotLevel } from '../room/state';
import { cleanCode, makeCode, Session } from '../room/session';
import { Home } from './home';
import { DrillScreen } from './drill';
import { FilmLayer, FilmScreen, readClip } from './film';
import { DrillSession } from '../drill/session';
import type { Clip } from '../game/clip';
import { today } from './drill';
import { Room } from './room';
import { toast, toasts } from './bits';
import { TipLayer } from './controls';

export const session = signal<Session | null>(null);
export const ctrl = signal<Controller | null>(null);
export const invited = signal<string>(readCode());
/** Desafio aberto. */
export const drill = signal<DrillSession | null>(null);
/** Lance aberto por link. */
export const clip = signal<Clip | null>(null);

const params = new URLSearchParams(location.search);
const net = params.get('net');

function readCode() {
  const m = /^#\/m\/([A-Za-z0-9]+)/.exec(location.hash);
  return m ? cleanCode(m[1]) : '';
}
export const inviteUrl = (code: string) => `${location.origin}${location.pathname}${location.search}#/m/${code}`;

/** Sessão vazia para a tela inicial: só a mesa girando ao fundo. */
const idle = { state: signal(null), id: '', aim: null, now: () => Date.now(), shotPending: false, sendAim() {}, shoot: () => null, onError() {} } as unknown as Session;

export function openDrills() {
  const d = new DrillSession(today());
  d.onError = (t) => toast(t, 'foul');
  drill.value = d;
  ctrl.value?.setSession(d.asSession());
}
export function closeDrills() {
  drill.value = null;
  ctrl.value?.setSession(idle);
}
/** Lance no endereço: abre por cima de tudo, sem tirar ninguém da mesa. */
function takeClip() {
  const r = readClip();
  if (!r) return false;
  if (r === 'ruim') toast('Este link de lance está incompleto. Peça para mandarem de novo.', 'foul', 7000);
  else if (session.value || drill.value) { if (!ctrl.value?.showFilm(r)) toast('Espere as bolas pararem para ver o lance.'); } else clip.value = r;
  history.replaceState(null, '', session.value?.online.value ? `#/m/${session.value.code}` : r === 'ruim' || session.value || drill.value ? '#/' : location.hash);
  return r !== 'ruim';
}
function closeClip() { clip.value = null; history.replaceState(null, '', '#/'); }

let entering = false;
export async function enter(code: string, o: { creator: boolean; online: boolean; bot?: BotLevel }) {
  if (entering || session.value) return;
  entering = true;
  try {
    const who = await identity(), id = who.id;
    const s = new Session({ code, who, creator: o.creator, online: o.online, localOnly: net === 'local', noRtc: net === 'relay' || settings.value.hideIp });
    s.onError = (t) => toast(t, 'foul');
    s.photos.value = { [id]: profile.value.avatar };
    try { sessionStorage.setItem('cacapa.dentro', JSON.stringify({ code, online: o.online })); } catch { /* modo privado */ }
    history.replaceState(null, '', o.online ? `#/m/${code}` : '#/');
    // Contra o bot: ele já entra sentado, é só começar.
    if (o.bot && s.isHost) s.dispatch({ t: 'bot', seat: 1, level: o.bot });
    session.value = s;
    ctrl.value?.setSession(s);
  } finally { entering = false; }
}

export function goOnline() {
  const s = session.value;
  if (!s) return;
  s.openNetwork();
  try { sessionStorage.setItem('cacapa.dentro', JSON.stringify({ code: s.code, online: true })); } catch { /* modo privado */ }
  history.replaceState(null, '', `#/m/${s.code}`);
}

export function exit(kicked = false) {
  const s = session.value;
  if (!s) return;
  if (!kicked) s.leave();
  detachRadio();
  session.value = null;
  invited.value = '';
  try { sessionStorage.removeItem('cacapa.dentro'); } catch { /* modo privado */ }
  history.replaceState(null, '', '#/');
  ctrl.value?.setSession(idle);
}

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const failed = useSignal(false);

  useEffect(() => {
    try {
      ctrl.value = new Controller(canvas.current!, session.value ?? idle);
    } catch (e) {
      console.error(e);
      failed.value = true;
      return;
    }
    if (params.has('net') || import.meta.env.DEV) Object.assign(window, { cacapa: { session, ctrl, drill, radio: { status: radioStatus, pos: radioPosition, level: radioLevel } } });
    // Recarregou no meio do jogo: volta direto para a mesa. Um lance por link vem antes.
    if (!takeClip()) try {
      const v = JSON.parse(sessionStorage.getItem('cacapa.dentro') ?? 'null') as { code: string; online: boolean } | null;
      if (v && profile.value.nick && (!invited.value || invited.value === v.code)) void enter(v.code, { creator: false, online: v.online });
    } catch { /* sem sessão anterior */ }
    const gesture = () => { unlock(); radioGesture(); };
    addEventListener('pointerdown', gesture);
    addEventListener('keydown', gesture);
    const hash = () => {
      if (readClip()) { takeClip(); return; }
      const c = readCode();
      if (session.value) { if (c && c !== session.value.code) { exit(); invited.value = c; } } else invited.value = c;
    };
    addEventListener('hashchange', hash);
    return () => { removeEventListener('pointerdown', gesture); removeEventListener('keydown', gesture); removeEventListener('hashchange', hash); ctrl.value?.dispose(); };
  }, []);
  useEffect(() => { setSfxVolume(settings.value.sfx); }, [settings.value.sfx]);

  const s = session.value;
  return (
    <>
      <canvas ref={canvas} class="scene" aria-label="Mesa de sinuca" />
      {failed.value ? (
        <main class="home"><h1>Caçapa</h1><p class="lead">Este navegador não abriu o WebGL, necessário para a mesa 3D. Ative a aceleração de hardware ou tente outro navegador.</p></main>
      ) : s && ctrl.value ? <Room key={s.code} s={s} c={ctrl.value} />
        : drill.value && ctrl.value ? <DrillScreen c={ctrl.value} start={drill.value} onExit={closeDrills} />
          : clip.value && ctrl.value ? <FilmScreen c={ctrl.value} clip={clip.value} onClose={closeClip} /> : <Home />}
      {ctrl.value && (s || drill.value) && <FilmLayer c={ctrl.value} />}
      <TipLayer />
      <div class="toasts" role="status" aria-live="polite">
        {toasts.value.map((t) => <p key={t.id} class={`${t.tone}${t.out ? ' leaving' : ''}`}><span>{t.text}</span></p>)}
      </div>
    </>
  );
}
export { attachRadio, makeCode };
