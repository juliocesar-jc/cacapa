/** Salões: piso, parede e luz. A mesa e a jogada são as mesmas; muda o lugar. */
import * as THREE from 'three';
import type { Hall } from './look';
import { caquinhoTexture, concreteTexture, nightWallTexture, panelTexture, plankTexture, wallTexture } from './textures';

interface Mood {
  floor: () => { map: THREE.Texture; rough: THREE.Texture | null; color: string; roughness: number };
  wall: (repeat: number) => THREE.Texture;
  wallColor: string;
  /** Luzes de canto: cor e força. */
  warm: [string, number]; cool: [string, number];
  sky: string; ground: string; fill: number;
  lamp: string; shade: string; fog: string; neon: boolean;
}
export const MOODS: Record<Hall, Mood> = {
  boteco: {
    floor: () => { const c = caquinhoTexture(); return { map: c.map, rough: c.rough, color: '#8d7f78', roughness: 1 }; },
    wall: wallTexture, wallColor: '#b5aca0', warm: ['#ff9a3c', 3.2], cool: ['#5fb7c9', 2.2], sky: '#ffdcae', ground: '#3a1c10', fill: 0.3, lamp: '#ffe9c9', shade: '#14402c', fog: '#0d0906', neon: false,
  },
  clube: {
    floor: () => ({ map: plankTexture(), rough: null, color: '#a08672', roughness: 0.42 }),
    wall: panelTexture, wallColor: '#c4b8a8', warm: ['#ffb765', 3.8], cool: ['#ffcf94', 2.4], sky: '#ffe3bd', ground: '#2a150c', fill: 0.34, lamp: '#fff0d6', shade: '#7c5a22', fog: '#0b0705', neon: false,
  },
  noite: {
    floor: () => ({ map: concreteTexture(), rough: null, color: '#77798a', roughness: 0.34 }),
    wall: nightWallTexture, wallColor: '#a9a6c0', warm: ['#ff2f7d', 7.5], cool: ['#22c3ff', 7], sky: '#8f9cff', ground: '#1a0f26', fill: 0.34, lamp: '#f4efff', shade: '#17181f', fog: '#07060d', neon: true,
  },
};

/** Letreiro e tubos de neon do salão "Noite". */
export function neonSign(floorY: number): THREE.Group {
  const g = new THREE.Group();
  const glow = (c: string, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });
  const pink = glow('#ff3d86', 2.2), blue = glow('#35c8ff', 2.2);
  const tube = (pts: [number, number][], m: THREE.Material, closed = false) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), closed, 'catmullrom', 0.05);
    return new THREE.Mesh(new THREE.TubeGeometry(c, 60, 0.014, 8, closed), m);
  };
  // Triângulo de bolas e um taco atravessado.
  const sign = new THREE.Group();
  sign.add(tube([[-0.34, -0.26], [0.34, -0.26], [0, 0.34]], pink, true));
  for (const [x, y] of [[0, 0.12], [-0.09, -0.04], [0.09, -0.04], [-0.17, -0.18], [0, -0.18], [0.17, -0.18]]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.009, 8, 28), blue);
    r.position.set(x, y, 0);
    sign.add(r);
  }
  sign.add(tube([[-0.62, -0.42], [0.62, 0.42]], blue));
  sign.position.set(-2.3, floorY + 1.95, -3.66);
  g.add(sign);
  for (const [z, m] of [[-3.68, pink], [3.68, blue]] as const) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.022, 0.022), m);
    bar.position.set(0, floorY + 0.1, z);
    g.add(bar);
  }
  return g;
}
