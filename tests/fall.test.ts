import { describe, expect, it } from 'vitest';
import { stepFall, type Falling } from '../src/game/fall';
import { sampleTrack, simulate, type Sample } from '../src/physics/sim';
import { tableGeometry } from '../src/physics/table';

const g = tableGeometry('pool'), { R } = g.spec;
const out: Sample = { x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, st: 0 };

/** Encaçapa de verdade e segue a queda quadro a quadro, a 60 por segundo. */
function run(pocket: number, speed: number) {
  const p = g.pockets[pocket], l = Math.hypot(p.x, p.y), ux = p.x === 0 ? 0 : p.x / l, uy = p.x === 0 ? Math.sign(p.y) : p.y / l;
  const s = simulate('pool', [{ id: 0, x: p.mx - ux * 0.3, y: p.my - uy * 0.3 }], { dx: ux, dy: uy, speed, a: 0, b: 0, ce: 1, se: 0 });
  const e = s.events.find((q) => q.k === 'pocket');
  if (!e || e.k !== 'pocket') return null;
  const q = sampleTrack(s.tracks[0], e.t, out);
  const f: Falling = { x: q.x, y: q.y, z: q.z, vx: q.vx, vy: q.vy, vz: 0, wx: 0, wy: 0, wz: 0, pocket: e.p, age: 0, done: false, hits: 0 };
  const path = [{ x: f.x, y: f.y, z: f.z }];
  let frames = 0;
  for (; !f.done && frames < 200; frames++) { stepFall(f, 1 / 60, g, () => {}); path.push({ x: f.x, y: f.y, z: f.z }); }
  return { entry: Math.hypot(q.vx, q.vy), path, frames, f, p };
}

describe('queda na caçapa', () => {
  for (const pocket of [0, 1, 2, 4]) for (const speed of [0.35, 0.8, 1.6, 3.5, 7]) {
    it(`caçapa ${pocket}, taco a ${speed} m/s: entra sem parar nem pular`, () => {
      const r = run(pocket, speed);
      if (!r) return;
      const step = (i: number) => Math.hypot(r.path[i + 1].x - r.path[i].x, r.path[i + 1].y - r.path[i].y, r.path[i + 1].z - r.path[i].z);
      // Nenhum quadro anda mais do que a bola poderia, nem para no meio do ar.
      for (let i = 0; i < r.frames; i++) expect(step(i)).toBeLessThan((Math.max(r.entry, 0.2) + 2.2) / 60 + 0.012);
      for (let i = 1; i < r.frames - 1; i++) expect(step(i)).toBeGreaterThan(0.0012);
      // Só desce, e some depressa.
      for (let i = 0; i < r.frames; i++) expect(r.path[i + 1].z).toBeLessThan(r.path[i].z + 0.004);
      expect(r.frames).toBeLessThan(45);
      // Nunca atravessa o fundo do copo.
      for (const q of r.path) if (q.z < R) expect(Math.hypot(q.x - r.p.x, q.y - r.p.y)).toBeLessThan(r.p.r + 0.002);
    });
  }
});
