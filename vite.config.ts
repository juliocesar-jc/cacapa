import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// O preview usa os mesmos cabeçalhos de segurança da publicação, para os testes de navegador pegarem bloqueios.
// `upgrade-insecure-requests` fica de fora porque o preview é http.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as { headers: { headers: { key: string; value: string }[] }[] };
const headers = Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value.replace('; upgrade-insecure-requests', '')]));

// base relativa: o build funciona em qualquer subpasta (GitHub Pages, Netlify, itch.io...).
export default defineConfig({
  base: './',
  plugins: [preact()],
  preview: { headers },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: { main: 'index.html', radio: 'radio.html' } },
  },
});
