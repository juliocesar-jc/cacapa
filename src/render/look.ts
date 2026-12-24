/** O que dá para escolher na aparência. Só nomes e cores: serve à regra da sala, à rede e à interface. */
export const CLOTHS = { verde: '#177a4c', azul: '#1b5f93', vinho: '#5c1728', grafite: '#3d454d', terracota: '#a34c27', roxo: '#54397e' } as const;
export type Cloth = keyof typeof CLOTHS;
export const CLOTH_LIST = Object.keys(CLOTHS) as Cloth[];
export const CLOTH_NAMES: Record<Cloth, string> = { verde: 'Verde', azul: 'Azul', vinho: 'Vinho', grafite: 'Grafite', terracota: 'Terracota', roxo: 'Roxo' };

export type Hall = 'boteco' | 'clube' | 'noite';
export const HALL_LIST: readonly Hall[] = ['boteco', 'clube', 'noite'];
export const HALL_NAMES: Record<Hall, [string, string]> = {
  boteco: ['Boteco', 'Caquinho no chão, azulejo na parede e luz quente'],
  clube: ['Clube', 'Lambri de madeira, parede verde e tábua corrida'],
  noite: ['Noite', 'Parede escura, cimento queimado e neon'],
};

/** Tacos para as pessoas. Os bots têm os deles. */
export const CUE_LIST = ['vinho', 'petroleo', 'marfim', 'rubi', 'esmeralda', 'meianoite'] as const;
export type PlayerCue = (typeof CUE_LIST)[number];
export type CueStyle = PlayerCue | 'iniciante' | 'boteco' | 'clube' | 'profissional' | 'baianinho';
export const ALL_CUES: readonly CueStyle[] = [...CUE_LIST, 'iniciante', 'boteco', 'clube', 'profissional', 'baianinho'];
export const CUE_NAMES: Record<PlayerCue, string> = { vinho: 'Vinho', petroleo: 'Petróleo', marfim: 'Marfim', rubi: 'Rubi', esmeralda: 'Esmeralda', meianoite: 'Meia-noite' };

type RGB = readonly [number, number, number];
export interface CueLook { dark: RGB; veneers: readonly string[]; point: RGB; wrap: string; fleck: string; metal: string }
/** Dá para saber de quem é a tacada só de olhar o taco. */
export const STYLES: Record<CueStyle, CueLook> = {
  vinho: { dark: [74, 22, 18], veneers: ['#e9d7ae', '#1d1512', '#c8973f'], point: [214, 170, 112], wrap: '#17201c', fleck: '#d9d2bd', metal: '#d2a552' },
  petroleo: { dark: [14, 46, 56], veneers: ['#efe4c8', '#0c1c22', '#d2693a'], point: [222, 186, 132], wrap: '#101517', fleck: '#8fb7bd', metal: '#c9ccca' },
  marfim: { dark: [226, 212, 184], veneers: ['#7a1f24', '#1c1613', '#b98a3c'], point: [92, 48, 26], wrap: '#efe6d2', fleck: '#8d7a5c', metal: '#c79a48' },
  rubi: { dark: [142, 16, 34], veneers: ['#f4e9d2', '#1a0d10', '#e0b64e'], point: [30, 18, 18], wrap: '#1a1012', fleck: '#d9455a', metal: '#e2c26a' },
  esmeralda: { dark: [10, 92, 62], veneers: ['#f3e8c8', '#0a1d16', '#d9a63f'], point: [226, 192, 134], wrap: '#0f1c17', fleck: '#59b98d', metal: '#dcb95c' },
  meianoite: { dark: [20, 22, 58], veneers: ['#cfd6ee', '#0b0c1c', '#8a63d8'], point: [70, 76, 128], wrap: '#0d0e1c', fleck: '#8f97d6', metal: '#d4d9e6' },
  iniciante: { dark: [150, 98, 52], veneers: ['#7a4a22'], point: [196, 146, 88], wrap: '#5a3b24', fleck: '#a98a63', metal: '#a08a66' },
  boteco: { dark: [58, 30, 17], veneers: ['#e3c25a', '#2c6b45'], point: [186, 120, 62], wrap: '#2a1a12', fleck: '#c9b07c', metal: '#b98a3c' },
  clube: { dark: [22, 58, 40], veneers: ['#f1e7cf', '#d0a94f'], point: [226, 192, 140], wrap: '#13211a', fleck: '#e4dcc4', metal: '#d8b25c' },
  profissional: { dark: [20, 21, 24], veneers: ['#d9dde0', '#c22f2a'], point: [52, 55, 62], wrap: '#0c0d0f', fleck: '#6f767d', metal: '#dfe3e6' },
  baianinho: { dark: [24, 18, 14], veneers: ['#f3c63c', '#1f8a52', '#f3ead2'], point: [232, 174, 58], wrap: '#1b1510', fleck: '#f0c753', metal: '#f2c24a' },
};
