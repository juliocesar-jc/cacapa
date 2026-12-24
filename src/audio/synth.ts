/**
 * Síntese física dos sons da mesa. Cada batida é um pulso de força com a duração do contato real
 * (Hertz para bola com bola, couro para a sola, borracha para a tabela), que faz duas coisas:
 * empurra o ar em volta da bola e bate nos modos de vibração do que foi atingido.
 * Só contas: devolve amostras prontas, para o navegador tocar e os testes medirem.
 */

export const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

/** Modo de vibração: frequência (Hz), tempo de queda (s) e força. */
type Mode = readonly [hz: number, decay: number, gain: number];

interface Hit {
  /** Duração do contato, em segundos. */
  contact: number;
  /** Quanto do som é a bola empurrando o ar. */
  air: number;
  modes: readonly Mode[];
  /** Pano, couro ou poeira: chiado curto [volume, corte em Hz, queda em s]. */
  brush?: readonly [number, number, number];
  length: number;
}

/** Bola de 57 mm no ar: ressonância de radiação de uma esfera que acelera (Koss e Alfredson). */
const AIR_W = Math.SQRT2 * 343 / 0.0286;

function render(sr: number, h: Hit, rnd: () => number): Float32Array<ArrayBuffer> {
  const n = Math.ceil(sr * h.length), out = new Float32Array(n), dt = 1 / sr, over = 8, d = dt / over;
  // O pulso é mais curto que poucas amostras: integra oito passos por amostra.
  const steps = Math.min(n * over, Math.ceil((h.contact + 0.004) / d));
  const pulse = (t: number) => (t < h.contact ? Math.pow(Math.sin((Math.PI * t) / h.contact), 1.5) : 0);
  let y = 0, v = 0, last = 0;
  for (let i = 0; i < steps; i++) {
    const p = pulse(i * d);
    // Quem soa é a variação da aceleração, filtrada pelo tamanho da bola.
    v += (((p - last) / d) * h.contact * AIR_W - 2 * 0.707 * AIR_W * v - AIR_W * AIR_W * y) * d;
    y += v * d;
    last = p;
    out[(i / over) | 0] += (y * AIR_W * h.air) / over;
  }
  for (const [hz, decay, gain] of h.modes) {
    const w = 2 * Math.PI * hz * (1 + (rnd() - 0.5) * 0.05), k = Math.exp(-dt / (decay * (0.85 + rnd() * 0.3)));
    // Um contato comprido não acorda modos agudos.
    const x = hz * h.contact, reach = 1 / (1 + Math.pow(x / 0.75, 4)), a = gain * reach * (0.75 + rnd() * 0.5), ph = rnd() * 0.5;
    let e = 1;
    for (let i = 0; i < n; i++, e *= k) out[i] += a * e * Math.min(1, (i * dt) / h.contact) * Math.sin(w * i * dt + ph);
  }
  if (h.brush) {
    const [gain, cut, decay] = h.brush, c = 1 - Math.exp(-2 * Math.PI * cut * dt);
    let lp = 0, lp2 = 0;
    for (let i = 0; i < n; i++) {
      lp += (rnd() * 2 - 1 - lp) * c; lp2 += (lp - lp2) * c;
      out[i] += lp2 * gain * Math.exp(-(i * dt) / decay) * Math.min(1, (i * dt) / (h.contact * 0.5));
    }
  }
  return finish(out, sr);
}

/** Tira o nível contínuo, some no fim sem estalo e deixa o pico em 1. */
function finish(o: Float32Array<ArrayBuffer>, sr: number) {
  const c = Math.exp((-2 * Math.PI * 35) / sr), tail = Math.min(o.length, Math.floor(sr * 0.008));
  let x0 = 0, y = 0, peak = 1e-9;
  for (let i = 0; i < o.length; i++) { const x = o[i]; y = c * (y + x - x0); x0 = x; o[i] = y; }
  for (let i = 0; i < tail; i++) o[o.length - 1 - i] *= i / tail;
  for (const s of o) peak = Math.max(peak, Math.abs(s));
  for (let i = 0; i < o.length; i++) o[i] /= peak;
  return o;
}

export type Kind = 'bola' | 'taco' | 'tabela' | 'copo' | 'fundo' | 'pouso' | 'piso' | 'madeira' | 'parede';

/** `v`: velocidade do choque, em m/s. Mais forte = contato mais curto = som mais brilhante. */
export function strike(kind: Kind, v: number, sr: number, seed: number): Float32Array<ArrayBuffer> {
  const r = seeded(seed), s = Math.max(0.05, v);
  switch (kind) {
    case 'bola': return render(sr, {
      contact: 3.3e-4 * Math.pow(s, -0.2), air: 1, length: 0.06,
      // Corpo do estalo: a dupla de bolas sobre a ardósia. O modo da resina fica perto de 16 kHz.
      modes: [[1080, 0.004, 0.16], [1930, 0.0045, 0.2], [3150, 0.0035, 0.16], [5200, 0.0022, 0.08], [16400, 0.0016, 0.04], [235, 0.011, 0.07]],
    }, r);
    case 'taco': return render(sr, {
      // Sola de couro: contato perto de 1 ms. A madeira responde nos modos de comprimento (1,55 kHz e múltiplos) e de flexão.
      contact: 1.25e-3 * Math.pow(s, -0.12), air: 0.6, length: 0.16,
      modes: [[182, 0.03, 0.2], [305, 0.026, 0.26], [455, 0.022, 0.26], [640, 0.018, 0.2], [1550, 0.013, 0.3], [3100, 0.007, 0.3]],
      brush: [0.5, 2600, 0.004],
    }, r);
    case 'tabela': return render(sr, {
      contact: 5.5e-3 * Math.pow(s, -0.14), air: 0.12, length: 0.22,
      modes: [[74, 0.045, 0.55], [128, 0.04, 0.6], [212, 0.028, 0.4], [345, 0.02, 0.6], [560, 0.012, 1]],
      brush: [0.9, 1500, 0.012],
    }, r);
    case 'copo': return render(sr, {
      contact: 2.6e-3 * Math.pow(s, -0.12), air: 0.2, length: 0.2,
      modes: [[118, 0.035, 0.5], [205, 0.03, 0.55], [390, 0.018, 0.45], [720, 0.01, 0.4]], brush: [1.1, 1300, 0.018],
    }, r);
    case 'fundo': return render(sr, {
      contact: 2e-3, air: 0.18, length: 0.3,
      modes: [[96, 0.06, 0.6], [168, 0.055, 0.6], [286, 0.04, 0.5], [470, 0.024, 0.35], [880, 0.012, 0.3]], brush: [0.8, 900, 0.02],
    }, r);
    case 'pouso': return render(sr, {
      contact: 1.5e-3 * Math.pow(s, -0.15), air: 0.35, length: 0.2,
      modes: [[92, 0.035, 0.55], [164, 0.03, 0.5], [410, 0.016, 0.35], [930, 0.009, 0.3]], brush: [0.6, 1400, 0.008],
    }, r);
    case 'piso': return render(sr, {
      contact: 4.2e-4 * Math.pow(s, -0.2), air: 0.8, length: 0.2,
      modes: [[140, 0.03, 0.2], [1240, 0.017, 0.24], [2280, 0.012, 0.26], [3900, 0.008, 0.18], [6100, 0.004, 0.1]],
    }, r);
    case 'madeira': return render(sr, {
      contact: 8e-4 * Math.pow(s, -0.15), air: 0.45, length: 0.2,
      modes: [[176, 0.04, 0.4], [318, 0.03, 0.45], [610, 0.018, 0.4], [1120, 0.01, 0.3]],
    }, r);
    case 'parede': return render(sr, {
      contact: 7e-4 * Math.pow(s, -0.15), air: 0.5, length: 0.2,
      modes: [[110, 0.04, 0.4], [233, 0.03, 0.4], [820, 0.012, 0.3], [2050, 0.009, 0.2]], brush: [0.5, 2200, 0.01],
    }, r);
  }
}

/** Bolas rolando na lã: ruído grave e irregular, em laço sem emenda. */
export function rolling(sr: number): Float32Array<ArrayBuffer> {
  const n = Math.floor(sr * 3), x = Math.floor(sr * 0.25), raw = new Float32Array(n + x), r = seeded(9);
  let a = 0, b = 0, c = 0, g = 1;
  const k1 = 1 - Math.exp((-2 * Math.PI * 620) / sr), k2 = 1 - Math.exp((-2 * Math.PI * 90) / sr);
  for (let i = 0; i < raw.length; i++) {
    a += (r() * 2 - 1 - a) * k1; b += (a - b) * k1; c += (b - c) * k2;
    if (i % 700 === 0) g += ((0.7 + r() * 0.6) - g) * 0.35;
    raw[i] = (b - c) * g;
  }
  const out = new Float32Array(n);
  let peak = 1e-9;
  for (let i = 0; i < n; i++) { const m = i < x ? i / x : 1; out[i] = raw[i] * Math.sqrt(m) + (i < x ? raw[n + i] * Math.sqrt(1 - m) : 0); peak = Math.max(peak, Math.abs(out[i])); }
  for (let i = 0; i < n; i++) out[i] /= peak;
  return out;
}

/** Eco do salão (9 x 7,4 m): primeiras paredes entre 12 e 30 ms e uma cauda curta e abafada. */
export function hall(sr: number, side: 0 | 1): Float32Array<ArrayBuffer> {
  const n = Math.floor(sr * 0.75), o = new Float32Array(n), r = seeded(31 + side * 7);
  for (const [t, g] of [[0.0121, 0.5], [0.0173, 0.42], [0.0217, 0.36], [0.0262, 0.33], [0.0305, 0.26], [0.0391, 0.2]]) o[Math.floor(sr * t * (side ? 1.06 : 1))] += g * (r() < 0.5 ? -1 : 1);
  let lp = 0;
  for (let i = Math.floor(sr * 0.012); i < n; i++) {
    const t = i / sr, k = 1 - Math.exp((-2 * Math.PI * (5200 * Math.exp(-t * 5) + 700)) / sr);
    lp += (r() * 2 - 1 - lp) * k;
    o[i] += lp * 0.34 * Math.exp(-t * 9.5);
  }
  return o;
}

/** Nota de aviso: lâmina de madeira batida, no lugar de um bipe. */
export function bar(sr: number, hz: number, decay: number): Float32Array<ArrayBuffer> {
  return render(sr, { contact: 9e-4, air: 0.03, length: decay * 5, modes: [[hz, decay, 1], [hz * 3.93, decay * 0.3, 0.3], [hz * 9.1, decay * 0.1, 0.12]] }, () => 0.5);
}
