/** Fotografa a mesma tacada com cada linha de mira, em src/ui/miras. Uso: `npm run dev -- --port 4517` e depois `URL=http://localhost:4517/ node e2e/miras.mjs`. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, player, until } from './lib.mjs';
import { aim, scene } from './cena.mjs';

const out = new URL('../src/ui/miras/', import.meta.url).pathname, W = 480, H = 320;
mkdirSync(out, { recursive: true });
const b = await launch(), views = [];
await Promise.all(['Completa', 'Parcial', 'Desligada'].map(async (guide) => {
  const p = await player(b, 'Marina', { size: { width: W * 3, height: H * 3 } });
  // Sem movimento: o contorno da bola visada para de pulsar e as fotos ficam comparáveis.
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await scene(p, guide);
  await p.evaluate(() => {
    const s = window.cacapa.session.value, st = structuredClone(s.state.value), g = st.match.game;
    const at = { 0: [0.38, 0.02], 3: [0.1, 0.36], 8: [-0.62, 0.05], 10: [-0.42, -0.34], 5: [0.62, 0.42], 14: [-0.6, 0.44] };
    g.balls = Object.entries(at).map(([id, [x, y]]) => ({ id: Number(id), x, y }));
    st.match.shotNo++; st.rev++; s.set(st);
  });
  await until(() => p.evaluate(() => { const c = window.cacapa.ctrl.value; return c.myTurn && Math.abs(c.cue.x - 0.38) < 1e-6; }), 'mesa montada');
  await p.waitForTimeout(400);
  // Contato que manda a 3 para a caçapa do meio.
  await p.evaluate(() => {
    const c = window.cacapa.ctrl.value, st = c.stage, D = st.g.spec.R * 2, k = st.g.pockets.reduce((a, q) => (Math.hypot(q.mx - 0.0, q.my - 0.7) < Math.hypot(a.mx - 0.0, a.my - 0.7) ? q : a));
    const l = Math.hypot(k.mx - 0.1, k.my - 0.36);
    window.alvo = [0.1 - ((k.mx - 0.1) / l) * D, 0.36 - ((k.my - 0.36) / l) * D];
  });
  await aim(p, ...(await p.evaluate(() => window.alvo)));
  await p.evaluate(() => { const c = window.cacapa.ctrl.value; c.setPower(0.32); c.setCam('livre'); Object.assign(c.stage.orbit, { yaw: 1.25, pitch: 0.72, dist: 1.5 }); });
  await p.addStyleTag({ content: '#app *:not(:has(canvas)):not(canvas) { visibility: hidden !important; } canvas { visibility: visible !important; }' });
  await until(() => p.evaluate((none) => { const g = window.cacapa.ctrl.value.stage.guide; return none ? !g.group.visible : g.opacity.value > 0.995; }, guide === 'Desligada'), 'linha inteira');
  await p.waitForTimeout(1500);
  // As três fotos só servem para comparar se forem da mesma tacada, vistas do mesmo lugar.
  views.push(await p.evaluate(() => { const c = window.cacapa.ctrl.value, r = (v) => v.toFixed(3); return [c.dx, c.dy, c.cue.x, c.cue.y, ...c.stage.camera.position.toArray()].map(r).join(); }));
  const png = (await p.screenshot({ clip: { x: 560, y: 185, width: 660, height: 440 } })).toString('base64');
  const webp = await p.evaluate(async ([d, w, h]) => {
    const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode();
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, w, h);
    return c.toDataURL('image/webp', 0.82).split(',')[1];
  }, [png, W, H]);
  writeFileSync(`${out}${guide.toLowerCase()}.webp`, Buffer.from(webp, 'base64'));
  writeFileSync(`${process.env.FOTO ?? '/tmp'}/mira-${guide}.png`, Buffer.from(png, 'base64'));
}));
await b.close();
if (new Set(views).size !== 1) throw new Error(`fotos diferentes: ${views.join(' | ')}`);
