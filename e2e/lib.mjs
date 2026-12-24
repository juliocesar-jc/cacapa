import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const URL0 = process.env.URL ?? 'http://localhost:4517/';
export const OUT = new URL('./out/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
/** Usa o Chromium desta versão do Playwright ou, na falta, qualquer outro já baixado. */
function browserPath() {
  if (fs.existsSync(chromium.executablePath())) return undefined;
  const base = path.join(os.homedir(), '.cache/ms-playwright');
  for (const d of fs.existsSync(base) ? fs.readdirSync(base).filter((n) => /^chromium-/.test(n)).sort().reverse() : []) {
    for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) if (fs.existsSync(path.join(base, d, sub))) return path.join(base, d, sub);
  }
  return undefined;
}
export const launch = (args = [], o = {}) => chromium.launch({ ...o, executablePath: browserPath(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...args] });
export async function player(browser, nick, { net = 'local', hash = '', size = { width: 1000, height: 620 }, ctx, quality = 'baixa', ...o } = {}) {
  const c = ctx ?? (await browser.newContext({ viewport: size, ...o }));
  const p = await c.newPage();
  // Por página, não por contexto: várias abas do mesmo contexto são jogadores diferentes.
  await p.addInitScript(([n, q]) => {
    if (top !== window) return; // não mexe nos quadros do YouTube
    if (!localStorage.getItem('cacapa.perfil') || !sessionStorage.getItem('ok')) localStorage.setItem('cacapa.perfil', JSON.stringify({ nick: n, hue: n.length * 47, avatar: '' }));
    sessionStorage.setItem('ok', '1');
    if (!localStorage.getItem('cacapa.ajustes')) localStorage.setItem('cacapa.ajustes', JSON.stringify({ quality: q }));
    // Sem placa de vídeo, desenhar é o gargalo: nos cenários de rede desenha 1 em cada 8 quadros.
    if (q === 'baixa') {
      const t = setInterval(() => {
        const st = window.cacapa?.ctrl.value?.stage;
        if (!st) return;
        clearInterval(t);
        const r = st.render.bind(st);
        let n = 0;
        st.render = (d) => { if (n++ % 8 === 0) r(d); };
      }, 20);
    }
  }, [nick, quality]);
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e)));
  // A captura de áudio da janelinha pergunta por câmera e microfone, que o site bloqueia de propósito.
  p.on('console', (m) => { if (m.type() === 'error' && !/ERR_|WebSocket|favicon|Permissions policy violation: (camera|microphone)/.test(m.text())) p.errors.push(m.text()); });
  await p.goto(`${URL0}?net=${net}${hash}`);
  await p.waitForSelector('.home, .lobby, .score', { timeout: 60000 });
  if (hash) await p.click('text=Entrar na mesa');
  return p;
}
/** Estado resumido lido da página. */
export const peek = (p) => p.evaluate(() => {
  const s = window.cacapa.session.value, c = window.cacapa.ctrl.value;
  const st = s?.state.value;
  return st && {
    me: s.id, host: st.host === s.id, epoch: st.epoch, rev: st.rev, phase: st.phase, seats: st.seats, mates: st.mates, queue: st.queue, format: st.config.format, cup: st.cup, up: st.match?.players, teams: st.match?.teams, names: Object.fromEntries(st.members.map((m) => [m.id, m.nick])),
    online: st.members.filter((m) => m.online).map((m) => m.nick), shotNo: st.match?.shotNo, paused: st.match?.pausedAt ?? null, turn: st.match?.players[st.match.game.turn], myTurn: c.myTurn,
    balls: JSON.stringify(st.match?.game.balls ?? null), anim: c.view.value?.animating, links: s.links.value, result: st.result, radio: st.radio, chat: st.chat.map((m) => m.text), pending: st.match?.game.pending, relays: s.relays.value,
  };
});
export async function until(f, what, ms = 15000) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) { try { last = await f(); if (last) return last; } catch (e) { last = e; } await new Promise((r) => setTimeout(r, 120)); }
  throw new Error(`tempo esgotado: ${what} (${last})`);
}
/** Cria uma mesa com amigos e devolve quem abriu e o caminho do convite. */
export async function table(browser, nick, o = {}) {
  const p = await player(browser, nick, o);
  await p.click('text=Jogar com amigos');
  await until(async () => (await peek(p))?.host, 'mesa aberta', 30000);
  return [p, await p.evaluate(() => '#/m/' + window.cacapa.session.value.code)];
}
/** Espera as bolas pararem nas duas telas e exige estado idêntico. */
export async function synced(ps, what, ms = 30000) {
  return until(async () => {
    const v = await Promise.all(ps.map(peek));
    return v.every((x) => x && x.rev === v[0].rev && x.epoch === v[0].epoch && x.balls === v[0].balls && !x.anim) && v;
  }, 'telas iguais: ' + what, ms);
}
/** Posição das bolas desenhadas na tela, não só no estado. */
export const drawn = (p) => p.evaluate(() => JSON.stringify([...window.cacapa.ctrl.value.stage.balls].map(([k, m]) => [k, +(m.mesh ?? m.group ?? m).position.x.toFixed(4), +(m.mesh ?? m.group ?? m).position.z.toFixed(4)]).sort((a, b) => a[0] - b[0])));
/** Joga uma vez com os controles da tela (arrasta a força) por quem estiver na vez. */
export async function play(ps, power = 0.6) {
  const p = await until(async () => { for (const q of ps) { const v = await peek(q); if (v?.myTurn || (v?.pending && v.up[v.pending.who] === v.me && !v.anim)) return q; } }, 'alguém na vez', 30000);
  const v = await peek(p);
  if (v.pending) { await p.click('.decide .choices button >> nth=0'); await until(async () => (await peek(p)).shotNo > v.shotNo, 'decisão aceita'); return play(ps, power); }
  await p.evaluate(() => { const c = window.cacapa.ctrl.value; if (document.querySelector('.ask-pocket')) c.choosePocket(0); });
  // A barra entra deslizando: só mede depois que ela para.
  await p.locator('.power .track').hover({ trial: true });
  const b = await p.locator('.power .track').boundingBox();
  const x = b.x + b.width / 2;
  await p.mouse.move(x, b.y + 8);
  await p.mouse.down();
  await p.mouse.move(x, b.y + 12 + 210 * power, { steps: 6 });
  await p.mouse.up();
  await until(async () => (await peek(p)).shotNo > v.shotNo, 'tacada aceita');
  return p;
}
