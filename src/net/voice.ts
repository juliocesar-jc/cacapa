/**
 * Voz na sala, de navegador para navegador: não há servidor no meio nem gravação.
 *
 * Cada par na voz abre uma conexão só de áudio, separada da do jogo: se a voz falhar, a partida
 * nem percebe. Quem está na voz se anuncia no batimento da sala; a negociação vai pelas mesmas
 * mensagens assinadas. Só conecta com quem também entrou na voz, e só depois de a pessoa pedir.
 */
import { signal } from '@preact/signals';
import type { Mesh, Msg, Peer } from './mesh';
import { ICE } from './mesh';

export type VoiceLink = 'ligando' | 'ok' | 'falhou';
export interface VoicePerson { mic: boolean; link: VoiceLink }
/** Quem está falando agora, inclusive eu. Fica fora da classe porque a rádio e a mesa também olham. */
export const talking = signal<ReadonlySet<string>>(new Set());

interface Call { pc: RTCPeerConnection; sid: string; user: string; el: HTMLAudioElement; ice: RTCIceCandidateInit[]; born: number; ok: boolean; heard: number }
const TRY_MS = 14000, LOUD = 0.02;
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('');

export class Voice {
  readonly on = signal(false);
  readonly mic = signal(false);
  /** Os outros na voz, por jogador. */
  readonly people = signal<Record<string, VoicePerson>>({});
  readonly blocked = signal(false);
  private flags = new Map<string, { user: string; mic: boolean }>();
  private calls = new Map<string, Call>();
  private retry = new Map<string, { at: number; n: number }>();
  private stream: MediaStream | null = null;
  private meter: { ctx: AudioContext; node: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null = null;
  private timer = 0;
  private quiet: ReadonlySet<string> = new Set();
  private loud = 1;
  private mine = 0;

  constructor(private mesh: () => Mesh | null, private opts: { localOnly?: boolean; off?: boolean }) {}

  /** Escolheu esconder o IP: voz direta revelaria. */
  get off() { return !!this.opts.off || !('RTCPeerConnection' in globalThis) || !navigator.mediaDevices?.getUserMedia; }
  get beat(): 0 | 1 | 2 { return !this.on.value ? 0 : this.mic.value ? 2 : 1; }

  /** Entra na voz. Sem microfone, entra só ouvindo: devolve por quê. */
  async enter(): Promise<string | null> {
    if (this.on.value || this.off) return null;
    let why: string | null = null, got: MediaStream | null = null;
    try {
      got = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (e) {
      const n = (e as DOMException).name;
      why = n === 'NotAllowedError' ? 'O navegador não liberou o microfone: você ouve, mas ninguém te escuta.' : n === 'NotFoundError' ? 'Nenhum microfone encontrado: você só ouve.' : 'O microfone não abriu: você só ouve.';
    }
    if (!this.mesh() || this.on.value) { got?.getTracks().forEach((t) => t.stop()); return null; }
    this.stream = got;
    if (got) {
      this.listen(got);
      got.getAudioTracks()[0].addEventListener('ended', () => { this.mic.value = false; this.shout(); });
    }
    this.mic.value = !!got;
    this.on.value = true;
    this.timer = window.setInterval(() => this.tick(), 120);
    this.shout();
    return why;
  }

  leave() {
    if (!this.on.value) return;
    this.on.value = this.mic.value = false;
    clearInterval(this.timer);
    for (const k of [...this.calls.keys()]) this.end(k);
    this.retry.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.meter?.ctx.close();
    this.meter = null;
    if (talking.value.size) talking.value = new Set();
    this.shout();
    this.refresh();
  }

  setMic(on: boolean) {
    if (!this.stream) return;
    for (const t of this.stream.getAudioTracks()) t.enabled = on;
    this.mic.value = on;
    this.shout();
  }
  get canTalk() { return !!this.stream; }

  /** Volume geral e quem eu silenciei. */
  setLevels(volume: number, quiet: ReadonlySet<string>) {
    this.loud = volume; this.quiet = quiet;
    for (const c of this.calls.values()) this.level(c);
  }
  private level(c: Call) { c.el.volume = Math.max(0, Math.min(1, this.loud)); c.el.muted = this.quiet.has(c.user); }

  /** O batimento do par diz se ele está na voz. */
  hear(p: Peer, v: unknown) {
    const f = v === 1 || v === 2 ? { user: p.user, mic: v === 2 } : null, old = this.flags.get(p.peer);
    if (f) this.flags.set(p.peer, f); else this.flags.delete(p.peer);
    if (!f) this.end(p.peer);
    if (old?.mic !== f?.mic || !old !== !f) this.refresh();
  }
  /** Pares que sumiram da rede levam a chamada junto. */
  peers(here: ReadonlySet<string>) {
    let n = false;
    for (const k of this.flags.keys()) if (!here.has(k)) { this.flags.delete(k); this.end(k); n = true; }
    if (n) this.refresh();
  }

  async signal(p: Peer, d: Msg) {
    // Só fala com quem também está na voz: ninguém descobre meu IP só mandando uma oferta.
    if (!this.on.value || !this.flags.has(p.peer) || typeof d.sid !== 'string' || d.sid.length > 16) return;
    const sdp = d.sdp as RTCSessionDescriptionInit | undefined, me = this.mesh()!.me;
    try {
      if (sdp?.type === 'offer' && p.peer < me) {
        const c = this.open(p, d.sid);
        await c.pc.setRemoteDescription(sdp);
        this.attach(c.pc);
        await c.pc.setLocalDescription();
        this.sig(p.peer, { sid: c.sid, sdp: c.pc.localDescription!.toJSON() });
        for (const i of c.ice.splice(0)) await c.pc.addIceCandidate(i);
        return;
      }
      const c = this.calls.get(p.peer);
      if (!c || c.sid !== d.sid) return;
      if (sdp?.type === 'answer' && c.pc.signalingState === 'have-local-offer') {
        await c.pc.setRemoteDescription(sdp);
        for (const i of c.ice.splice(0)) await c.pc.addIceCandidate(i);
      } else if (d.ice && typeof d.ice === 'object') {
        if (c.pc.remoteDescription) await c.pc.addIceCandidate(d.ice as RTCIceCandidateInit);
        else if (c.ice.length < 40) c.ice.push(d.ice as RTCIceCandidateInit);
      }
    } catch { /* tentativa vencida: o relógio recomeça */ }
  }

  dispose() { this.leave(); this.flags.clear(); this.people.value = {}; }

  /* ----------------------------------------------------------- por dentro */

  private shout() { this.mesh()?.poke(); }
  private sig(peer: string, d: object) { this.mesh()?.send({ k: 'vsig', ...d }, { to: peer, relay: true }); }

  private attach(pc: RTCPeerConnection) {
    const t = this.stream?.getAudioTracks()[0];
    // Responde na mesma linha de áudio que veio na oferta.
    if (t) pc.addTrack(t, this.stream!);
  }

  private open(p: { peer: string; user: string }, sid: string): Call {
    this.end(p.peer);
    const pc = new RTCPeerConnection({ iceServers: this.opts.localOnly ? [] : ICE });
    const el = new Audio();
    el.autoplay = true;
    const c: Call = { pc, sid, user: p.user, el, ice: [], born: Date.now(), ok: false, heard: 0 };
    this.level(c);
    this.calls.set(p.peer, c);
    pc.ontrack = (e) => {
      if (e.track.kind !== 'audio') { e.track.stop(); return; }
      el.srcObject = new MediaStream([e.track]);
      el.play().then(() => { this.blocked.value = false; }, () => { this.blocked.value = true; });
    };
    pc.onicecandidate = (e) => { if (e.candidate && this.calls.get(p.peer) === c) this.sig(p.peer, { sid, ice: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      if (this.calls.get(p.peer) !== c) return;
      const s = pc.connectionState;
      if (s === 'connected') { c.ok = true; this.retry.delete(p.peer); }
      else if (s === 'failed') this.fail(p.peer);
      this.refresh();
    };
    this.refresh();
    return c;
  }
  /** Um toque libera o som que o navegador segurou. */
  resume() { for (const c of this.calls.values()) void c.el.play().then(() => { this.blocked.value = false; }, () => {}); }

  private fail(peer: string) {
    const n = (this.retry.get(peer)?.n ?? 0) + 1;
    this.end(peer);
    this.retry.set(peer, { at: Date.now() + Math.min(60000, 3000 * 2 ** n), n });
    this.refresh();
  }
  private end(peer: string) {
    const c = this.calls.get(peer);
    if (!c) return;
    this.calls.delete(peer);
    c.pc.ontrack = c.pc.onicecandidate = c.pc.onconnectionstatechange = null;
    c.pc.close();
    c.el.srcObject = null;
  }

  private listen(s: MediaStream) {
    try {
      const ctx = new AudioContext(), node = ctx.createAnalyser();
      node.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(node);
      this.meter = { ctx, node, buf: new Float32Array(node.fftSize) };
    } catch { this.meter = null; }
  }

  private tick() {
    const now = Date.now(), m = this.mesh();
    if (!m) return;
    for (const [peer, f] of this.flags) {
      const c = this.calls.get(peer), r = this.retry.get(peer);
      if (!c && m.me < peer && (!r || now >= r.at)) this.offer(peer, f.user);
      else if (c && !c.ok && now - c.born > TRY_MS) this.fail(peer);
    }
    const say = new Set<string>();
    if (this.meter && this.mic.value) {
      this.meter.node.getFloatTimeDomainData(this.meter.buf);
      let e = 0;
      for (const x of this.meter.buf) e += x * x;
      if (Math.sqrt(e / this.meter.buf.length) > LOUD) this.mine = now;
    }
    if (this.mic.value && now - this.mine < 350) say.add(m.user);
    for (const c of this.calls.values()) {
      const lvl = c.pc.getReceivers().find((r) => r.track.kind === 'audio')?.getSynchronizationSources?.()[0]?.audioLevel ?? 0;
      if (lvl > LOUD) c.heard = now;
      if (now - c.heard < 350 && !this.quiet.has(c.user)) say.add(c.user);
    }
    if (say.size !== talking.value.size || [...say].some((x) => !talking.value.has(x))) talking.value = say;
  }

  private offer(peer: string, user: string) {
    const c = this.open({ peer, user }, rid());
    const t = this.stream?.getAudioTracks()[0];
    c.pc.addTransceiver(t ?? 'audio', t ? { direction: 'sendrecv', streams: [this.stream!] } : { direction: 'recvonly' });
    void (async () => {
      try { await c.pc.setLocalDescription(); this.sig(peer, { sid: c.sid, sdp: c.pc.localDescription!.toJSON() }); } catch { this.fail(peer); }
    })();
  }

  private refresh() {
    const l: Record<string, VoicePerson> = {};
    for (const [peer, f] of this.flags) {
      const c = this.calls.get(peer), link: VoiceLink = c?.ok ? 'ok' : (this.retry.get(peer)?.n ?? 0) >= 2 ? 'falhou' : 'ligando';
      if (!l[f.user] || link === 'ok') l[f.user] = { mic: f.mic, link };
    }
    this.people.value = l;
  }
}
