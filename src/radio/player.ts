/**
 * Rádio da sala e o efeito de caixa de som.
 *
 * O áudio de um iframe do YouTube é inacessível para a página (outra origem), então há dois modos:
 *  - ambiente (padrão): o volume segue a distância até a caixa de som, com chiado e ronco de
 *    alto-falante por cima. Funciona em todo navegador.
 *  - caixa real: o vídeo toca numa janelinha, o usuário autoriza capturar o áudio dela e o som passa
 *    por filtro de alto-falante, reverberação do salão e posição 3D. Chrome e Edge no computador.
 */
import { talking } from '../net/voice';
import { effect, signal } from '@preact/signals';
import * as THREE from 'three';
import { audio } from '../audio/sfx';
import { saveSettings, settings } from '../room/profile';
import type { Session } from '../room/session';
import type { Radio } from '../room/state';
import { YtSync } from './yt';

export type RadioStatus = 'idle' | 'playing' | 'paused' | 'blocked' | 'offline';
export const radioStatus = signal<RadioStatus>('idle');
export const realSpeaker = signal<'off' | 'window' | 'on'>('off');
export const canCapture = typeof navigator !== 'undefined' && 'mediaDevices' in navigator && 'getDisplayMedia' in navigator.mediaDevices
  && 'suppressLocalAudioPlayback' in (navigator.mediaDevices.getSupportedConstraints() as object) && !matchMedia('(pointer: coarse)').matches;

let yt: YtSync | null = null;
let host: HTMLElement | null = null;
let session: Session | null = null;
let stop: (() => void) | null = null;
let distance = 0.7;
let pan = 0;

/* ------------------------------------------------- camada de alto-falante */

let bed: { gain: GainNode; pan: StereoPannerNode } | null = null;
function makeBed() {
  const c = audio();
  if (!c || bed) return;
  const g = c.createGain(), p = c.createStereoPanner();
  g.gain.value = 0;
  g.connect(p).connect(c.destination);
  // Chiado com estalos, 6 s em laço, e ronco de 60 Hz.
  const n = c.sampleRate * 6, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    lp += ((Math.random() * 2 - 1) - lp) * 0.35;
    d[i] = lp * 0.12;
    if (Math.random() < 0.00005) for (let k = 0; k < 60 && i + k < n; k++) d[i + k] += (Math.random() * 2 - 1) * 0.7 * Math.exp(-k / 9);
  }
  const s = c.createBufferSource(), bp = c.createBiquadFilter();
  s.buffer = b;
  s.loop = true;
  bp.type = 'bandpass';
  bp.frequency.value = 1900;
  bp.Q.value = 0.5;
  s.connect(bp).connect(g);
  const o = c.createOscillator(), og = c.createGain();
  o.frequency.value = 60;
  og.gain.value = 0.05;
  o.connect(og).connect(g);
  s.start();
  o.start();
  bed = { gain: g, pan: p };
}

/* ------------------------------------------------------ caixa de som real */

let popup: Window | null = null;
let channel: BroadcastChannel | null = null;
let stream: MediaStream | null = null;
let chain: { out: GainNode; pan: PannerNode; an: AnalyserNode; buf: Uint8Array<ArrayBuffer>; wet: GainNode } | null = null;
let watch = 0;

function impulse(c: AudioContext) {
  const n = Math.floor(c.sampleRate * 1.1), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2) * (i < 400 ? i / 400 : 1);
  }
  return b;
}

/** Som de caixa: corta graves e agudos, realça médios, satura de leve e espalha no salão. */
export function speakerChain(c: BaseAudioContext, src: AudioNode, ir: AudioBuffer) {
  const f = (type: BiquadFilterType, freq: number, gain = 0, q = 0.7) => {
    const b = c.createBiquadFilter();
    b.type = type; b.frequency.value = freq; b.gain.value = gain; b.Q.value = q;
    return b;
  };
  const hp = f('highpass', 150), box = f('peaking', 240, 3, 1.2), mid = f('peaking', 1300, 5, 0.8), lp = f('lowpass', 4600), lp2 = f('lowpass', 6500);
  const sh = c.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(1.7 * x) / Math.tanh(1.7); }
  sh.curve = curve;
  sh.oversample = '2x';
  const out = c.createGain(), dry = c.createPanner(), wet = c.createGain(), conv = c.createConvolver();
  dry.panningModel = 'HRTF';
  dry.distanceModel = 'inverse';
  dry.refDistance = 1.6;
  dry.rolloffFactor = 0.9;
  conv.buffer = ir;
  wet.gain.value = 0.22;
  src.connect(hp).connect(box).connect(mid).connect(sh).connect(lp).connect(lp2);
  lp2.connect(dry).connect(out);
  lp2.connect(conv).connect(wet).connect(out);
  return { out, pan: dry, wet, tap: lp2 };
}

function sendPopup() {
  if (!channel || !session) return;
  const r = session.state.value?.radio;
  channel.postMessage({ k: 'radio', radio: r, offset: session.now() - Date.now(), on: settings.value.radioOn });
}

/** Passo 1 (precisa de clique): abre a janelinha com o vídeo. */
export function openSpeakerWindow(): boolean {
  popup = window.open('radio.html', 'cacapa-radio', 'popup,width=480,height=330');
  if (!popup) return false;
  channel?.close();
  channel = new BroadcastChannel('cacapa-radio');
  channel.onmessage = (e) => {
    const m = e.data as { k: string; id: string; title: string; dur: number; code: number; s: RadioStatus };
    if (m.k === 'hello') sendPopup();
    else if (m.k === 'ended') session?.dispatch({ t: 'radio', op: { o: 'ended', id: m.id } });
    else if (m.k === 'error') session?.dispatch({ t: 'radio', op: { o: 'error', id: m.id, code: m.code } });
    else if (m.k === 'info') session?.dispatch({ t: 'radio', op: { o: 'info', id: m.id, title: m.title, dur: m.dur } });
    else if (m.k === 'status') radioStatus.value = m.s;
  };
  yt?.destroy();
  yt = null;
  realSpeaker.value = 'window';
  clearInterval(watch);
  watch = setInterval(() => { if (popup?.closed) stopRealSpeaker(); }, 1000) as unknown as number;
  return true;
}

/** Passo 2 (outro clique): o usuário escolhe a aba "Caçapa Rádio" no seletor do navegador. */
export async function captureSpeaker(): Promise<string | null> {
  const c = audio();
  if (!c) return 'Este navegador não liberou o áudio.';
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 1, width: 160, height: 90 },
      audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      preferCurrentTab: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude', systemAudio: 'exclude', monitorTypeSurfaces: 'exclude',
    } as DisplayMediaStreamOptions);
  } catch { return 'Captura cancelada. A rádio continua tocando na janela.'; }
  const track = stream.getAudioTracks()[0];
  if (!track) { stream.getTracks().forEach((t) => t.stop()); stream = null; return 'Marque "Compartilhar áudio da guia" ao escolher a janela da rádio.'; }
  for (const v of stream.getVideoTracks()) v.enabled = false;
  await c.resume();
  const s = speakerChain(c, c.createMediaStreamSource(stream), impulse(c));
  const an = c.createAnalyser();
  an.fftSize = 256;
  s.tap.connect(an);
  s.out.connect(c.destination);
  chain = { out: s.out, pan: s.pan, wet: s.wet, an, buf: new Uint8Array(an.fftSize) };
  track.onended = () => stopRealSpeaker();
  realSpeaker.value = 'on';
  apply();
  return null;
}

export function stopRealSpeaker() {
  clearInterval(watch);
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  stream = null;
  chain?.out.disconnect();
  chain = null;
  channel?.close();
  channel = null;
  if (popup && !popup.closed) popup.close();
  popup = null;
  realSpeaker.value = 'off';
  start();
}

/* ---------------------------------------------------------------- ligação */

function start() {
  if (!host || !session || yt || realSpeaker.value !== 'off' || !settings.value.radioOn) return;
  const s = session;
  yt = new YtSync(host, () => s.now(), {
    ended: (id) => s.dispatch({ t: 'radio', op: { o: 'ended', id } }),
    error: (id, code) => s.dispatch({ t: 'radio', op: { o: 'error', id, code } }),
    info: (id, title, dur) => s.dispatch({ t: 'radio', op: { o: 'info', id, title, dur } }),
    status: (v) => { radioStatus.value = v; },
  });
  yt.set(s.state.value?.radio ?? null);
  apply();
}

export function attachRadio(el: HTMLElement, s: Session) {
  detachRadio();
  host = el;
  session = s;
  let prev: Radio | null = null;
  const a = effect(() => {
    const r = s.state.value?.radio ?? null;
    const on = settings.value.radioOn;
    if (!on) { yt?.destroy(); yt = null; radioStatus.value = 'idle'; } else start();
    if (r !== prev) { prev = r; yt?.set(r); }
    sendPopup();
  });
  const b = effect(() => { void settings.value.music; void settings.value.speaker; void radioStatus.value; void talking.value; apply(); });
  const t = setInterval(() => sendPopup(), 4000);
  stop = () => { a(); b(); clearInterval(t); };
}

export function detachRadio() {
  if (realSpeaker.value !== 'off') { host = null; stopRealSpeaker(); }
  stop?.();
  stop = null;
  yt?.destroy();
  yt = null;
  if (bed) bed.gain.gain.value = 0;
  radioStatus.value = 'idle';
  session = null;
  host = null;
}

export function radioGesture() { yt?.resume(); makeBed(); apply(); }
export function setRadioOn(on: boolean) { saveSettings({ radioOn: on }); }

/** Alguém falando na voz: a música abaixa um pouco, e volta sozinha. */
const duck = () => (talking.value.size ? 0.45 : 1);

function apply() {
  const { music, speaker, radioOn } = settings.value;
  const c = audio();
  if (chain && c) chain.out.gain.setTargetAtTime(radioOn ? music * 1.6 * duck() : 0, c.currentTime, 0.12);
  const near = (speaker ? distance : 1) * duck();
  yt?.setVolume(music * near);
  if (speaker && radioStatus.value === 'playing' && c?.state === 'running') makeBed();
  if (bed && c) {
    const on = speaker && radioOn && radioStatus.value === 'playing' && realSpeaker.value === 'off';
    bed.gain.gain.setTargetAtTime(on ? music * near * 0.16 : 0, c.currentTime, 0.2);
    bed.pan.pan.setTargetAtTime(pan, c.currentTime, 0.1);
  }
}

let lastApply = 0;
const v = new THREE.Vector3(), f = new THREE.Vector3(), up = new THREE.Vector3();
export function setListener(cam: THREE.Camera, at: THREE.Vector3) {
  const now = performance.now();
  if (now - lastApply < 90) return;
  lastApply = now;
  v.copy(at).applyMatrix4(cam.matrixWorldInverse);
  const d = v.length();
  pan = Math.max(-0.7, Math.min(0.7, v.x / Math.max(1, d)));
  const next = Math.max(0.42, Math.min(1, 2.4 / (0.9 + d * 0.75)));
  const moved = Math.abs(next - distance) > 0.01;
  distance = next;
  const c = audio();
  if (chain && c) {
    const l = c.listener;
    f.set(0, 0, -1).transformDirection(cam.matrixWorld);
    up.set(0, 1, 0).transformDirection(cam.matrixWorld);
    chain.pan.positionX.value = at.x; chain.pan.positionY.value = at.y; chain.pan.positionZ.value = at.z;
    if (l.positionX) {
      l.positionX.value = cam.position.x; l.positionY.value = cam.position.y; l.positionZ.value = cam.position.z;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
      l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
    }
  }
  if (moved) apply();
}

export const radioPosition = () => yt?.position ?? -1;
export const radioPlaying = () => radioStatus.value === 'playing';
/** Nível para animar o cone: medido na captura real, estimado no modo ambiente. */
export function radioLevel(): number {
  if (radioStatus.value !== 'playing') return 0;
  if (chain) {
    chain.an.getByteTimeDomainData(chain.buf);
    let m = 0;
    for (const x of chain.buf) m = Math.max(m, Math.abs(x - 128));
    return Math.min(1, m / 70);
  }
  const t = performance.now() / 1000;
  return 0.35 + 0.35 * Math.max(0, Math.sin(t * 12.2)) ** 6 + 0.1 * Math.sin(t * 31);
}
