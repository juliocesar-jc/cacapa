// Refaz as imagens da documentação: npm run dev -- --port 4518, depois URL=http://localhost:4518/ node e2e/fotos.mjs [grupo]
import { aim, scene } from './cena.mjs';
import { launch, player } from './lib.mjs';

const OUT = new URL('../docs/img/', import.meta.url).pathname;
const b = await launch();
const shot = async (p, n, ms = 700) => { await p.waitForTimeout(ms); await p.screenshot({ path: `${OUT}${n}.jpg`, type: 'jpeg', quality: 86 }); };
const size = { width: 1360, height: 800 };
// Uma tela por vez: sem placa de vídeo, a qualidade alta em paralelo estoura o tempo da foto.
const lanes = [
  async () => {
    const p = await player(b, 'Marina', { size, quality: 'alta' });
    await shot(p, 'inicio', 1500);
    await scene(p, 'Parcial');
    await aim(p, 0.24, 0.085);
    await shot(p, 'parcial', 3000);
    await p.click('.spin-mini');
    const f = await p.locator('.face.big').boundingBox();
    await p.mouse.click(f.x + f.width * 0.36, f.y + f.height * 0.68);
    await shot(p, 'efeito', 4000);
    await p.keyboard.press('Escape');
    await p.click('.top [aria-label="Rádio"]');
    await p.click('text=Blues de salão');
    await shot(p, 'radio', 6000);
  },
  async () => {
    const p = await player(b, 'Marina', { size, quality: 'alta' });
    await scene(p, 'Completa');
    await aim(p, 0.24, 0.085);
    await shot(p, 'completa', 3000);
    await p.click('.cams button >> nth=1');
    await shot(p, 'de-cima', 3000);
  },
  async () => {
    const p = await player(b, 'Marina', { size: { width: 390, height: 760 }, quality: 'alta', hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await scene(p, 'Parcial');
    await aim(p, 0.24, 0.085);
    await shot(p, 'celular', 3000);
    await p.click('.cams button');
    await shot(p, 'celular-de-cima', 3000);
    await p.click('.menu-btn');
    await p.click('.menu >> text=Convidar');
    // O endereço da foto é o de exemplo, não o do computador de quem fotografa.
    await p.evaluate(() => { document.querySelector('.invite-url').textContent = 'jogacacapa.vercel.app/#/m/EXEMPLO'; });
    await shot(p, 'convite', 1200);
  },
  async () => {
    const p = await player(b, 'Marina', { size, quality: 'alta' });
    await p.evaluate(() => localStorage.setItem('cacapa.desafios', JSON.stringify({ 'f1': 3, 'f2': 3, 'f3': 2, 'f4': 3, 'f5': 3, 'f6': 2 })));
    await p.reload();
    await p.waitForSelector('.home');
    await p.click('text=Desafios');
    await shot(p, 'desafios', 9000);
    await p.click('.drill-grid button >> nth=2');
    await p.waitForTimeout(1500);
    await p.click('[aria-label="Ver solução"]');
    await shot(p, 'replay', 3200);
  },
  async () => {
    const p = await player(b, 'Marina', { size, quality: 'alta' });
    await p.click('text=Jogar contra o bot');
    await p.waitForSelector('.lobby');
    await p.click('.hall.noite'); await p.click('.cloths button >> nth=5'); await p.click('.cues button >> nth=2');
    await p.evaluate(() => document.querySelector('.looks').scrollIntoView({ block: 'end' }));
    await shot(p, 'aparencia', 2500);
    await p.click('.hall.clube'); await p.click('.cloths button >> nth=0');
    await p.click('[aria-label="Formato"] >> text=Copa de 8');
    await p.click('text=Sortear a chave');
    await p.waitForSelector('.score');
    await p.waitForTimeout(1500);
    await p.evaluate(() => { const s = window.cacapa.session.value, m = s.state.value.match; s.bot.port.act(m.players.find((x) => x !== s.id), { t: 'concede' }); });
    await p.waitForSelector('.cup-end', { timeout: 40000 });
    await shot(p, 'campeonato', 2000);
  },
];
const only = process.argv[2];
for (const [i, f] of lanes.entries()) if (!only || +only === i) await f();
await b.close();
