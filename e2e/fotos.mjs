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
];
const only = process.argv[2];
for (const [i, f] of lanes.entries()) if (!only || +only === i) await f();
await b.close();
