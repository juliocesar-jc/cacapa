import { encode } from 'uqr';

/** Um caminho só para o SVG: módulos arredondados que se emendam na horizontal, sem os três alvos dos cantos. */
export function qrPath(text: string) {
  const { data, size } = encode(text, { ecc: 'H', border: 0 });
  const eye = (r: number, c: number) => (r < 7 && (c < 7 || c >= size - 7)) || (r >= size - 7 && c < 7);
  // Miolo livre para a bola 8. A correção de erro "H" recupera até 30% do código; aqui somem uns 5%.
  const hole = Math.floor(size * 0.22 / 2) + 0.5, mid = size / 2;
  const on = (r: number, c: number) => !!data[r]?.[c] && !eye(r, c) && Math.hypot(r + 0.5 - mid, c + 0.5 - mid) > hole;
  let d = '';
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    if (!on(r, c)) continue;
    let n = 1;
    while (on(r, c + n)) n++;
    d += `M${c + 0.45} ${r + 0.05}h${(n - 0.9).toFixed(2)}a.45.45 0 0 1 0 .9h-${(n - 0.9).toFixed(2)}a.45.45 0 0 1 0-.9Z`;
    c += n - 1;
  }
  return { d, size, hole };
}
