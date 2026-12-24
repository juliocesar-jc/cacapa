import { peek, until } from './lib.mjs';

/** Partida em andamento, com bolas espalhadas e a vez de quem fotografa. */
export async function scene(p, guide) {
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
export const aim = (p, x, y) => p.evaluate(([x, y]) => { const c = window.cacapa.ctrl.value, q = c.cue; c.rotate(Math.atan2(y - q.y, x - q.x) - Math.atan2(c.dy, c.dx)); }, [x, y]);
