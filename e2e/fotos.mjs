// Refaz as imagens da documentação: npm run dev -- --port 4518, depois URL=http://localhost:4518/ node e2e/fotos.mjs
import { launch, peek, player, until } from './lib.mjs';

const OUT = new URL('../docs/img/', import.meta.url).pathname;
const b = await launch();
const shot = async (p, n, ms = 700) => { await p.waitForTimeout(ms); await p.screenshot({ path: `${OUT}${n}.jpg`, type: 'jpeg', quality: 86 }); };
/** Partida em andamento, com bolas espalhadas e a vez de quem fotografa. */
async function scene(p, guide) {
  await p.click('text=Jogar contra o bot');
  await p.waitForSelector('.lobby');
  await p.click(`.opts >> text=${guide}`);
  await p.click('button:has-text("Começar")');
  await until(async () => (await peek(p)).phase === 'playing', 'começou');
  await p.evaluate(() => {
    const s = window.cacapa.session.value, st = structuredClone(s.state.value), g = st.match.game, k = st.match.players.indexOf(s.id);
    Object.assign(g, { phase: 'play', turn: k, inHand: null, pending: null, canPush: false });
    g.groups[k] = 'a'; g.groups[1 - k] = 'b';
    const at = { 0: [-0.75, -0.3], 3: [0.28, 0.12], 8: [0.72, -0.38], 10: [0.1, 0.45], 11: [-0.9, 0.42], 5: [0.95, 0.3], 14: [0.55, 0.05], 2: [-0.2, -0.48], 9: [0.4, -0.5], 7: [0.9, -0.1] };
    g.balls = g.balls.filter((q) => at[q.id]).map((q) => ({ id: q.id, x: at[q.id][0], y: at[q.id][1] }));
    g.potted = [1, 4, 6, 12, 13, 15].map((id) => ({ id, by: id < 8 ? k : 1 - k }));
    st.match.deadline = s.now() + 600000; st.match.shotNo++; st.match.lastShot = null; st.rev++;
    s.set(st);
  });
  await until(async () => (await peek(p)).myTurn, 'minha vez');
}
const aim = (p, x, y) => p.evaluate(([x, y]) => { const c = window.cacapa.ctrl.value, q = c.cue; c.rotate(Math.atan2(y - q.y, x - q.x) - Math.atan2(c.dy, c.dx)); }, [x, y]);
const size = { width: 1360, height: 800 };
await Promise.all([
  (async () => {
    const p = await player(b, 'Marina', { size, quality: 'alta' });
    await shot(p, 'inicio', 1500);
    await scene(p, 'Parcial');
    await aim(p, 0.24, 0.085);
    await shot(p, 'parcial', 3000);
    await p.click('.spin-mini');
    const f = await p.locator('.face.big').boundingBox();
    await p.mouse.click(f.x + f.width * 0.36, f.y + f.height * 0.68);
    await shot(p, 'efeito', 1200);
    await p.keyboard.press('Escape');
    await p.click('.top [aria-label="Rádio"]');
    await p.click('text=Blues de salão');
    await shot(p, 'radio', 6000);
  })(),
  (async () => {
    const p = await player(b, 'Marina', { size, quality: 'alta' });
    await scene(p, 'Completa');
    await aim(p, 0.24, 0.085);
    await shot(p, 'completa', 3000);
    await p.click('.cams button >> nth=1');
    await shot(p, 'de-cima', 3000);
  })(),
  (async () => {
    const p = await player(b, 'Marina', { size: { width: 390, height: 800 }, quality: 'alta', hasTouch: true, isMobile: true });
    await scene(p, 'Parcial');
    await aim(p, 0.24, 0.085);
    await shot(p, 'celular', 3000);
  })(),
]);
await b.close();
