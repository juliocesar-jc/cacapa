import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

// O preview usa os mesmos cabeçalhos de segurança da publicação, para os testes de navegador pegarem bloqueios.
// `upgrade-insecure-requests` fica de fora porque o preview é http.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as { headers: { headers: { key: string; value: string }[] }[] };
const headers = Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value.replace('; upgrade-insecure-requests', '')]));

/** Gera o sw.js com a lista dos arquivos deste build. */
const worker = (): Plugin => ({
  name: 'cacapa-sw',
  apply: 'build',
  generateBundle(_, bundle) {
    const files = ['./', 'manifest.webmanifest', 'icones/192.png', 'icones/512.png', ...Object.keys(bundle).filter((f) => f.startsWith('assets/')).sort()];
    const version = createHash('sha256').update(files.join('|')).digest('hex').slice(0, 10);
    const code = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8').replace("'cacapa-__VERSAO__'", `'cacapa-${version}'`).replace('= __ARQUIVOS__', `= ${JSON.stringify(files)}`);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: code });
  },
});

// base relativa: o build funciona em qualquer subpasta (GitHub Pages, Netlify, itch.io...).
export default defineConfig({
  base: './',
  plugins: [preact(), worker()],
  preview: { headers },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1100,
    rollupOptions: { input: { main: 'index.html', radio: 'radio.html' } },
  },
});
