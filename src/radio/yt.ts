/** Player do YouTube que segue o relógio da sala. Usado na página do jogo e na janela da rádio. */
import type { Radio } from '../room/state';

interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds: number }): void;
  playVideo(): void; pauseVideo(): void; stopVideo(): void;
  seekTo(s: number, ahead: boolean): void;
  setVolume(v: number): void; unMute(): void;
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number;
  getVideoData?(): { title?: string; video_id?: string };
  destroy(): void;
}
declare global { interface Window { YT?: { Player: new (el: HTMLElement, o: object) => YTPlayer }; onYouTubeIframeAPIReady?: () => void } }

let api: Promise<void> | null = null;
function loadApi(): Promise<void> {
  return (api ??= new Promise((res, rej) => {
    if (window.YT?.Player) return res();
    window.onYouTubeIframeAPIReady = () => res();
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { api = null; s.remove(); rej(new Error('api')); };
    document.head.append(s);
  }));
}

export interface YtEvents {
  ended(id: string): void;
  error(id: string, code: number): void;
  info(id: string, title: string, dur: number): void;
  /** 'blocked' = o navegador exige um toque antes de tocar com som. */
  status(s: 'idle' | 'playing' | 'paused' | 'blocked' | 'offline'): void;
}

export class YtSync {
  private p: YTPlayer | null = null;
  private ready = false;
  private making = false;
  /** Quando o player atual começou a carregar, e quantas vezes seguidas ele não respondeu. */
  private madeAt = 0;
  private fails = 0;
  private radio: Radio | null = null;
  private loaded = '';
  private loadedAt = 0;
  private volume = 50;
  private timer: ReturnType<typeof setInterval>;
  private dead = false;
  private seeks = 0;

  constructor(private host: HTMLElement, private now: () => number, private on: YtEvents) {
    this.timer = setInterval(() => this.follow(), 1000);
  }

  set(r: Radio | null) { this.radio = r; this.follow(); }

  setVolume(v: number) {
    const n = Math.round(Math.max(0, Math.min(1, v)) * 100);
    if (n === this.volume) return;
    this.volume = n;
    if (this.ready) this.p!.setVolume(n);
  }

  /** Posição atual do vídeo em segundos. */
  get position() { return this.ready ? this.p!.getCurrentTime() : -1; }

  /** Chamado dentro de um gesto do usuário. */
  resume() { if (this.ready && this.radio?.current && this.radio.pausedAt === null) { this.p!.unMute(); this.p!.playVideo(); } }

  private async make() {
    if (this.making || this.p) return;
    this.making = true;
    try { await loadApi(); } catch { this.on.status('offline'); return; } finally { this.making = false; }
    if (this.dead) return;
    this.madeAt = Date.now();
    const el = document.createElement('div');
    this.host.replaceChildren(el);
    this.p = new window.YT!.Player(el, {
      width: '100%', height: '100%', host: 'https://www.youtube-nocookie.com',
      playerVars: { autoplay: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
      events: {
        onReady: () => { this.ready = true; this.fails = 0; this.p!.setVolume(this.volume); this.follow(); },
        onStateChange: (e: { data: number }) => this.state(e.data),
        onError: (e: { data: number }) => { const c = this.radio?.current; if (c && c.id === this.loaded) this.on.error(c.id, e.data); },
      },
    });
  }

  private state(s: number) {
    const c = this.radio?.current;
    if (!c || c.id !== this.loaded) return;
    if (s === 0) this.on.ended(c.id);
    if (s === 1) {
      this.on.status('playing');
      const d = this.p!.getDuration(), t = this.p!.getVideoData?.()?.title ?? '';
      if (d > 0 && (!c.dur || !c.title)) this.on.info(c.id, t, d);
    }
  }

  private follow() {
    const r = this.radio, c = r?.current;
    if (this.dead) return;
    if (!c) {
      if (this.loaded && this.ready) { this.p!.stopVideo(); this.loaded = ''; }
      this.on.status('idle');
      return;
    }
    if (!this.p) { void this.make(); return; }
    if (!this.ready) {
      // O quadro do YouTube pode falhar ao carregar sem avisar: descarta e tenta de novo, com espera crescente.
      if (Date.now() - this.madeAt > Math.min(30000, 8000 + this.fails * 4000)) {
        this.fails++;
        this.on.status('offline');
        try { this.p.destroy(); } catch { /* nem chegou a existir */ }
        this.p = null;
        this.loaded = '';
      }
      return;
    }
    const want = Math.max(0, ((r!.pausedAt ?? this.now()) - r!.startedAt) / 1000);
    if (this.loaded !== c.id) {
      this.loaded = c.id;
      this.loadedAt = Date.now();
      this.seeks = 0;
      this.p.loadVideoById({ videoId: c.vid, startSeconds: want });
      return;
    }
    const st = this.p.getPlayerState();
    if (r!.pausedAt !== null) {
      if (st === 1 || st === 3) this.p.pauseVideo();
      this.on.status('paused');
      return;
    }
    if (st === 2 || st === 5 || st === -1) {
      this.p.playVideo();
      if (Date.now() - this.loadedAt > 4000) this.on.status('blocked');
      return;
    }
    if (st !== 1) return;
    const cur = this.p.getCurrentTime(), dur = this.p.getDuration();
    if (dur > 0 && want > dur - 0.5) return;
    // Tolerância cresce se o vídeo insiste em atrasar (anúncio, rede lenta).
    if (Math.abs(cur - want) > 1.5 + Math.min(6, this.seeks) && Date.now() - this.loadedAt > 2500) {
      this.seeks++;
      this.loadedAt = Date.now();
      this.p.seekTo(want + 0.25, true);
    }
  }

  destroy() {
    this.dead = true;
    clearInterval(this.timer);
    try { this.p?.destroy(); } catch { /* iframe já removido */ }
    this.p = null;
    this.host.replaceChildren();
  }
}

/** Seleções prontas, dos canais de quem gravou ou montou. Todas permitem tocar fora do YouTube. */
export const STATIONS: { vid: string; name: string; title: string }[] = [
  { vid: 'IjQy4iZWzzs', name: 'Samba de raiz', title: 'Pagode da Garagem ao vivo: roda de samba de raiz' },
  { vid: 'EMKupc9_FfM', name: 'Pagode 90', title: 'Pagode do Leleco: 1 hora de pagode 90 na praia' },
  { vid: '-kd8wWDR3MM', name: 'Blues de salão', title: 'Midnight Pool Hall Blues' },
  { vid: 'qxC8Mqv__9I', name: 'Jazz de sinuca', title: 'Vintage Pool Hall Jazz' },
  { vid: 'cekIPQbKiWA', name: 'MPB de barzinho', title: 'Voz e violão: MPB para barzinho' },
  { vid: 'zFfXdXA83bo', name: 'Modão', title: 'Modão na roça: sertanejo raiz' },
  { vid: '50t1EN9rqKk', name: 'Forró', title: '1 hora de forró pé de serra' },
  { vid: 'lTRiuFIWV54', name: 'Lo-fi', title: '1 A.M Study Session, Lofi Girl' },
];

/** Extrai os ids de vídeo de um texto com um ou mais links. */
export function parseVideos(text: string): string[] {
  const out: string[] = [];
  for (const w of text.trim().split(/[\s,]+/)) {
    let id = '';
    if (/^[\w-]{11}$/.test(w) && /[\d_A-Z-]/.test(w)) id = w;
    else {
      try {
        const u = new URL(/^https?:/i.test(w) ? w : 'https://' + w);
        const h = u.hostname.replace(/^(www|m|music)\./, '');
        if (h === 'youtu.be') id = u.pathname.slice(1, 12);
        else if (h === 'youtube.com' || h === 'youtube-nocookie.com') id = u.searchParams.get('v') ?? /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname)?.[1] ?? '';
      } catch { /* não é link */ }
    }
    if (/^[\w-]{11}$/.test(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

export async function videoTitle(vid: string): Promise<string> {
  try {
    const r = await fetch(`https://noembed.com/embed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + vid)}`, { signal: AbortSignal.timeout(5000), referrerPolicy: 'no-referrer' });
    return ((await r.json()) as { title?: string }).title ?? '';
  } catch { return ''; }
}
