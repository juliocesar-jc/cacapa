import { signal } from '@preact/signals';
import { CLOTH_LIST, CUE_LIST, HALL_LIST, type Cloth, type Hall, type PlayerCue } from '../render/look';
import { createIdentity, loadIdentity, type Identity, type StoredKey } from '../net/keys';

export interface Profile { nick: string; hue: number; avatar: string; cue: PlayerCue }

const read = <T,>(k: string, d: T): T => {
  try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; }
};
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* cota ou modo privado */ } };

export const profile = signal<Profile>(read('cacapa.perfil', { nick: '', hue: Math.floor(Math.random() * 360), avatar: '', cue: '' as PlayerCue }));
// Cada um começa com um taco sorteado, para dois amigos não saírem iguais, e ele fica até a pessoa trocar.
if (!CUE_LIST.includes(profile.value.cue)) saveProfile({ cue: CUE_LIST[Math.floor(Math.random() * CUE_LIST.length)] });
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
  /** Última mesa que montei: vale para a próxima que eu abrir. */
  cloth: Cloth;
  hall: Hall;
  /** Não abre canal direto: os outros não veem meu IP, mas a mesa fica mais lenta. */
  hideIp: boolean;
  /** Volume da voz dos outros. */
  voice: number;
  /** Vibração nos momentos que pedem confirmação na mão. */
  haptics: boolean;
}
export const settings = signal<Settings>(read('cacapa.ajustes', {
  sfx: 0.8, music: 0.55, speaker: true, radioOn: true, quality: 'auto', shotCam: 'segue', sensitivity: 1, hints: true, cloth: 'verde', hall: 'boteco', hideIp: false, voice: 1, haptics: true,
}));
if (!CLOTH_LIST.includes(settings.value.cloth) || !HALL_LIST.includes(settings.value.hall)) settings.value = { ...settings.value, cloth: 'verde', hall: 'boteco' };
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

/**
 * Identidade estável por navegador, para reconhecer quem volta depois de cair.
 * Uma segunda aba do mesmo navegador recebe outra identidade (Web Locks detecta).
 */
export async function identity(): Promise<Identity> {
  const hold = (id: string) => new Promise<boolean>((res) => {
    if (!navigator.locks) return res(true);
    void navigator.locks.request('cacapa-id-' + id, { ifAvailable: true }, (l) => {
      res(!!l);
      return l ? new Promise<void>(() => { /* segura até a aba fechar */ }) : undefined;
    });
  });
  // Sem criptografia (http fora do localhost) só dá para jogar contra o bot: um id qualquer serve.
  if (!globalThis.crypto?.subtle) return { id: 'local', pub: '', key: null as unknown as CryptoKey };
  try {
    const list = JSON.parse(localStorage.getItem('cacapa.chaves') ?? '[]') as StoredKey[];
    const pool = Array.isArray(list) ? list.filter((x) => typeof x?.id === 'string' && x.jwk) : [];
    const use = async (k: StoredKey) => { const who = await loadIdentity(k); sessionStorage.setItem('cacapa.id', k.id); return who; };
    const tab = pool.find((k) => k.id === sessionStorage.getItem('cacapa.id'));
    // Ao recarregar, a trava da página anterior pode levar um instante para soltar.
    for (let i = 0; tab && i < 4; i++) {
      if (await hold(tab.id)) return await use(tab);
      await new Promise((r) => setTimeout(r, 120));
    }
    // Aba nova: a primeira identidade deste navegador que nenhuma outra aba esteja usando.
    for (const k of pool) if (await hold(k.id)) return await use(k);
    const { who, stored } = await createIdentity();
    localStorage.setItem('cacapa.chaves', JSON.stringify([...pool, stored].slice(-8)));
    localStorage.removeItem('cacapa.ids');
    await hold(who.id);
    sessionStorage.setItem('cacapa.id', who.id);
    return who;
  } catch {
    return (await createIdentity()).who;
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
