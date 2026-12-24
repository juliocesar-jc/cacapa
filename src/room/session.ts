/**
 * Ligação entre a sala replicada e a rede: quem é anfitrião aplica e distribui; quem não é
 * envia intenções com reenvio até a confirmação. Cuida de sucessão, reconexão e relógio.
 */
import { batch, signal } from '@preact/signals';
import { Mesh, type Msg, type Peer } from '../net/mesh';
import { startTicker } from '../net/ticker';
import type { Option, ShotInput, Side } from '../rules';
import { BotDriver } from '../ai/driver';
import { BotTalk } from '../ai/talk';
import { cleanAim, cleanIntent, cleanState } from './guard';
import { Bucket, type Identity } from '../net/keys';
import { Voice } from '../net/voice';
import { botEmote, cleanEmote, EMOTE_GAP, EMOTE_MS, type Emote } from './emotes';
import { isPhoto, profile, settings } from './profile';
import { member, newer, newRoom, presence, reduce, sideOf, successors, tick, type Intent, type RoomState } from './state';

export type Status = 'connecting' | 'empty' | 'ready' | 'kicked' | 'closed';

export interface Aim { no: number; dx: number; dy: number; a: number; b: number; el: number; pw: number; cue: [number, number] | null; pk: number | null }

const HOST_GRACE = 2500;
const SAVE_TTL = 12 * 3600_000;
const saveKey = (c: string) => 'cacapa.sala.' + c;

export const makeCode = () => {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => abc[b % abc.length]).join('');
};
export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);

export interface SessionOptions { code: string; who: Identity; creator: boolean; online: boolean; localOnly?: boolean; noRtc?: boolean }

export class Session {
  readonly state = signal<RoomState | null>(null);
  readonly status = signal<Status>('connecting');
  readonly online = signal(false);
  readonly relays = signal(0);
  readonly links = signal<Record<string, { direct: boolean; rtt: number }>>({});
  readonly photos = signal<Record<string, string>>({});
  readonly voice: Voice;
  /** Reações na tela agora. */
  readonly emotes = signal<Emote[]>([]);
  readonly code: string;
  readonly id: string;
  /** Última mira recebida do adversário ou do bot. */
  aim: { aim: Aim; at: number } | null = null;
  onError: (text: string) => void = () => {};

  private mesh: Mesh | null = null;
  private offset = 0;
  private rtts: { rtt: number; off: number }[] = [];
  private outbox = new Map<string, { i: Intent; at: number; tries: number }>();
  private done = new Map<string, string | null>();
  private wanted = 0;
  private pushed = new Map<string, number>();
  private born = Date.now();
  private netAt = 0;
  private hostLost = 0;
  private lastPing = 0;
  private lastAim = 0;
  private lastRelayAim = 0;
  private stopTick: () => void;
  private saved: RoomState | null = null;
  private everMember = false;
  private saveTimer = 0;
  private bye = () => this.mesh?.close(false);

  constructor(private o: SessionOptions) {
    this.code = o.code;
    this.id = o.who.id;
    this.voice = new Voice(() => this.mesh, { localOnly: o.localOnly, off: o.noRtc });
    this.saved = this.load();
    this.stopTick = startTicker(250, () => this.tick());
    addEventListener('pagehide', this.bye);
    if (o.online) this.openNetwork();
    else this.becomeHost(this.saved);
  }

  now() { return Date.now() + this.offset; }
  get isHost() { return this.state.value?.host === this.id; }
  get mySide(): Side | null { const s = this.state.value; return s ? sideOf(s, this.id) : null; }

  /** Abre a sala para a rede. Uma partida solo pode virar partida com amigos a qualquer momento. */
  openNetwork() {
    if (this.mesh) return;
    this.online.value = true;
    this.netAt = Date.now();
    this.mesh = new Mesh(this.code, this.o.who, {
      message: (p, m) => this.receive(p, m),
      peers: () => this.peersChanged(),
      status: () => {
        this.relays.value = this.mesh?.relays ?? 0;
        if (!this.state.value) this.mesh?.send({ k: 'want' }, { relay: true });
      },
      beat: () => {
        const s = this.state.value;
        const v = this.voice.beat;
        return s ? { k: 'hb', e: s.epoch, r: s.rev, h: s.host, ...(v ? { v } : {}) } : { k: 'want' };
      },
    }, { localOnly: this.o.localOnly, noRtc: this.o.noRtc });
    this.mesh.start().catch(() => {
      this.onError('Este navegador bloqueou a criptografia necessária. Abra o jogo por https ou localhost.');
      this.status.value = 'closed';
    });
  }

  /* --------------------------------------------------------------- estado */

  private load(): RoomState | null {
    try {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith('cacapa.sala.')) continue;
        const v = JSON.parse(localStorage.getItem(k)!);
        if (Date.now() - v.at > SAVE_TTL) localStorage.removeItem(k);
      }
      const v = localStorage.getItem(saveKey(this.code));
      if (!v) return null;
      const { s: raw, off } = JSON.parse(v) as { s: unknown; off: number };
      const s = cleanState(raw, this.code);
      if (s) this.offset = Number.isFinite(off) ? off : 0;
      return s;
    } catch { return null; }
  }

  private save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      const s = this.state.value;
      if (!s) return;
      try { localStorage.setItem(saveKey(this.code), JSON.stringify({ at: Date.now(), off: this.offset, s })); } catch { /* cota */ }
    }, 300) as unknown as number;
  }

  private set(s: RoomState) {
    batch(() => {
      this.state.value = s;
      if (this.status.value !== 'closed') this.status.value = 'ready';
    });
    if (member(s, this.id)) this.everMember = true;
    this.save();
  }

  /** Só no anfitrião: altera uma cópia e, se deu certo, publica. */
  private mutate(fn: (d: RoomState) => string | null | boolean): string | null {
    const cur = this.state.value;
    if (!cur) return 'sala indisponível';
    const d = structuredClone(cur);
    const r = fn(d);
    if (typeof r === 'string') return r;
    if (r === false) return null;
    d.rev++;
    this.set(d);
    this.publish();
    return null;
  }

  private publish(to?: string) {
    const s = this.state.value;
    if (s && this.mesh) this.mesh.send({ k: 'state', s, now: this.now() }, { to });
  }

  private becomeHost(from: RoomState | null) {
    const s = from ? structuredClone(from) : newRoom(this.code, this.id, this.now());
    if (!from) { s.config.cloth = settings.value.cloth; s.config.hall = settings.value.hall; }
    if (from) {
      s.epoch++; s.rev++; s.host = this.id;
      // Relógio que andou para trás (ajuste do sistema, cópia salva): nada pode ficar no futuro.
      const l = s.match?.lastShot;
      if (l && l.at > this.now()) l.at = this.now() - l.dur;
    }
    this.hostLost = 0;
    const online = this.onlineUsers();
    presence(s, online, this.now());
    if (!member(s, this.id)) reduce(s, this.id, { t: 'join', nick: profile.value.nick, hue: profile.value.hue, cue: profile.value.cue }, this.now(), Math.random);
    this.set(s);
    this.publish();
    for (const [iid, p] of [...this.outbox]) { this.outbox.delete(iid); this.dispatch(p.i); }
  }

  /** Quem abriu um link de sala vazia pode assumir a mesa. */
  takeRoom() { if (!this.state.value) this.becomeHost(this.saved); }

  private adopt(s: RoomState) {
    const mine = this.state.value;
    if (mine && !newer(s, mine)) {
      return;
    }
    this.set(s);
    this.hostLost = 0;
    if (s.host === this.id) {
      // Voltei e ainda sou o anfitrião para os outros.
      if (!mine || mine.host !== this.id) this.becomeHost(s);
      return;
    }
    if (!member(s, this.id)) this.join();
  }

  private join() {
    for (const p of this.outbox.values()) if (p.i.t === 'join') return;
    this.dispatch({ t: 'join', nick: profile.value.nick, hue: profile.value.hue, cue: profile.value.cue });
  }

  /* ----------------------------------------------------------- intenções */

  dispatch(i: Intent): string | null {
    if (this.isHost) {
      const err = this.mutate((d) => reduce(d, this.id, i, this.now(), Math.random));
      if (err) this.onError(err);
      return err;
    }
    const iid = Math.random().toString(36).slice(2) + Date.now().toString(36);
    this.outbox.set(iid, { i, at: Date.now(), tries: 0 });
    this.sendIntent(iid, i);
    return null;
  }

  private sendIntent(iid: string, i: Intent) {
    const s = this.state.value;
    const h = s && this.mesh?.byUser(s.host);
    if (h) this.mesh!.send({ k: 'int', iid, i }, { to: h.peer });
  }

  shoot(input: ShotInput): string | null {
    const m = this.state.value?.match;
    if (!m) return 'sem partida';
    return this.dispatch({ t: 'shot', match: m.id, no: m.shotNo + 1, input });
  }

  /** Há tacada minha esperando confirmação do anfitrião? */
  get shotPending() { for (const p of this.outbox.values()) if (p.i.t === 'shot') return true; return false; }

  option(opt: Option | 'pass') {
    const m = this.state.value?.match;
    if (m) this.dispatch({ t: 'option', match: m.id, no: m.shotNo, opt });
  }

  updateProfile() {
    const { nick, hue, avatar, cue } = profile.value;
    this.photos.value = { ...this.photos.value, [this.id]: avatar };
    if (this.state.value) this.dispatch({ t: 'join', nick, hue, cue });
    this.mesh?.send({ k: 'prof', avatar });
  }

  sendAim(a: Aim, force = false) {
    if (!this.mesh) return;
    const t = Date.now();
    if (!force && t - this.lastAim < 55) return;
    this.lastAim = t;
    const relay = force || t - this.lastRelayAim > 450;
    let used = false;
    for (const p of this.mesh.peers.values()) {
      const direct = this.mesh.isDirect(p.peer);
      if (direct || relay) this.mesh.send({ k: 'aim', a }, { to: p.peer, fast: !force });
      used ||= !direct;
    }
    if (relay && used) this.lastRelayAim = t;
  }

  /* ------------------------------------------------------------- reações */

  react(n: number) {
    if (cleanEmote(n) === null || !this.showEmote(this.id, n)) return;
    this.mesh?.send({ k: 'emo', n });
    // Mesa com bot: ele também reage, do jeito dele.
    const s = this.state.value, b = this.isHost && s?.config.botTalk ? s.members.find((m) => m.bot && (s.match ? sideOf(s, m.id) !== null : s.seats.includes(m.id))) : null;
    const back = b ? botEmote(n, Math.random) : null;
    if (b && back !== null) setTimeout(() => { if (member(this.state.value!, b.id) && this.showEmote(b.id, back)) this.mesh?.send({ k: 'emo', n: back, as: b.id }); }, 900 + Math.random() * 1100);
  }

  private emoteAt = new Map<string, number>();
  private emoteNo = 0;
  /** Uma de cada vez por pessoa: insistir não enche a tela de ninguém. */
  private showEmote(by: string, n: number): boolean {
    const t = Date.now();
    if (t - (this.emoteAt.get(by) ?? 0) < EMOTE_GAP) return false;
    if (this.emoteAt.size > 100) this.emoteAt.clear();
    this.emoteAt.set(by, t);
    const e = { id: ++this.emoteNo, by, n, at: this.now() };
    this.emotes.value = [...this.emotes.value.slice(-8), e];
    setTimeout(() => { this.emotes.value = this.emotes.value.filter((q) => q !== e); }, EMOTE_MS);
    return true;
  }

  /* ---------------------------------------------------------------- rede */

  private onlineUsers(): Set<string> {
    const s = new Set([this.id]);
    for (const p of this.mesh?.peers.values() ?? []) s.add(p.user);
    return s;
  }

  private peersChanged() {
    const l: Record<string, { direct: boolean; rtt: number }> = {};
    for (const p of this.mesh!.peers.values()) {
      const d = !!p.link?.ready;
      if (!l[p.user] || d) l[p.user] = { direct: d, rtt: p.rtt };
      if (!this.greeted.has(p.peer)) {
        this.greeted.add(p.peer);
        this.mesh!.send({ k: 'prof', avatar: profile.value.avatar }, { to: p.peer });
      }
    }
    this.links.value = l;
    this.voice.peers(new Set(this.mesh!.peers.keys()));
    if (this.isHost) this.checkPresence();
  }
  private greeted = new Set<string>();

  private checkPresence() { this.mutate((d) => presence(d, this.onlineUsers(), this.now())); }

  /**
   * Posso acreditar neste estado? O anfitrião manda. Outra pessoa só assume se ele sumiu,
   * se ele mesmo já a reconhece ou, quando o anfitrião sou eu, se ninguém antes dela na
   * linha de sucessão continua me seguindo.
   */
  private trusted(p: Peer, r: RoomState): boolean {
    const s = this.state.value;
    if (!s) return r.host === p.user || !!member(r, p.user);
    if (p.user === s.host) return true;
    if (r.epoch > s.epoch + 1000) return false;
    if (this.isHost) {
      if (r.host !== p.user) return false;
      const line = successors(s), at = line.indexOf(p.user);
      return !line.some((id, k) => id !== p.user && (at < 0 || k < at) && this.mesh?.byUser(id)?.host === this.id);
    }
    const h = this.mesh?.byUser(s.host);
    // Sem anfitrião por perto, outro participante pode repassar a cópia dele.
    if (!h) return r.host === p.user || r.host === s.host;
    return r.host === p.user && h.host === p.user;
  }

  private rates = new Map<string, Bucket>();
  private busy(user: string) {
    let b = this.rates.get(user);
    if (!b) {
      if (this.rates.size > 200) this.rates.clear();
      this.rates.set(user, (b = new Bucket(45, 6)));
    }
    return !b.take(Date.now());
  }

  private receive(p: Peer, m: Msg) {
    const s = this.state.value;
    if (s?.banned.includes(p.user)) {
      if (this.isHost && m.k === 'want') this.mesh!.send({ k: 'kicked', id: p.user }, { to: p.peer });
      return;
    }
    switch (m.k) {
      case 'hb': {
        p.host = typeof m.h === 'string' ? m.h : undefined;
        if (!s) { this.want(); return; }
        this.voice.hear(p, member(s, p.user) ? m.v : 0);
        const same = m.e === s.epoch && m.r === s.rev && m.h === s.host;
        if (same) return;
        if (this.isHost) {
          const last = this.pushed.get(p.peer) ?? 0;
          if (Date.now() - last > 1200) { this.pushed.set(p.peer, Date.now()); this.publish(p.peer); }
        } else if (p.user === s.host || m.h === p.user || (m.e as number) > s.epoch) this.want(p.peer);
        return;
      }
      case 'want': {
        if (!s) return;
        const hostHere = this.isHost || !!this.mesh!.byUser(s.host);
        if (this.isHost || s.host === p.user || !hostHere) this.publish(p.peer);
        return;
      }
      case 'state': {
        const r = cleanState(m.s, this.code);
        if (!r || !this.trusted(p, r)) return;
        if (!this.rtts.length && r.host === p.user && Number.isFinite(m.now)) this.offset = (m.now as number) - Date.now();
        if (s && this.isHost && !newer(r, s)) { if (r.host !== this.id) this.publish(p.peer); return; }
        this.adopt(r);
        return;
      }
      case 'int': {
        if (!this.isHost || typeof m.iid !== 'string' || m.iid.length > 40) return;
        const iid = `${p.user}/${m.iid}`;
        if (!this.done.has(iid)) {
          if (this.busy(p.user)) return;
          const i = cleanIntent(m.i);
          const err = !i ? 'pedido inválido' : this.mutate((d) => {
            // Quem manda intenção está presente, mesmo que o aviso de queda tenha chegado antes.
            presence(d, this.onlineUsers(), this.now());
            return reduce(d, p.user, i, this.now(), Math.random);
          });
          this.done.set(iid, err);
          if (this.done.size > 400) this.done.delete(this.done.keys().next().value!);
          if (!err && i?.t === 'kick') this.mesh!.send({ k: 'kicked', id: i.id });
        }
        this.mesh!.send({ k: 'ack', iid: m.iid, err: this.done.get(iid) }, { to: p.peer });
        return;
      }
      case 'ack':
        if (p.user === s?.host && this.outbox.delete(m.iid as string) && typeof m.err === 'string') this.onError(m.err.slice(0, 120));
        return;
      case 'prof':
        if (isPhoto(m.avatar) && (p.user in this.photos.value || Object.keys(this.photos.value).length < 60)) this.photos.value = { ...this.photos.value, [p.user]: m.avatar };
        return;
      case 'aim': {
        const g = s?.match;
        const a = cleanAim(m.a);
        if (!g || !a) return;
        const turn = g.players[g.game.pending?.who ?? g.game.turn];
        if (p.user === turn || p.user === s!.host) this.aim = { aim: a, at: Date.now() };
        return;
      }
      case 'vsig':
        if (s && member(s, p.user)) void this.voice.signal(p, m);
        return;
      case 'emo': {
        const n = cleanEmote(m.n);
        if (n === null || !s) return;
        // Só o anfitrião fala pelos bots, e só pelos que existem.
        const by = m.as === undefined ? p.user : p.user === s.host && typeof m.as === 'string' && member(s, m.as)?.bot ? m.as : null;
        if (by && member(s, by)) this.showEmote(by, n);
        return;
      }
      case 'ping':
        this.mesh!.send({ k: 'pong', t: m.t, now: this.now() }, { to: p.peer });
        return;
      case 'pong': {
        const rtt = Date.now() - (m.t as number);
        if (!(rtt >= 0 && rtt < 60000) || !Number.isFinite(m.now)) return;
        p.rtt = p.rtt ? p.rtt * 0.7 + rtt * 0.3 : rtt;
        if (s && p.user === s.host && !this.isHost) {
          this.rtts.push({ rtt, off: (m.now as number) + rtt / 2 - Date.now() });
          if (this.rtts.length > 8) this.rtts.shift();
          this.offset = this.rtts.reduce((a, b) => (b.rtt < a.rtt ? b : a)).off;
        }
        return;
      }
      case 'kicked':
        if (m.id === this.id && p.user === s?.host) { this.status.value = 'kicked'; this.shutdown(); }
        return;
      case 'bye':
        if (m.leave && this.isHost) this.mutate((d) => reduce(d, p.user, { t: 'leave' }, this.now(), Math.random));
        return;
    }
  }

  kick(id: string) {
    if (!this.isHost) return;
    this.mesh?.send({ k: 'kicked', id });
    this.dispatch({ t: 'kick', id });
  }

  private want(peer?: string) {
    if (Date.now() - this.wanted < 700) return;
    this.wanted = Date.now();
    this.mesh?.send({ k: 'want' }, { to: peer });
  }

  /* --------------------------------------------------------------- tempo */

  private tick() {
    const t = Date.now();
    const s = this.state.value;
    if (!s) { this.waitForRoom(t); return; }

    for (const [iid, p] of this.outbox) {
      if (t - p.at < 1500) continue;
      p.at = t;
      if (++p.tries > 9) {
        this.outbox.delete(iid);
        if (p.i.t !== 'join') this.onError('Sem resposta do anfitrião. Tentando reconectar.');
        continue;
      }
      this.sendIntent(iid, p.i);
    }

    if (this.isHost) {
      this.mutate((d) => {
        const a = presence(d, this.onlineUsers(), this.now());
        return tick(d, this.now(), Math.random) || a;
      });
      this.bot.step(this.state.value, this.now(), t);
      this.talk.step(this.state.value, this.now());
      return;
    }

    const h = this.mesh?.byUser(s.host);
    if (h) {
      this.hostLost = 0;
      if (t - this.lastPing > (this.rtts.length < 4 ? 600 : 5000)) {
        this.lastPing = t;
        this.mesh!.send({ k: 'ping', t }, { to: h.peer });
      }
      if (this.everMember && !member(s, this.id)) this.join();
      return;
    }
    this.hostLost ||= t;
    // Sucessão: o membro mais antigo ainda presente assume; os seguintes esperam a vez.
    const here = this.onlineUsers();
    const line = successors(s).filter((id) => here.has(id) || id === this.id);
    const idx = Math.max(0, line.indexOf(this.id));
    if (t - this.hostLost > HOST_GRACE + idx * 3500) {
      this.rtts = [];
      this.becomeHost(s);
    }
  }

  private waitForRoom(t: number) {
    if (this.status.value === 'closed' || this.status.value === 'kicked') return;
    const up = this.relays.value > 0;
    const waited = t - (this.netAt || this.born);
    this.connectedAt ||= up ? t : 0;
    const since = this.connectedAt ? t - this.connectedAt : 0;
    if (up && t - this.wanted > 1000) this.want();
    // Dono da sala (ou quem tem a cópia salva) reabre a mesa se ninguém responder.
    if (this.o.creator && !this.saved) return this.becomeHost(null);
    if (this.saved && (since > 4500 || waited > 14000)) return this.becomeHost(this.saved);
    if (!this.saved && (since > 6000 || waited > 14000) && this.status.value === 'connecting') this.status.value = 'empty';
  }
  private connectedAt = 0;

  /* ----------------------------------------------------------------- bot */

  private bot = new BotDriver({
    act: (who, i) => this.mutate((d) => reduce(d, who, i, this.now(), Math.random)),
    aim: (a) => { this.aim = { aim: a, at: Date.now() }; this.sendAim(a, true); },
    spawn: () => new Worker(new URL('../ai/worker.ts', import.meta.url), { type: 'module' }),
    seed: () => Math.floor(Math.random() * 2 ** 31),
  });

  private talk = new BotTalk({ act: (who, i) => this.mutate((d) => reduce(d, who, i, this.now(), Math.random)), rand: Math.random });

  /* --------------------------------------------------------------- saída */

  private shutdown() {
    this.stopTick();
    clearTimeout(this.saveTimer);
    removeEventListener('pagehide', this.bye);
    this.bot.dispose();
    this.voice.dispose();
    this.mesh?.close(false);
    this.mesh = null;
  }

  /** Sai de propósito: passa o comando adiante e não segura a vaga. */
  leave() {
    const s = this.state.value;
    if (s && this.isHost && this.mesh) {
      const d = structuredClone(s);
      reduce(d, this.id, { t: 'leave' }, this.now(), Math.random);
      const here = this.onlineUsers();
      const next = successors(d).find((id) => id !== this.id && here.has(id));
      if (next) {
        d.host = next;
        d.epoch++;
        d.rev++;
        this.mesh.send({ k: 'state', s: d, now: this.now() });
      }
    }
    this.mesh?.close(true);
    this.mesh = null;
    this.shutdown();
    this.status.value = 'closed';
    try { localStorage.removeItem(saveKey(this.code)); } catch { /* sem armazenamento */ }
  }
}
