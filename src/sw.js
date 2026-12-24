/**
 * Deixa o jogo abrir sem internet (bot e desafios). A página vem sempre da rede quando dá, para
 * ninguém ficar numa versão velha; os arquivos com hash no nome nunca mudam e vêm do aparelho.
 * __VERSAO__ e __ARQUIVOS__ são preenchidos no build (vite.config.ts).
 */
const CACHE = 'cacapa-__VERSAO__', FILES = __ARQUIVOS__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Guarda também a versão anterior: uma aba aberta nela ainda pode pedir seus arquivos.
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('cacapa-') && n !== CACHE).slice(0, -1).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), root = new URL('./', self.registration.scope).pathname;
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    if (u.pathname !== root && u.pathname !== `${root}index.html`) return;
    const net = fetch(e.request);
    const slow = new Promise((_, no) => setTimeout(no, 5000));
    e.respondWith(Promise.race([net, slow]).then((r) => { if (!r.ok) throw r; return r; }).catch(() => caches.open(CACHE).then((c) => c.match('./', { ignoreVary: true })).then((r) => r ?? net)));
    return;
  }
  if (u.pathname.startsWith(`${root}assets/`)) e.respondWith(caches.match(e.request, { ignoreVary: true }).then((r) => r ?? fetch(e.request)));
});
