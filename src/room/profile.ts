import { signal } from '@preact/signals';

export interface Profile { nick: string; hue: number; avatar: string }

const read = <T,>(k: string, d: T): T => {
  try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; }
};
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* cota ou modo privado */ } };

export const profile = signal<Profile>(read('cacapa.perfil', { nick: '', hue: Math.floor(Math.random() * 360), avatar: '' }));
export function saveProfile(p: Partial<Profile>) {
  profile.value = { ...profile.value, ...p };
  write('cacapa.perfil', profile.value);
}

export interface Settings {
  sfx: number;
  music: number;
  speaker: boolean;
  radioOn: boolean;
  quality: 'auto' | 'baixa' | 'media' | 'alta';
  shotCam: 'segue' | 'topo' | 'fica';
  sensitivity: number;
  hints: boolean;
  cloth: 'verde' | 'azul' | 'vinho';
}
export const settings = signal<Settings>(read('cacapa.ajustes', {
  sfx: 0.8, music: 0.55, speaker: true, radioOn: true, quality: 'auto', shotCam: 'segue', sensitivity: 1, hints: true, cloth: 'verde',
}));
export function saveSettings(p: Partial<Settings>) {
  settings.value = { ...settings.value, ...p };
  write('cacapa.ajustes', settings.value);
}

/** Últimas músicas que coloquei, para repetir com um toque. */
export interface Recent { vid: string; title: string }
export const recents = signal<Recent[]>(((v) => (Array.isArray(v.list) ? v.list.filter((q) => q && /^[\w-]{11}$/.test(q.vid)).slice(0, 12) : []))(read('cacapa.musicas', { list: [] as Recent[] })));
export function addRecent(r: Recent) {
  recents.value = [{ vid: r.vid, title: r.title.slice(0, 120) }, ...recents.value.filter((q) => q.vid !== r.vid)].slice(0, 12);
  write('cacapa.musicas', { list: recents.value });
}

const token = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join('');

/**
 * Identidade estável por navegador, para reconhecer quem volta depois de cair.
 * Uma segunda aba do mesmo navegador recebe outra identidade (Web Locks detecta).
 */
export async function identity(): Promise<string> {
  const hold = (id: string) => new Promise<boolean>((res) => {
    if (!navigator.locks) return res(true);
    void navigator.locks.request('cacapa-id-' + id, { ifAvailable: true }, (l) => {
      res(!!l);
      return l ? new Promise<void>(() => { /* segura até a aba fechar */ }) : undefined;
    });
  });
  try {
    const use = (id: string) => { sessionStorage.setItem('cacapa.id', id); return id; };
    const tab = sessionStorage.getItem('cacapa.id');
    // Ao recarregar, a trava da página anterior pode levar um instante para soltar.
    for (let i = 0; tab && i < 4; i++) {
      if (await hold(tab)) return tab;
      await new Promise((r) => setTimeout(r, 120));
    }
    // Aba nova: a primeira identidade deste navegador que nenhuma outra aba esteja usando.
    const pool = (JSON.parse(localStorage.getItem('cacapa.ids') ?? '[]') as string[]).filter((x) => /^p[0-9a-z]{15}$/.test(x));
    for (const id of pool) if (await hold(id)) return use(id);
    const id = 'p' + token(15);
    localStorage.setItem('cacapa.ids', JSON.stringify([...pool, id].slice(0, 8)));
    await hold(id);
    return use(id);
  } catch {
    return 'p' + token(15);
  }
}

/** Reduz a foto para um quadrado pequeno: ela viaja direto entre os jogadores. */
export async function shrinkPhoto(file: Blob): Promise<string> {
  const img = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const s = Math.min(img.width, img.height);
  c.getContext('2d')!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
  return c.toDataURL('image/jpeg', 0.82);
}

export const isPhoto = (v: unknown): v is string =>
  typeof v === 'string' && v.length < 60000 && (v === '' || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v));
