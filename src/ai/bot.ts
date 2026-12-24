/**
 * Bot: gera tacadas candidatas pela geometria, testa cada uma no simulador real com as
 * regras reais, e escolhe a de melhor resultado (inclui posição da branca e defesa).
 * O nível muda quanto ele procura e o tremor da mão.
 */
import type { BallPos, Shot } from '../physics/sim';
import { simulate } from '../physics/sim';
import { rng, inHandArea, isFree, readFacts, seesBothSides } from '../rules/common';
import { applyShot, checkShot, cueFloor, geo, legalTargets, maxElevation, needsPocket, onFinal, other, tableOf, type GameState, type Option, type ShotInput } from '../rules';
import { topSpeed } from '../rules/cue';
import type { BotLevel } from '../room/state';
import { ideas, trickOf } from './magic';

interface Skill { angle: number; power: number; tip: number; cands: number; tune: number; safety: number; robust: number; blunder: number }
const SKILL: Record<BotLevel, Skill> = {
  iniciante: { angle: 0.021, power: 0.16, tip: 0.1, cands: 4, tune: 1, safety: 25, robust: 0, blunder: 0.35 },
  boteco: { angle: 0.0078, power: 0.09, tip: 0.06, cands: 6, tune: 2, safety: 60, robust: 0, blunder: 0.1 },
  clube: { angle: 0.0026, power: 0.05, tip: 0.03, cands: 10, tune: 3, safety: 130, robust: 2, blunder: 0 },
  profissional: { angle: 0.0007, power: 0.02, tip: 0.01, cands: 14, tune: 3, safety: 240, robust: 3, blunder: 0 },
  baianinho: { angle: 0.0003, power: 0.01, tip: 0.006, cands: 14, tune: 3, safety: 240, robust: 3, blunder: 0 },
};
/** Baianinho: valor de jogar bonito, de ficar com outra bola boa e de não deixar uma, e o tempo de procura (ms). */
const SHOW = 50, POS = 140, RISK = 80, HUNT = 1500;

interface Cand { cue: BallPos; ang: number; dist: number; ease: number; pocket: number; target: number }

const hyp = (x: number, y: number) => Math.sqrt(x * x + y * y);

function clearPath(balls: BallPos[], ax: number, ay: number, bx: number, by: number, w: number, skip: number[]): boolean {
  const dx = bx - ax, dy = by - ay, l = hyp(dx, dy) || 1e-9;
  const ux = dx / l, uy = dy / l;
  for (const b of balls) {
    if (skip.includes(b.id)) continue;
    const rx = b.x - ax, ry = b.y - ay, a = rx * ux + ry * uy;
    if (a < -w * 0.3 || a > l + w * 0.3) continue;
    if (Math.abs(rx * uy - ry * ux) < w && a > 0 && a < l) return false;
    if (hyp(b.x - bx, b.y - by) < w * 0.98) return false;
  }
  return true;
}

/** Tacadas diretas possíveis, da mais fácil para a mais difícil. */
export function directShots(s: GameState, cue: BallPos, targets: number[]): Cand[] {
  const g = geo(s.mode), R = g.spec.R;
  const out: Cand[] = [];
  for (const id of targets) {
    const t = s.balls.find((b) => b.id === id);
    if (!t) continue;
    for (let p = 0; p < 6; p++) {
      const q = g.pockets[p];
      // Mira num ponto entre a boca e o furo.
      const ax = q.mx * 0.75 + q.x * 0.25, ay = q.my * 0.75 + q.y * 0.25;
      const dx = ax - t.x, dy = ay - t.y, d = hyp(dx, dy);
      if (d < 1e-6) continue;
      const ux = dx / d, uy = dy / d;
      const side = p === 1 || p === 4;
      const entry = side ? Math.abs(uy) : 1;
      if (side && entry < 0.42 && d > 0.12) continue;
      const gx = t.x - ux * 2 * R, gy = t.y - uy * 2 * R;
      if (Math.abs(gx) > g.spec.L / 2 - R * 0.95 || Math.abs(gy) > g.spec.W / 2 - R * 0.95) continue;
      const cx = gx - cue.x, cy = gy - cue.y, cd = hyp(cx, cy);
      if (cd < 1e-6) continue;
      const cos = (cx * ux + cy * uy) / cd;
      if (cos < 0.2) continue;
      if (!clearPath(s.balls, t.x, t.y, ax, ay, 2 * R, [0, id])) continue;
      if (!clearPath(s.balls, cue.x, cue.y, gx, gy, 2 * R * 0.995, [0, id])) continue;
      const tol = (side ? g.spec.sideMouth * entry : g.spec.cornerMouth) - 2 * R;
      const ease = (tol / (d + 0.08)) * cos * Math.min(1, 1.2 / (cd + 0.25));
      out.push({ cue, ang: Math.atan2(cy, cx), dist: cd + d / Math.max(cos, 0.3), ease, pocket: p, target: id });
    }
  }
  return out.sort((a, b) => b.ease - a.ease);
}

const squash = (e: number) => Math.min(1, e / 0.12);

function leave(s: GameState): number {
  const cue = s.balls.find((b) => b.id === 0);
  if (!cue) return 0;
  const l = directShots(s, cue, legalTargets(s));
  return l.length ? squash(l[0].ease) + 0.15 * squash(l[1]?.ease ?? 0) : 0;
}

function value(prev: GameState, next: GameState): number {
  const me = prev.turn, opp = other(me);
  if (next.phase === 'over') return next.winner === me ? 2000 : -2000;
  let v = 0;
  const r = next.last!;
  if (r.fouls.length && !r.repeated) v -= 130;
  if (r.repeated) v -= 40;
  if (next.mode === 'brasileira') v += 9 * (next.score[me] - prev.score[me] - (next.score[opp] - prev.score[opp]));
  if (next.pending) return v + (next.pending.who === me ? 40 : -20);
  if (next.turn === me) return v + 110 + 70 * leave(next) + (onFinal(next, me) ? 25 : 0);
  const danger = next.inHand ? 1.1 : leave(next);
  if (next.canPass && !next.inHand) v += 10 * (0.5 - Math.abs(0.5 - danger)); // o rival pode devolver a mesa
  return v - 85 * danger;
}

const mk = (ang: number, speed: number, a = 0, b = 0, el = 0): Shot => ({
  dx: Math.cos(ang), dy: Math.sin(ang), speed, a, b, ce: Math.cos(el), se: Math.sin(el),
});

/** Ergue o taco o mínimo para não atravessar tabela nem bola, e respeita a força que cabe nessa posição. */
function lifted(s: GameState, h: Shot, cue: { x: number; y: number }): Shot {
  const el = cueFloor(s, h, cue), up = h.se >= Math.sin(el) ? h : { ...h, ce: Math.cos(el), se: Math.sin(el) };
  const top = topSpeed(up.se);
  return up.speed > top ? { ...up, speed: top } : up;
}

function gauss(r: () => number) {
  return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(6.283185307179586 * r());
}

function cueSpots(s: GameState, targets: number[], r: () => number, n: number): BallPos[] {
  const g = geo(s.mode), R = g.spec.R, area = s.inHand!;
  const rest = s.balls.filter((b) => b.id !== 0);
  const ok = (x: number, y: number) => inHandArea(s.mode, area, x, y) && isFree(g, rest, x, y);
  const list: BallPos[] = [];
  const cur = s.balls.find((b) => b.id === 0)!;
  if (ok(cur.x, cur.y)) list.push({ ...cur });
  if (area === 'any') {
    for (const id of targets) {
      const t = s.balls.find((b) => b.id === id)!;
      for (const q of g.pockets) {
        const d = Math.atan2(t.y - q.my, t.x - q.mx);
        for (const l of [0.22, 0.42]) for (const o of [0, 0.35, -0.35]) {
          const x = t.x + Math.cos(d + o) * (l + 2 * R), y = t.y + Math.sin(d + o) * (l + 2 * R);
          if (ok(x, y)) list.push({ id: 0, x, y });
        }
      }
    }
  }
  for (let i = 0; i < 60; i++) {
    const x = area === 'any' ? (r() - 0.5) * g.spec.L : area === 'D' ? g.headX - r() * g.dRadius : -g.spec.L / 2 + r() * (area === 'half' ? g.spec.L / 2 : g.headX + g.spec.L / 2);
    const y = (area === 'D' ? 2 * g.dRadius : g.spec.W) * (r() - 0.5);
    if (ok(x, y)) list.push({ id: 0, x, y });
  }
  return list
    .map((c) => ({ c, e: directShots({ ...s, balls: [c, ...rest] }, c, targets)[0]?.ease ?? 0 }))
    .sort((a, b) => b.e - a.e).slice(0, n).map((q) => q.c);
}

export interface BotShot { input: ShotInput; score: number }

export function think(s: GameState, level: BotLevel, seed: number): BotShot {
  const k = SKILL[level];
  const r = rng(seed);
  const g = geo(s.mode);
  const targets = legalTargets(s);
  const wantsPocket = needsPocket(s);
  let best: { shot: Shot; cue: BallPos; pocket: number | null; score: number } | null = null;

  const base = (shot: Shot, cue: BallPos, pocket: number | null): ShotInput => ({
    shot: lifted(s, shot, cue), cue: s.inHand ? { x: cue.x, y: cue.y } : null, pocket: wantsPocket ? pocket ?? 0 : null, safety: false, push: false,
  });
  const run = (shot: Shot, cue: BallPos, pocket: number | null) => {
    const out = applyShot(s, base(shot, cue, pocket)).state;
    return { out, v: value(s, out) };
  };
  const pool: { shot: Shot; cue: BallPos; pocket: number | null; score: number }[] = [];
  const consider = (shot: Shot, cue: BallPos, pocket: number | null, v: number) => {
    if (level === 'baianinho') pool.push({ shot, cue, pocket, score: v });
    if (!best || v > best.score) best = { shot, cue, pocket, score: v };
  };
  const cur = s.balls.find((b) => b.id === 0)!;

  if (s.phase === 'break') {
    const rest = s.balls.filter((b) => b.id !== 0);
    const spot = (y: number) => {
      const c = { id: 0, x: g.headX - 1e-6, y };
      return inHandArea(s.mode, s.inHand!, c.x, c.y) && isFree(g, rest, c.x, c.y) ? c : cur;
    };
    if (s.mode === 'brasileira') {
      // Toca a 1 (ou a 7) e deixa o adversário com o mínimo de ângulo.
      const t = s.balls.find((b) => b.id === targets[0])!;
      for (let i = 0; i < k.safety + 20; i++) {
        const c = spot((r() - 0.5) * 2 * g.dRadius);
        const off = (r() - 0.5) * 3.6 * g.spec.R;
        const d = Math.atan2(t.y - c.y, t.x - c.x);
        const sh = mk(d + off / hyp(t.x - c.x, t.y - c.y), 1.2 + r() * 2.4, 0, (r() - 0.5) * 0.4);
        const { out, v } = run(sh, c, null);
        consider(sh, c, null, v - (out.pending ? 60 : 0));
      }
    } else {
      const head = s.balls.filter((b) => b.id !== 0).reduce((a, b) => (b.x < a.x ? b : a));
      const c = spot(s.mode === 'bola9' ? 0.24 : (r() - 0.5) * 0.2);
      consider(mk(Math.atan2(head.y - c.y, head.x - c.x), 7.6 + r() * 0.8, 0, 0.08), c, null, 0);
    }
  } else {
    const cues = s.inHand ? cueSpots(s, targets, r, level === 'iniciante' ? 1 : 5) : [cur];
    const rest = s.balls.filter((b) => b.id !== 0);
    let cands: Cand[] = [];
    for (const c of cues) cands.push(...directShots({ ...s, balls: [c, ...rest] }, c, targets).slice(0, k.cands));
    if (s.mode === 'brasileira') {
      // Pesa valor e risco: colorida com castigo só vale se for fácil.
      cands = cands.map((c) => ({ ...c, ease: c.ease * (1 + c.target * 0.12) }));
    }
    cands.sort((a, b) => b.ease - a.ease);
    cands = cands.slice(0, k.cands);
    const speeds = [1.1, 1.9, 3.1], tips: [number, number][] = [[0, 0], [0, -0.32], [0, 0.32], [0.25, 0], [-0.25, 0]];
    const nTips = k.tune === 1 ? 1 : k.tune === 2 ? 3 : 5;
    for (const c of cands) {
      const need = 0.55 + 0.62 * Math.sqrt(c.dist);
      for (const m of speeds) {
        const speed = Math.min(6.5, need * m * 0.8);
        for (let t = 0; t < nTips; t++) {
          const [a, b] = tips[t];
          // Corrige throw e desvio da tabela: procura o centro da janela de acerto.
          const step = 0.0022 / Math.max(0.25, c.dist);
          let sum = 0, hits = 0, top = -Infinity, topAng = c.ang;
          for (let o = -k.tune; o <= k.tune; o++) {
            const ang = c.ang + o * step * 1.6;
            const { out, v } = run(mk(ang, speed, a, b), c.cue, c.pocket);
            const made = out.last!.potted.some((p) => p.id === c.target && p.pocket === c.pocket) && !out.last!.fouls.length;
            if (made) { sum += ang; hits++; }
            if (v > top) { top = v; topAng = ang; }
          }
          if (hits) {
            const ang = sum / hits;
            const { v } = run(mk(ang, speed, a, b), c.cue, c.pocket);
            // Janela larga = tacada segura.
            consider(mk(ang, speed, a, b), c.cue, c.pocket, v - 45 * (1 - hits / (2 * k.tune + 1)) + 20 * squash(c.ease));
          } else consider(mk(topAng, speed, a, b), c.cue, c.pocket, top - 15);
        }
      }
    }
    // Sem bola boa: tabelas, defesas e tentativas de sair da sinuca.
    const good = best as { score: number } | null;
    if (!good || good.score < 60) {
      for (let i = 0; i < k.safety; i++) {
        const c = cues[Math.floor(r() * cues.length)];
        // O sorteio fica fora do `find`: dentro dele, cada bola seria comparada com um alvo diferente.
        const id = targets[Math.floor(r() * targets.length)];
        const t = s.balls.find((b) => b.id === id)!;
        const direct = r() < 0.5;
        const ang = direct ? Math.atan2(t.y - c.y, t.x - c.x) + ((r() - 0.5) * 3.8 * g.spec.R) / Math.max(0.1, hyp(t.x - c.x, t.y - c.y)) : r() * 6.283185307179586;
        const sh = mk(ang, 0.5 + r() * r() * 4.2, (r() - 0.5) * 0.5, (r() - 0.5) * 0.5);
        const { out, v } = run(sh, c, null);
        const pot = wantsPocket ? out.last!.potted[0]?.pocket ?? null : null;
        consider(sh, c, pot, pot === null ? v - 8 : run(sh, c, pot).v - 8);
      }
    }
    if (level === 'baianinho') best = conjure(s, k, cues, pool, r, base) ?? best;
    else if (k.robust && best) {
      // Média sob o próprio tremor: evita tacada brilhante que quase sempre erra.
      const b0 = best as { shot: Shot; cue: BallPos; pocket: number | null; score: number };
      let v = 0;
      for (let i = 0; i < k.robust; i++) v += run(shake(b0.shot, k, r), b0.cue, b0.pocket).v;
      b0.score = v / k.robust;
    }
  }

  const b = best!;
  const wild = r() < k.blunder ? 2.2 : 1;
  const soft = s.phase === 'break' ? 0.4 : 1;
  const shot = shake(b.shot, { ...k, angle: k.angle * wild * soft }, r);
  return { input: base(shot, b.cue, b.pocket), score: b.score };
}

/** Quem está na vez tem bola que cai? 1 para tacada franca, menos para apertada ou só com truque, 0 para nada. */
function chance(s: GameState): number {
  if (s.inHand) return 1;
  const cue = s.balls.find((b) => b.id === 0), kind = tableOf(s.mode), targets = legalTargets(s);
  if (!cue) return 0;
  const falls = (h: Shot, ball: number, pocket: number) => {
    const f = readFacts(simulate(kind, s.balls, lifted(s, h, cue)));
    return !f.scratch && f.firstHit !== null && targets.includes(f.firstHit) && f.potted.some((p) => p.id === ball && p.pocket === pocket);
  };
  let best = 0;
  for (const c of directShots(s, cue, targets).slice(0, 4)) {
    const speed = Math.min(6, 0.9 * (0.55 + 0.62 * Math.sqrt(c.dist)) * 1.6), step = 0.0035 / Math.max(0.25, c.dist);
    let n = 0;
    for (let o = -2; o <= 2; o++) if (falls(mk(c.ang + o * step, speed), c.target, c.pocket)) n++;
    best = Math.max(best, n >= 3 ? 1 : n * 0.4);
    if (best === 1) return 1;
  }
  if (!best) for (const i of ideas(geo(s.mode), s.balls, cue, targets, false).slice(0, 5)) {
    for (let q = -3; q <= 3; q++) if (falls(mk(i.ang + (q / 3) * i.sweep, Math.min(7.5, i.speeds[0])), i.ball, i.pocket)) return 0.4;
  }
  return best;
}

interface Plan { shot: Shot; cue: BallPos; pocket: number | null; score: number }

/**
 * A cabeça do Baianinho: junta as tacadas normais com as de bruxaria, repete cada finalista com o
 * tremor da própria mão e fica com a melhor média, contando pontos pela beleza. Assim ele escolhe
 * o truque quando o truque cai, e joga simples quando a partida pede.
 */
function conjure(s: GameState, k: Skill, cues: BallPos[], pool: Plan[], r: () => number, base: (h: Shot, c: BallPos, p: number | null) => ShotInput): Plan | null {
  const g = geo(s.mode), kind = tableOf(s.mode), targets = legalTargets(s), rest = s.balls.filter((b) => b.id !== 0);
  const steep = maxElevation(s.mode), end = Date.now() + HUNT;
  const judge = (h: Shot, cue: BallPos, pocket: number | null, deep = false) => {
    const o = applyShot(s, base(h, cue, pocket)), l = o.state.last!;
    const t = l.keptTurn && l.potted.length && !l.fouls.length ? trickOf(o.sim, g) : null;
    let v = value(s, o.state) + (t ? SHOW * t.wow : 0);
    if (deep && o.state.phase === 'play' && !o.state.pending) v += (o.state.turn === s.turn ? POS : -RISK) * chance(o.state);
    return v;
  };
  const tricks: Plan[] = [];
  for (const cue of cues.slice(0, 2)) {
    const balls = [cue, ...rest];
    for (const i of ideas(g, balls, cue, targets, s.mode === 'bola8' || s.mode === 'bola9').slice(0, 26)) {
      if (Date.now() > end) break;
      for (const el of i.els) {
        if (el > steep) continue;
        for (const speed of i.speeds) for (const [a, b] of i.tips) {
          // Varre o ângulo só na física; as regras entram quando a bola cai.
          let from = 0, run = 0, wide = 0, at = 0;
          const n = 9;
          for (let q = -n; q <= n + 1; q++) {
            const ang = i.ang + (q / n) * i.sweep;
            const f = q > n ? null : readFacts(simulate(kind, balls, lifted(s, mk(ang, Math.min(7.5, speed), a, b, el), cue)));
            if (f && !f.scratch && !f.cueOff && f.firstHit !== null && targets.includes(f.firstHit) && f.potted.some((p) => p.id === i.ball && p.pocket === i.pocket)) { if (!run++) from = ang; } else { if (run > wide) { wide = run; at = from + ((run - 1) / 2 / n) * i.sweep; } run = 0; }
          }
          if (!wide) continue;
          const shot = mk(at, Math.min(7.5, speed), a, b, el);
          tricks.push({ shot, cue, pocket: i.pocket, score: judge(shot, cue, i.pocket) - 40 / wide });
        }
      }
    }
  }
  const top = (l: Plan[], n: number) => l.sort((a, b) => b.score - a.score).slice(0, n);
  let best: Plan | null = null;
  for (const p of [...top(pool, 14), ...top(tricks, 14)]) {
    // Aparelho lento: fica com o que já conferiu.
    if (best && Date.now() > end + HUNT) break;
    let v = 0;
    for (let i = 0; i < 9; i++) v += judge(shake(p.shot, k, r), p.cue, p.pocket, true);
    if (!best || v / 9 > best.score) best = { ...p, score: v / 9 };
  }
  return best;
}

/** Tacada de emergência: aponta para o alvo mais próximo. Sempre aceita pelas regras de mira. */
export function simpleShot(s: GameState): ShotInput {
  const cue = s.balls.find((b) => b.id === 0) ?? { id: 0, x: 0, y: 0 };
  const legal = legalTargets(s);
  const d = (b: BallPos) => hyp(b.x - cue.x, b.y - cue.y);
  const t = s.balls.filter((b) => b.id !== 0 && legal.includes(b.id)).sort((a, b) => d(a) - d(b))[0];
  const ang = t ? Math.atan2(t.y - cue.y, t.x - cue.x) : 0;
  return { shot: lifted(s, mk(ang, s.phase === 'break' && s.mode !== 'brasileira' ? 7 : 2.4), cue), cue: s.inHand ? { x: cue.x, y: cue.y } : null, pocket: needsPocket(s) ? 0 : null, safety: false, push: false };
}

/** Nunca lança nem devolve algo que as regras recusem: cai para a tacada de emergência. */
export function safeThink(s: GameState, level: BotLevel, seed: number): BotShot {
  try {
    const b = think(s, level, seed);
    if (!checkShot(s, s.turn, b.input)) return b;
  } catch { /* segue para a emergência */ }
  return { input: simpleShot(s), score: 0 };
}

function shake(h: Shot, k: Skill, r: () => number): Shot {
  const ang = Math.atan2(h.dy, h.dx) + gauss(r) * k.angle;
  const speed = Math.max(0.1, Math.min(8.6, h.speed * (1 + gauss(r) * k.power)));
  let a = h.a + gauss(r) * k.tip, b = h.b + gauss(r) * k.tip;
  const m = hyp(a, b);
  if (m > 0.48) { a *= 0.48 / m; b *= 0.48 / m; }
  return { ...mk(ang, speed, a, b), ce: h.ce, se: h.se };
}

/** Decisões entre tacadas. `null` = apenas jogar. */
export function decide(s: GameState): Option | 'pass' | null {
  if (s.pending) {
    const o = s.pending.options;
    const l = leave(s);
    switch (s.pending.kind) {
      case 'pushOut': return l > 0.35 ? 'play' : 'passBack';
      case 'illegalBreak': return o.includes('kitchen') ? 'kitchen' : 'accept';
      case 'breakFoul': return l > 0.7 ? 'accept' : 'kitchen';
      case 'eightOnBreak':
      case 'eightOnBreakFoul': return 'spotEight';
      case 'snookeredBreak': return seesBothSides(s.mode, s.balls, 1) ? 'play' : 'repeatBreak';
    }
  }
  if (s.canPass && !s.inHand && leave(s) < 0.08) return 'pass';
  return null;
}
