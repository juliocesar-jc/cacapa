import { describe, expect, it } from 'vitest';
import { firstContact, expNeg } from '../src/physics/math';
import { PHYS, simulate, strikeVelocity, St, hashBalls, sampleTrack, G, type BallPos, type Shot, type SimResult, type Sample } from '../src/physics/sim';
import { tableGeometry } from '../src/physics/table';

const g = tableGeometry('pool');
const { R, mass } = g.spec;
const shot = (ang: number, speed: number, a = 0, b = 0, el = 0): Shot => ({
  dx: Math.cos(ang), dy: Math.sin(ang), speed, a, b, ce: Math.cos(el), se: Math.sin(el),
});
const out: Sample = { x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, vx: 0, vy: 0, st: 0 };
const at = (r: SimResult, id: number, t: number) => ({ ...sampleTrack(r.tracks[r.ids.indexOf(id)], t, out) });
const rnd = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

export function rack15(gap = 1e-4, seed = 7): BallPos[] {
  const r = rnd(seed), balls: BallPos[] = [{ id: 0, x: g.headX, y: 0 }];
  let id = 1;
  for (let row = 0; row < 5; row++) for (let k = 0; k <= row; k++)
    balls.push({ id: id++, x: g.footX + row * (2 * R + gap) * 0.8660254037844386 + r() * gap * 0.2, y: (k - row / 2) * (2 * R + gap) + r() * gap * 0.2 });
  return balls;
}

describe('polinômios', () => {
  it('acha a primeira descida mesmo com várias raízes', () => {
    // -(t-1)(t-2)(t-3)(t-4)... positivo em (1,2)? f = (t-1)(t-2)(t-3)(t-4) desce em 1 e 3
    expect(firstContact(1, -10, 35, -50, 24, 10)).toBeCloseTo(1, 12);
    expect(firstContact(0, 0, 1, -3, 2, 10)).toBeCloseTo(1, 12);
    expect(firstContact(0, 0, 1, 0, 1, 10)).toBe(-1);
  });
  it('confere com varredura densa em casos aleatórios', () => {
    const r = rnd(3);
    for (let i = 0; i < 3000; i++) {
      const c = Array.from({ length: 5 }, () => r() * 4 - 2);
      c[4] = Math.abs(c[4]) + 0.01;
      const f = (t: number) => (((c[0] * t + c[1]) * t + c[2]) * t + c[3]) * t + c[4];
      const t = firstContact(c[0], c[1], c[2], c[3], c[4], 3);
      let scan = -1;
      for (let k = 0; k <= 3000; k++) if (f(k / 1000) <= 0) { scan = k / 1000; break; }
      if (t >= 0) { expect(Math.abs(f(t))).toBeLessThan(1e-9); if (scan >= 0) expect(t).toBeLessThanOrEqual(scan + 1e-9); }
      else expect(scan).toBe(-1);
    }
  });
  it('exponencial', () => { for (const x of [0, 0.1, 1, 5, 20]) expect(expNeg(x)).toBeCloseTo(Math.exp(-x), 10); });
});

describe('pano e taco', () => {
  it('bola batida no centro desliza e passa a rolar a 5/7 da velocidade', () => {
    const v0 = strikeVelocity(shot(0, 1), R, mass).vx;
    const r = simulate('pool', [{ id: 0, x: -1, y: 0 }], shot(0, 1));
    const roll = r.tracks[0].find((s) => s.st === St.Roll)!;
    expect(roll.vx / v0).toBeCloseTo(5 / 7, 6);
    expect(roll.t).toBeCloseTo((2 * v0) / (7 * PHYS.muSlide * G), 6);
  });
  it('rolamento natural com contato 2/5 R acima do centro não desliza', () => {
    const r = simulate('pool', [{ id: 0, x: -1, y: 0 }], shot(0, 0.6, 0, 0.4));
    expect(r.tracks[0].filter((s) => s.st === St.Slide && s.t > 0).length).toBe(0);
  });
  it('taco elevado com efeito lateral faz a curva do massé', () => {
    const r = simulate('pool', [{ id: 0, x: -0.6, y: 0 }], shot(0, 2, 0.4, 0, 0.9));
    const p = at(r, 0, 0.6);
    expect(Math.abs(p.y)).toBeGreaterThan(0.02);
    expect(p.y).toBeLessThan(0); // efeito à direita curva para a direita (-y)
  });
  it('salto passa por cima de uma bola', () => {
    const r = simulate('pool', [{ id: 0, x: -0.5, y: 0 }, { id: 1, x: -0.2, y: 0 }], shot(0, 4.2, 0, 0, 0.75));
    const firstHit = r.events.find((e) => e.k === 'bb');
    expect(firstHit === undefined || firstHit.t > 0.5).toBe(true);
  });
});

describe('colisões', () => {
  const line = (d: number): BallPos[] => [{ id: 0, x: -d, y: 0 }, { id: 1, x: 0, y: 0 }];
  it('chapada de bola parada: stun para a branca', () => {
    // De perto e no centro, chega deslizando: a branca quase morre no lugar.
    const r = simulate('pool', line(0.12), shot(0, 2));
    const hit = r.events.find((e) => e.k === 'bb')!;
    const c = at(r, 0, hit.t + 1e-6), o = at(r, 1, hit.t + 1e-6);
    expect(c.vx / o.vx).toBeLessThan(0.05);
    expect(at(r, 0, 0.9).x - at(r, 0, hit.t).x).toBeLessThan(0.2);
  });
  it('puxada volta e seguida avança', () => {
    const draw = simulate('pool', line(0.4), shot(0, 2.4, 0, -0.45));
    const follow = simulate('pool', line(0.4), shot(0, 2.4, 0, 0.45));
    const h1 = draw.events.find((e) => e.k === 'bb')!, h2 = follow.events.find((e) => e.k === 'bb')!;
    expect(at(draw, 0, h1.t + 0.8).x).toBeLessThan(-0.25);
    expect(at(follow, 0, h2.t + 0.4).x).toBeGreaterThan(0.1);
  });
  it('separação de ~90 graus no stun', () => {
    const off = R; // meia bola
    const r = simulate('pool', [{ id: 0, x: -0.15, y: 0 }, { id: 1, x: 0, y: off }], shot(0, 3));
    const h = r.events.find((e) => e.k === 'bb')!;
    const a = at(r, 0, h.t + 1e-7), b = at(r, 1, h.t + 1e-7);
    const ang = (Math.acos((a.vx * b.vx + a.vy * b.vy) / Math.hypot(a.vx, a.vy) / Math.hypot(b.vx, b.vy)) * 180) / Math.PI;
    expect(ang).toBeGreaterThan(80);
    expect(ang).toBeLessThan(93);
  });
  it('throw: efeito lateral desvia a bola objeto em alguns graus', () => {
    const r = simulate('pool', line(0.15), shot(0, 0.8, 0.4, 0));
    const h = r.events.find((e) => e.k === 'bb')!;
    const b = at(r, 1, h.t + 1e-7);
    const deg = Math.abs((Math.atan2(b.vy, b.vx) * 180) / Math.PI);
    expect(deg).toBeGreaterThan(0.8);
    expect(deg).toBeLessThan(6);
  });
  it('nunca ganha energia e conserva momento bola a bola', () => {
    const r = simulate('pool', [{ id: 0, x: -0.3, y: 0 }, { id: 1, x: 0, y: 0.02 }], shot(0, 3, 0.2, 0.1));
    const h = r.events.find((e) => e.k === 'bb')!;
    const a0 = at(r, 0, h.t - 1e-9), a = at(r, 0, h.t + 1e-9), b = at(r, 1, h.t + 1e-9);
    expect(a.vx + b.vx).toBeCloseTo(a0.vx, 5);
    expect(a.vy + b.vy).toBeCloseTo(a0.vy, 5);
    expect(Math.hypot(a.vx, a.vy) ** 2 + Math.hypot(b.vx, b.vy) ** 2).toBeLessThanOrEqual(Math.hypot(a0.vx, a0.vy) ** 2);
  });
});

describe('contato simultâneo', () => {
  it('bola colada: a de trás leva a tacada, a branca para e nada gera energia', () => {
    const r = simulate('pool', [{ id: 0, x: -0.2, y: 0 }, { id: 1, x: 0, y: 0 }, { id: 2, x: 2 * R + 1e-5, y: 0 }], shot(0, 2));
    const h = r.events.find((e) => e.k === 'bb')!;
    const v = [0, 1, 2].map((i) => at(r, i, h.t + 0.004).vx);
    expect(v[2]).toBeGreaterThan(v[1] * 5);
    expect(v[0] ** 2 + v[1] ** 2 + v[2] ** 2).toBeLessThan(at(r, 0, h.t - 1e-4).vx ** 2);
  });
  it('a saída espalha o triângulo inteiro', () => {
    let moved = 0;
    for (let i = 0; i < 20; i++) {
      const start = rack15(1e-4, i + 3);
      const r = simulate('pool', start, shot(0, 8.4));
      moved += start.filter((b) => { const f = r.final.find((q) => q.id === b.id); return !f || Math.hypot(f.x - b.x, f.y - b.y) > 0.1; }).length;
    }
    expect(moved / 20).toBeGreaterThan(14);
  });
});

describe('tabelas', () => {
  it('perde velocidade de forma realista e espelha o ângulo', () => {
    const r = simulate('pool', [{ id: 0, x: 0.3, y: 0 }], shot(0, 1.5, 0, 0.4));
    const h = r.events.find((e) => e.k === 'bc')!;
    const vin = at(r, 0, h.t - 1e-7).vx, roll = r.tracks[0].find((s) => s.t > h.t && s.st === St.Roll)!;
    const ratio = Math.abs(roll.vx) / vin;
    expect(ratio).toBeGreaterThan(0.45);
    expect(ratio).toBeLessThan(0.8);
  });
  it('efeito lateral abre ou fecha o ângulo de saída', () => {
    const o = (a: number) => {
      const r = simulate('pool', [{ id: 0, x: 0.8, y: 0 }], shot(0, 1.5, a, 0));
      const h = r.events.find((e) => e.k === 'bc')!;
      return at(r, 0, h.t + 1e-6).vy;
    };
    expect(o(0.45)).toBeLessThan(-0.1); // efeito à direita volta para a direita do jogador (-y)
    expect(o(-0.45)).toBeCloseTo(-o(0.45), 6);
    expect(Math.abs(o(0))).toBeLessThan(1e-9);
  });
  it('tacada máxima percorre uma distância plausível', () => {
    const r = simulate('pool', [{ id: 0, x: 0, y: 0.3 }], shot(0, 8.6, 0, 0.1));
    const rails = r.events.filter((e) => e.k === 'bc').length;
    expect(rails).toBeGreaterThanOrEqual(4);
    expect(rails).toBeLessThanOrEqual(9);
  });
});

describe('robustez', () => {
  it('é determinístico', () => {
    const a = simulate('pool', rack15(), shot(0.01, 8)), b = simulate('pool', rack15(), shot(0.01, 8));
    expect(hashBalls(a.final)).toBe(hashBalls(b.final));
    expect(JSON.stringify(a.final)).toBe(JSON.stringify(JSON.parse(JSON.stringify(b.final))));
  });
  it('fuzz: ninguém se sobrepõe, atravessa tabela ou trava', () => {
    const r = rnd(11);
    let worst = 0, ms = 0, pots = 0, outs = 0, evs = 0;
    for (const kind of ['pool', 'sinuca'] as const) {
      const tg = tableGeometry(kind), S = tg.spec;
      for (let k = 0; k < 150; k++) {
        const breakShot = k % 3 === 0;
        let balls: BallPos[];
        if (breakShot && kind === 'pool') balls = rack15(1e-4, k + 1);
        else {
          balls = [];
          for (let id = 0; id < 12; id++) for (let tr = 0; tr < 99; tr++) {
            const p = { id, x: (r() - 0.5) * (S.L - 2.2 * S.R), y: (r() - 0.5) * (S.W - 2.2 * S.R) };
            if (balls.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 2 * S.R + 1e-4)) { balls.push(p); break; }
          }
        }
        const jump = k % 7 === 0;
        const t0 = performance.now();
        const res = simulate(kind, balls, shot(breakShot ? (r() - 0.5) * 0.05 : r() * 6.28, 0.3 + r() * 8.2, (r() - 0.5) * 0.9, (r() - 0.5) * 0.9, jump ? 0.6 : 0.03));
        const dt = performance.now() - t0;
        worst = Math.max(worst, dt); ms += dt; evs = Math.max(evs, res.events.length);
        pots += res.events.filter((e) => e.k === 'pocket').length;
        outs += res.events.filter((e) => e.k === 'out').length;
        expect(res.events.length).toBeLessThan(15000);
        expect(res.duration).toBeLessThan(40);
        for (const p of res.final) {
          expect(Math.abs(p.x)).toBeLessThan(S.L / 2 + 0.06);
          expect(Math.abs(p.y)).toBeLessThan(S.W / 2 + 0.06);
        }
        // Sobreposição ao longo de toda a trajetória.
        const s1 = { ...out }, s2 = { ...out };
        for (let t = 0; t < res.duration; t += res.duration / 60) {
          for (let i = 0; i < res.ids.length; i++) for (let j = i + 1; j < res.ids.length; j++) {
            sampleTrack(res.tracks[i], t, s1); sampleTrack(res.tracks[j], t, s2);
            if (s1.st >= 5 || s2.st >= 5) continue;
            const d = Math.hypot(s1.x - s2.x, s1.y - s2.y, s1.z - s2.z);
            if (d < 2 * S.R - 3e-4) /* o contato elástico comprime até ~0,2 mm */ throw new Error(`sobreposição ${kind} #${k} t=${t} ${res.ids[i]}-${res.ids[j]} ${d - 2 * S.R}`);
          }
        }
      }
    }
    console.log(`média ${(ms / 300).toFixed(2)}ms, pior ${worst.toFixed(1)}ms, encaçapadas ${pots}, fora ${outs}, eventos máx ${evs}`);
  });
  it('estatística de saída: bolas caem com frequência plausível', () => {
    let legal = 0, balls = 0;
    const N = 60;
    for (let i = 0; i < N; i++) {
      const res = simulate('pool', rack15(1.2e-4, i + 20), shot((i / N - 0.5) * 0.012, 8.4, 0, 0.05));
      const p = res.events.filter((e) => e.k === 'pocket' && e.a !== 0).length;
      balls += p; if (p) legal++;
    }
    console.log(`saídas com bola: ${((legal / N) * 100).toFixed(0)}%, média ${(balls / N).toFixed(2)}`);
    expect(legal / N).toBeGreaterThan(0.3);
  });
});
