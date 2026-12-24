/**
 * Matemática determinística do simulador.
 *
 * Só usa + - * / e Math.sqrt, que são exatos (IEEE 754) em todos os motores JS.
 * Math.sin/cos/exp variam entre navegadores e quebrariam o lockstep: dois jogadores
 * simulando a mesma tacada precisam chegar às mesmas posições, bit a bit.
 */

/** e^-x para x >= 0, por série de Taylor com redução de argumento. */
export function expNeg(x: number): number {
  if (x > 40) return 0;
  const y = x / 1024;
  let r = 1 + y * (1 + (y / 2) * (1 + (y / 3) * (1 + y / 4)));
  for (let i = 0; i < 10; i++) r *= r;
  return 1 / r;
}

// Buffers reaproveitados: esta função roda milhares de vezes por tacada.
const crit = new Float64Array(6);
const quad = new Float64Array(4);

function evalPoly(c4: number, c3: number, c2: number, c1: number, c0: number, t: number) {
  return (((c4 * t + c3) * t + c2) * t + c1) * t + c0;
}

/** Raiz num intervalo monotônico com troca de sinal: Newton protegido por bisseção. */
function refine(
  c4: number, c3: number, c2: number, c1: number, c0: number,
  lo: number, hi: number, flo: number,
): number {
  let a = lo;
  let b = hi;
  let x = 0.5 * (a + b);
  for (let i = 0; i < 80; i++) {
    const f = evalPoly(c4, c3, c2, c1, c0, x);
    if (f === 0) return x;
    if (f > 0 === flo > 0) a = x;
    else b = x;
    const d = ((4 * c4 * x + 3 * c3) * x + 2 * c2) * x + c1;
    let next = d !== 0 ? x - f / d : 0.5 * (a + b);
    if (!(next > a && next < b)) next = 0.5 * (a + b);
    if (Math.abs(next - x) < 1e-15 * (1 + Math.abs(x)) || b - a < 1e-15) return next;
    x = next;
  }
  return x;
}

/** Raízes de uma quadrática em (0, T), em ordem crescente, escritas em `quad`. */
function quadRoots(a: number, b: number, c: number, T: number): number {
  let n = 0;
  if (a === 0) {
    if (b !== 0) {
      const r = -c / b;
      if (r > 0 && r < T) quad[n++] = r;
    }
    return n;
  }
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return 0;
  const s = Math.sqrt(disc);
  const q = -0.5 * (b + (b >= 0 ? s : -s));
  let r1 = q / a;
  let r2 = q !== 0 ? c / q : r1;
  if (r1 > r2) { const t = r1; r1 = r2; r2 = t; }
  if (r1 > 0 && r1 < T) quad[n++] = r1;
  if (r2 > 0 && r2 < T && r2 !== r1) quad[n++] = r2;
  return n;
}

/**
 * Primeiro instante em [0, T] em que o polinômio (grau <= 4) passa de positivo para
 * não-positivo, ou seja, em que dois corpos passam a se tocar aproximando-se.
 * Se já estão em contato (f <= 0) e a distância está diminuindo, devolve esse instante.
 * Devolve -1 se não há contato.
 *
 * Isola as raízes pelos pontos críticos (derivadas sucessivas), então não perde toques
 * de raspão nem depende de passo de tempo.
 */
export function firstContact(
  c4: number, c3: number, c2: number, c1: number, c0: number, T: number,
): number {
  if (!(T > 0)) return -1;
  // Pontos críticos de f = raízes de f' (cúbica) em (0, T).
  let nc = 0;
  crit[nc++] = 0;
  const d3 = 4 * c4, d2 = 3 * c3, d1 = 2 * c2, d0 = c1;
  if (d3 === 0) {
    const k = quadRoots(d2, d1, d0, T);
    for (let i = 0; i < k; i++) crit[nc++] = quad[i];
  } else {
    const k = quadRoots(3 * d3, 2 * d2, d1, T);
    const q0 = quad[0], q1 = quad[1];
    let lo = 0;
    let flo = d0;
    for (let i = 0; i <= k; i++) {
      const hi = i === k ? T : i === 0 ? q0 : q1;
      const fhi = ((d3 * hi + d2) * hi + d1) * hi + d0;
      if ((flo > 0 && fhi < 0) || (flo < 0 && fhi > 0)) {
        crit[nc++] = refine(0, d3, d2, d1, d0, lo, hi, flo);
      }
      lo = hi;
      flo = fhi;
    }
  }
  crit[nc++] = T;

  let lo = 0;
  let flo = c0;
  for (let i = 1; i < nc; i++) {
    const hi = crit[i];
    const fhi = evalPoly(c4, c3, c2, c1, c0, hi);
    if (fhi < flo) {
      if (flo <= 0) return lo;
      if (fhi <= 0) return refine(c4, c3, c2, c1, c0, lo, hi, flo);
    }
    lo = hi;
    flo = fhi;
  }
  return -1;
}
