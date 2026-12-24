/**
 * Rede da sala, sem servidor próprio.
 *
 * 1. Encontro: todos assinam o mesmo tópico em vários brokers MQTT públicos ao mesmo tempo
 *    (se um cair, os outros seguram). O tópico é um hash do código da sala e tudo que passa
 *    por ali vai cifrado com AES-GCM, com chave derivada do código que só existe no link.
 * 2. Jogo: assim que dois pares se veem, abrem um canal WebRTC direto.
 * 3. Contingência: se o NAT impedir a conexão direta, ou enquanto ela é refeita, as mensagens
 *    continuam pelo encontro cifrado. Uma sinuca precisa de poucos dados: a partida não para.
 *
 * Confiança: ter o link dá direito a entrar, não a falar pelos outros. O que passa pelo encontro
 * vai assinado e numerado; o canal direto nasce de uma oferta assinada e só aceita seu dono.
 */
import { Bucket, Replay, sign, Verifier, type Identity } from './keys';
import { MqttLite } from './mqtt';
import { startTicker } from './ticker';

const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

const env = import.meta.env ?? {};
export const ICE: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
  // TURN opcional, definido no build (VITE_TURN_URL, VITE_TURN_USER, VITE_TURN_PASS).
  ...(env.VITE_TURN_URL ? [{ urls: env.VITE_TURN_URL as string, username: env.VITE_TURN_USER as string, credential: env.VITE_TURN_PASS as string }] : []),
];

export const BEAT_MS = 2000;
export const PEER_TIMEOUT = 9000;
const RELAY_BEAT_LINKED = 8000;

/** f = par (id do jogador + aba), u = jogador, n = número da mensagem. */
interface Envelope { f: string; u: string; to?: string; n: number; d: Msg }
/** O que vai cifrado no encontro: o envelope em texto, a chave pública e a assinatura. */
interface Sealed { e: string; k: string; s: string }

const MAX_PEERS = 32;
const MAX_BYTES = 262144;
export type Msg = { k: string; [x: string]: unknown };

interface Link {
  pc: RTCPeerConnection; sid: string; rel: RTCDataChannel | null; fast: RTCDataChannel | null;
  ice: RTCIceCandidateInit[]; ready: boolean; born: number; badSince: number;
}

export interface Peer { peer: string; user: string; seen: number; link: Link | null; retryAt: number; fails: number; rtt: number; early: { sid: string; c: RTCIceCandidateInit }[]; rate: Bucket; /** Anfitrião que este par reconhece, segundo o último batimento. */ host?: string }

export interface MeshEvents {
  message(from: Peer, msg: Msg): void;
  /** Entrou, saiu ou mudou de estado. */
  peers(): void;
  status(): void;
  /** Conteúdo do batimento. */
  beat(): Msg;
}

const rid = (n = 12) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join('');

export class Mesh {
  readonly me: string;
  readonly user: string;
  readonly peers = new Map<string, Peer>();
  private brokers: MqttLite[] = [];
  private local: BroadcastChannel | null = null;
  private key!: CryptoKey;
  private topic = '';
  private n = 0;
  private seen = new Map<string, Replay>();
  private verifier = new Verifier();
  /** Quem se despediu: uma mensagem atrasada por outro broker não pode ressuscitá-lo. */
  private gone = new Set<string>();
  private stopTick: (() => void) | null = null;
  private lastRelayBeat = 0;
  private closed = false;
  private wake = () => { for (const b of this.brokers) b.poke(); this.beat(true); };

  constructor(private code: string, private who: Identity, private on: MeshEvents, private opts: { localOnly?: boolean; noRtc?: boolean } = {}) {
    this.user = who.id;
    this.me = `${who.id}.${rid(14)}`;
  }

  async start() {
    const raw = new TextEncoder().encode('cacapa/v2/' + this.code);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
    const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
    this.key = await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('cacapa-sala'), info: new Uint8Array(0) },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
    if (this.closed) return;
    const topic = this.topic = 'cacapa/2/' + Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
    if ('BroadcastChannel' in globalThis) {
      this.local = new BroadcastChannel(topic);
      this.local.onmessage = (e) => this.receive(new Uint8Array(e.data as ArrayBuffer));
    }
    if (!this.opts.localOnly) {
      this.brokers = BROKERS.map((u) => new MqttLite(u, topic, (d) => this.receive(d), () => {
        this.on.status();
        this.beat(true);
      }));
    }
    this.stopTick = startTicker(500, () => this.tick());
    addEventListener('online', this.wake);
    document.addEventListener('visibilitychange', this.wake);
    this.on.status();
    this.beat(true);
  }

  /** Quantos pontos de encontro estão no ar. */
  get relays() { return this.brokers.filter((b) => b.connected).length + (this.opts.localOnly ? 1 : 0); }

  isDirect(peer: string) { return !!this.peers.get(peer)?.link?.ready; }

  byUser(user: string): Peer | undefined {
    let best: Peer | undefined;
    for (const p of this.peers.values()) if (p.user === user && (!best || p.seen > best.seen)) best = p;
    return best;
  }

  /* ---------------------------------------------------------------- envio */

  send(msg: Msg, o: { to?: string; fast?: boolean; relay?: boolean } = {}) {
    if (this.closed) return;
    const env: Envelope = { f: this.me, u: this.user, n: ++this.n, d: msg };
    const targets = o.to ? [this.peers.get(o.to)].filter((p): p is Peer => !!p) : [...this.peers.values()];
    const text = JSON.stringify(env);
    const missing: string[] = [];
    for (const p of targets) {
      const ch = o.fast ? p.link?.fast : p.link?.rel;
      if (!o.relay && p.link?.ready && ch?.readyState === 'open') {
        try { ch.send(text); continue; } catch { /* cai para o encontro */ }
      }
      missing.push(p.peer);
    }
    if (o.relay || missing.length || (o.to && !targets.length)) {
      const to = o.to ?? (missing.length === 1 ? missing[0] : undefined);
      void this.publish(to ? { ...env, to } : env);
    }
  }

  private async publish(env: Envelope) {
    if (!this.key) return;
    const e = JSON.stringify(env);
    const sealed: Sealed = { e, k: this.who.pub, s: await sign(this.who, this.topic + e) };
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, new TextEncoder().encode(JSON.stringify(sealed))));
    const out = new Uint8Array(12 + body.length);
    out.set(iv);
    out.set(body, 12);
    this.local?.postMessage(out.buffer.slice(0));
    for (const b of this.brokers) b.publish(out);
  }

  private async receive(data: Uint8Array) {
    if (data.length < 29 || data.length > MAX_BYTES || this.closed) return;
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, this.key, data.slice(12));
      const { e, k, s } = JSON.parse(new TextDecoder().decode(plain)) as Sealed;
      if (typeof e !== 'string') return;
      const id = await this.verifier.check(k, s, this.topic + e);
      const env = JSON.parse(e) as Envelope;
      // O par carrega o id de quem assinou: ninguém registra o par de outra pessoa.
      if (!id || env.u !== id || typeof env.f !== 'string' || !env.f.startsWith(id + '.') || env.f.length > 60) return;
      this.accept(env);
    } catch { /* lixo no tópico público ou chave errada */ }
  }

  private accept(env: Envelope) {
    if (this.closed || env.f === this.me || this.gone.has(env.f) || (env.to && env.to !== this.me)) return;
    if (!env.d || typeof env.d.k !== 'string') return;
    let win = this.seen.get(env.f);
    if (!win) {
      if (this.seen.size > 500) this.seen.delete(this.seen.keys().next().value!);
      this.seen.set(env.f, (win = new Replay()));
    }
    if (!win.fresh(env.n)) return;
    const now = Date.now();
    let p = this.peers.get(env.f);
    if (env.d.k === 'bye') {
      this.gone.add(env.f);
      if (p) this.on.message(p, env.d);
      this.drop(env.f);
      return;
    }
    const isNew = !p;
    if (!p) {
      if (this.peers.size >= MAX_PEERS) return;
      p = { peer: env.f, user: env.u, seen: now, link: null, retryAt: 0, fails: 0, rtt: 0, early: [], rate: new Bucket(240, 60) };
      this.peers.set(env.f, p);
    }
    if (!p.rate.take(now)) return;
    p.seen = now;
    if (env.d.k === 'sig') { void this.signal(p, env.d); }
    else this.on.message(p, env.d);
    if (isNew) {
      this.beat(true);
      this.on.peers();
      this.maybeOffer(p);
    }
  }

  /* ------------------------------------------------------------- presença */

  /** Algo do batimento mudou: conta já, sem esperar o próximo. */
  poke() { this.beat(true); }

  private beat(relay: boolean) {
    if (this.closed || !this.key) return;
    this.send(this.on.beat(), { relay });
    if (relay) this.lastRelayBeat = Date.now();
  }

  private lastBeat = 0;
  private tick() {
    const now = Date.now();
    if (now - this.lastBeat >= BEAT_MS) {
      this.lastBeat = now;
      const allDirect = this.peers.size > 0 && [...this.peers.values()].every((p) => p.link?.ready);
      this.beat(!allDirect || now - this.lastRelayBeat > RELAY_BEAT_LINKED);
      for (const b of this.brokers) b.tick();
    }
    for (const p of [...this.peers.values()]) {
      if (now - p.seen > PEER_TIMEOUT) { this.drop(p.peer); continue; }
      const l = p.link;
      if (l && !l.ready && now - l.born > 15000) this.failLink(p);
      else if (l?.badSince && now - l.badSince > 4000) this.failLink(p);
      else if (!l) this.maybeOffer(p);
    }
  }

  private drop(peer: string) {
    const p = this.peers.get(peer);
    if (!p) return;
    this.closeLink(p);
    this.peers.delete(peer);
    this.on.peers();
  }

  /* --------------------------------------------------------------- WebRTC */

  private maybeOffer(p: Peer) {
    if (this.opts.noRtc || this.closed || p.link || this.me > p.peer || Date.now() < p.retryAt || !('RTCPeerConnection' in globalThis)) return;
    const l = this.makeLink(p, rid(8));
    l.rel = l.pc.createDataChannel('r');
    l.fast = l.pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 });
    this.wire(p, l, l.rel);
    this.wire(p, l, l.fast);
    void (async () => {
      try {
        await l.pc.setLocalDescription();
        this.sig(p, { sid: l.sid, sdp: l.pc.localDescription!.toJSON() });
      } catch { this.failLink(p); }
    })();
  }

  private sig(p: Peer, d: object) { this.send({ k: 'sig', ...d }, { to: p.peer, relay: true }); }

  private makeLink(p: Peer, sid: string): Link {
    this.closeLink(p);
    const pc = new RTCPeerConnection({ iceServers: this.opts.localOnly ? [] : ICE });
    const l: Link = { pc, sid, rel: null, fast: null, ice: [], ready: false, born: Date.now(), badSince: 0 };
    p.link = l;
    pc.onicecandidate = (e) => { if (e.candidate && p.link === l) this.sig(p, { sid, ice: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      if (p.link !== l) return;
      const s = pc.connectionState;
      if (s === 'failed' || s === 'closed') this.failLink(p);
      else l.badSince = s === 'disconnected' ? Date.now() : 0;
    };
    pc.ondatachannel = (e) => {
      if (e.channel.label === 'r') l.rel = e.channel;
      else l.fast = e.channel;
      this.wire(p, l, e.channel);
    };
    return l;
  }

  private wire(p: Peer, l: Link, ch: RTCDataChannel) {
    ch.onopen = () => {
      if (p.link !== l || l.rel?.readyState !== 'open') return;
      l.ready = true;
      p.fails = 0;
      this.on.peers();
    };
    ch.onclose = () => { if (p.link === l && !this.closed) this.failLink(p); };
    ch.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data.length > MAX_BYTES) return;
      try {
        const env = JSON.parse(e.data) as Envelope;
        // O canal foi aberto por uma oferta assinada: só o dono fala por ele.
        if (env.f === p.peer && env.u === p.user) this.accept(env);
      } catch { /* ignora */ }
    };
  }

  private async signal(p: Peer, d: Msg) {
    if (this.opts.noRtc) return;
    const sid = d.sid as string;
    try {
      if (d.redo) {
        if (this.me < p.peer && p.link?.sid === sid) this.failLink(p, true);
        return;
      }
      const sdp = d.sdp as RTCSessionDescriptionInit | undefined;
      if (sdp?.type === 'offer') {
        const l = this.makeLink(p, sid);
        l.ice = p.early.filter((e) => e.sid === sid).map((e) => e.c);
        p.early = [];
        await l.pc.setRemoteDescription(sdp);
        await l.pc.setLocalDescription();
        this.sig(p, { sid, sdp: l.pc.localDescription!.toJSON() });
        for (const c of l.ice.splice(0)) await l.pc.addIceCandidate(c);
        return;
      }
      const l = p.link;
      if (sdp?.type === 'answer' && l?.sid === sid) {
        if (l.pc.signalingState !== 'have-local-offer') return;
        await l.pc.setRemoteDescription(sdp);
        for (const c of l.ice.splice(0)) await l.pc.addIceCandidate(c);
      } else if (d.ice && l?.sid === sid) {
        const c = d.ice as RTCIceCandidateInit;
        if (l.pc.remoteDescription) await l.pc.addIceCandidate(c);
        else if (l.ice.length < 60) l.ice.push(c);
      } else if (d.ice && p.early.length < 60) p.early.push({ sid, c: d.ice as RTCIceCandidateInit }); // chegou antes da oferta
    } catch { /* tentativa vencida; o tempo limite recomeça */ }
  }

  private closeLink(p: Peer) {
    const l = p.link;
    if (!l) return;
    p.link = null;
    l.pc.onconnectionstatechange = l.pc.onicecandidate = null;
    l.pc.close();
  }

  private failLink(p: Peer, now = false) {
    const l = p.link;
    if (!l) return;
    const sid = l.sid;
    this.closeLink(p);
    p.fails++;
    p.retryAt = Date.now() + (now ? 200 : Math.min(45000, 1500 * 2 ** Math.min(p.fails, 5)));
    if (this.me > p.peer) this.sig(p, { sid, redo: true });
    this.on.peers();
  }

  close(leave: boolean) {
    if (this.closed) return;
    const env: Envelope = { f: this.me, u: this.user, n: ++this.n, d: { k: 'bye', leave } };
    const text = JSON.stringify(env);
    for (const p of this.peers.values()) if (p.link?.rel?.readyState === 'open') { try { p.link.rel.send(text); } catch { /* já caiu */ } }
    void this.publish(env).finally(() => {
      setTimeout(() => {
        for (const p of this.peers.values()) this.closeLink(p);
        for (const b of this.brokers) b.close();
        this.local?.close();
      }, 150);
    });
    this.closed = true;
    this.stopTick?.();
    removeEventListener('online', this.wake);
    document.removeEventListener('visibilitychange', this.wake);
  }
}
