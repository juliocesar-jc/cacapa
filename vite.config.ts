import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// base relativa: o build funciona em qualquer subpasta (GitHub Pages, Netlify, itch.io...).
export default defineConfig({
  base: './',
  plugins: [preact()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: { main: 'index.html', radio: 'radio.html' } },
  },
});
