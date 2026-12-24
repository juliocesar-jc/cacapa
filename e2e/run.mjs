// Partidas de verdade em navegadores de verdade.
//   npm run build && npx vite preview --port 4517   (em outro terminal)
//   npm run e2e            roda todos os cenários, até 3 por vez
//   npm run e2e -- fila    roda só os citados
import { spawn } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import jsQR from 'jsqr';
import { aim, scene } from './cena.mjs';
import { drawn, launch, OUT, peek, play, player, synced, table, until } from './lib.mjs';

const ok = (c, t) => { if (!c) throw new Error('falhou: ' + t); console.log('  ok', t); };
const seated = (v) => v.seats.indexOf(v.me);
/** Duas abas na mesma mesa, partida começada. */
async function duo(b, o = {}) {
  const [A, hash] = await table(b, 'Marina', o);
  const B = await player(b, 'Caio', { ...o, hash, ctx: o.apart ? undefined : A.context() });
  await until(async () => (await peek(A))?.seats.every(Boolean) && (await peek(B))?.seats.every(Boolean), 'dois sentados', 40000);
  await A.click('text=Começar');
  await until(async () => (await peek(B)).phase === 'playing', 'partida começou para os dois');
  return [A, B, hash];
}
const crash = async (p) => { const c = await p.context().newCDPSession(p); c.send('Page.crash').catch(() => {}); await new Promise((r) => setTimeout(r, 300)); };

/** Internet cai (a aba continua aberta, achando que ainda manda) e depois volta. */
const cut = (p) => p.evaluate(() => { const m = window.cacapa.session.value.mesh; window.volta = { accept: m.accept, publish: m.publish, send: m.send }; m.accept = () => {}; m.publish = async () => {}; m.send = () => {}; for (const q of m.peers.values()) m.closeLink(q); });
const uncut = (p) => p.evaluate(() => { const m = window.cacapa.session.value.mesh; for (const k in window.volta) delete m[k]; });

const tests = {
  async duo(b) {
    const [A, B] = await duo(b);
    const first = (await peek(A)).turn;
    const s = (await peek(A)).me === first ? [A, B] : [B, A];
    await s[0].evaluate(() => window.cacapa.ctrl.value.rotate(0.01));
    await until(() => s[1].evaluate(() => !!window.cacapa.session.value.aim), 'mira do outro chega');
    ok(true, 'mira do adversário aparece ao vivo');
    for (let i = 0; i < 5; i++) {
      await play([A, B], [0.95, 0.5, 0.7, 0.3, 0.8][i]);
      const [a] = await synced([A, B], 'tacada ' + (i + 1));
      ok((await drawn(A)) === (await drawn(B)), `tacada ${a.shotNo}: bolas no mesmo lugar nas duas telas`);
      if (a.phase !== 'playing') break;
    }
    return [A, B];
  },
  async fila(b) {
    const [A, B, hash] = await duo(b);
    const C = await player(b, 'Bia', { hash, ctx: A.context() });
    const D = await player(b, 'Teo', { hash, ctx: A.context() });
    await until(async () => (await peek(C))?.phase === 'playing' && (await peek(D))?.phase === 'playing', 'entram no meio');
    ok(!(await peek(C)).myTurn && seated(await peek(C)) < 0, 'quem chega depois só assiste');
    await C.evaluate(() => window.cacapa.session.value.dispatch({ t: 'queue', on: true }));
    await until(async () => (await peek(A)).queue.length === 1, 'Bia na fila');
    await D.evaluate(() => window.cacapa.session.value.dispatch({ t: 'queue', on: true }));
    await until(async () => (await peek(A)).queue.length === 2, 'Teo na fila');
    await play([A, B], 0.6);
    await synced([A, B, C, D], 'jogadores e plateia');
    ok((await drawn(A)) === (await drawn(C)), 'plateia vê a mesma mesa');
    const loser = await peek(B), winner = await peek(A), c = await peek(C), d = await peek(D);
    await B.evaluate(() => window.cacapa.session.value.dispatch({ t: 'concede' }));
    await until(async () => (await peek(C)).phase === 'result', 'fim');
    await C.screenshot({ path: OUT + 'fila.png' });
    const v = await until(async () => { const x = await peek(C); return x.phase === 'playing' && x; }, 'desafiante entra sozinho', 20000);
    ok(v.seats.includes(winner.me) && v.seats.includes(c.me), 'vencedor fica e o primeiro da fila entra');
    ok(v.queue.join() === [d.me, loser.me].join(), 'perdedor vai para o fim da fila');
    await play([A, C], 0.7);
    await synced([A, B, C, D], 'partida nova');
    ok(true, 'partida nova anda para todos');
    return [A, B, C, D];
  },
  async queda(b) {
    const [A, B] = await duo(b);
    await play([A, B], 0.6);
    await synced([A, B], 'antes da queda');
    const before = await peek(B);
    await B.reload();
    await B.waitForSelector('.score');
    // A partida retoma na batida seguinte do anfitrião.
    await until(async () => { const v = await peek(A); return v.online.length === 2 && v.paused === null; }, 'partida retomada');
    const [a, back] = await synced([A, B], 'depois de recarregar');
    ok(back.me === before.me && back.balls === before.balls && a.paused === null, 'recarregar volta ao mesmo lugar, mesma mesa');
    await crash(B);
    await until(async () => (await peek(A)).paused !== null, 'pausa quando some', 20000);
    await A.waitForSelector('.pause');
    await A.screenshot({ path: OUT + 'queda.png' });
    ok(await A.isDisabled('text=Vencer por W.O.'), 'W.O. só depois de um tempo');
    await A.click('text=Bot no lugar');
    ok((await until(async () => { const x = await peek(A); return x.paused === null && x; }, 'bot assume')).paused === null, 'bot assume o lugar');
    const n = (await peek(A)).shotNo;
    for (let i = 0; i < 6 && (await peek(A)).phase === 'playing'; i++) {
      const v = await peek(A);
      if (v.shotNo > n + 1) break;
      if (v.myTurn || (v.pending && v.seats[v.pending.who] === v.me)) await play([A], 0.4);
      await A.waitForTimeout(2500);
    }
    ok((await peek(A)).shotNo > n, 'jogo segue com o bot');
    return [A];
  },
  async fecha(b) {
    const [A, B, hash] = await duo(b);
    await play([A, B], 0.6);
    const [, v] = await synced([A, B], 'antes');
    await B.close();
    await until(async () => (await peek(A)).paused !== null, 'pausa ao fechar a aba', 15000);
    const B2 = await player(b, 'Caio', { hash, ctx: A.context() });
    await until(async () => (await peek(A)).paused === null, 'retoma', 20000);
    const [, w] = await synced([A, B2], 'reabriu o link');
    ok(w.me === v.me && w.balls === v.balls, 'fechou a aba, abriu o link de novo e voltou ao lugar');
    await A.evaluate(() => window.cacapa.session.value.dispatch({ t: 'chat', text: 'opa' }));
    await until(async () => (await peek(B2)).chat.includes('opa'), 'conversa chega');
    return [A, B2];
  },
  async wo(b) {
    const [A, B] = await duo(b);
    await crash(B);
    await until(async () => (await peek(A)).paused !== null, 'pausa', 20000);
    await A.evaluate(() => { const s = window.cacapa.session.value, st = structuredClone(s.state.value); for (const m of st.members) if (m.lostAt) m.lostAt -= 50000; st.rev++; s.set(st); });
    await A.click('text=Vencer por W.O.');
    const v = await until(async () => { const x = await peek(A); return x.phase === 'result' && x; }, 'resultado');
    ok(v.result.winner === v.me && v.result.reason === 'walkover', 'vitória por W.O.');
    return [A];
  },
  async anfitriao(b) {
    let [A, B, hash] = await duo(b);
    const C = await player(b, 'Bia', { hash, ctx: A.context() });
    await until(async () => (await peek(C))?.phase === 'playing', 'plateia');
    await play([A, B], 0.6);
    await synced([A, B, C], 'antes');
    // Máquina sobrecarregada pode já ter trocado o anfitrião: derruba quem manda agora.
    if (!(await peek(A)).host) [A, B] = [B, A];
    const a0 = await peek(A);
    await cut(A);
    const v = await until(async () => { const x = await peek(B); return x.host && x; }, 'outro assume o comando', 25000);
    ok(v.epoch > a0.epoch && v.balls === a0.balls && v.phase === 'playing', 'partida intacta com novo anfitrião');
    await until(async () => (await peek(B)).paused !== null, 'pausa');
    ok(true, 'pausada esperando quem caiu');
    ok((await until(async () => { const x = await peek(C); return !x.host && x.epoch === v.epoch && x; }, 'plateia segue')).epoch === v.epoch, 'plateia segue o novo anfitrião');
    ok((await peek(A)).host, 'quem ficou sem internet ainda se acha anfitrião');
    await uncut(A);
    const r = await until(async () => { const x = await peek(A); return x.epoch >= v.epoch && x; }, 'volta', 20000);
    ok(r.me === a0.me && !r.host, 'quem caiu volta para o próprio lugar, sem brigar pelo comando');
    await until(async () => (await peek(B)).paused === null, 'despausa');
    await play([A, B], 0.5);
    await synced([A, B, C], 'depois');
    ok(true, 'partida continua sincronizada');
    return [B, C];
  },
  async recarrega(b) {
    const [A, B] = await duo(b);
    await play([A, B], 0.7);
    const [v] = await synced([A, B], 'antes');
    await Promise.all([A.reload(), B.reload()]);
    const w = await until(async () => { const x = await Promise.all([peek(A), peek(B)]); return x.every((y) => y?.phase === 'playing' && y.paused === null && y.online.length === 2) && x[0].host !== x[1].host && x[0].rev === x[1].rev && x; }, 'os dois de volta', 40000);
    ok(w[0].balls === v.balls && w[0].shotNo === v.shotNo, 'os dois caem ao mesmo tempo e a partida volta igual');
    await play([A, B], 0.5);
    await synced([A, B], 'depois');
    return [A, B];
  },
  async sair(b) {
    const [A, B] = await duo(b);
    await A.click('.top [aria-label="Sair da mesa"]');
    await A.click('text=Desistir e sair');
    const v = await until(async () => { const x = await peek(B); return x.phase === 'result' && x.host && x; }, 'quem fica vence e assume', 15000);
    ok(v.result.winner === v.me, 'anfitrião sai: o outro vence e vira anfitrião');
    await A.waitForSelector('.home');
    ok(true, 'quem saiu volta ao início');
    return [A, B];
  },
  async rede(b) {
    const [A, B] = await duo(b, { net: 'real', apart: true });
    const l = await until(async () => { const x = Object.values((await peek(A)).links); return x.some((y) => y.direct) && x; }, 'ligação direta WebRTC', 30000);
    ok(true, 'conexão direta pela internet: ' + JSON.stringify(l));
    for (const p of [0.9, 0.5]) { await play([A, B], p); await synced([A, B], 'rede real'); }
    ok((await drawn(A)) === (await drawn(B)), 'mesma mesa pela rede real');
    return [A, B];
  },
  async ponte(b) {
    const [A, B] = await duo(b, { net: 'relay', apart: true });
    for (const p of [0.9, 0.5]) { await play([A, B], p); await synced([A, B], 'ponte'); }
    ok(Object.values((await peek(A)).links).every((x) => !x.direct), 'sem WebRTC, joga pela ponte cifrada');
    ok((await drawn(A)) === (await drawn(B)), 'mesma mesa pela ponte');
    return [A, B];
  },
  async radio(b) {
    const [A, B] = await duo(b);
    const yt = (p) => p.evaluate(() => { const y = window.cacapa.radio; return { status: y.status.value, pos: y.pos() }; });
    // O primeiro carregamento do player se perde para o amigo: a rádio tem de se recuperar sozinha.
    let lost = 0;
    await B.route(/youtube-nocookie\.com\/embed/, (r) => (lost++ ? r.continue() : r.abort()));
    await A.click('.top [aria-label="Rádio"]');
    for (const v of ['https://youtu.be/M7lc1UVf-VE', 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=3']) {
      await A.fill('.add input', v);
      await A.click('.found .primary');
      await A.waitForSelector('.found', { state: 'detached' });
    }
    const r = await until(async () => { const x = (await peek(B)).radio; return x.current && x.queue.length === 1 && x; }, 'fila chega ao amigo');
    ok(r.current.vid === 'M7lc1UVf-VE' && r.queue[0].vid === 'jNQXAC9IVRw', 'fila igual para os dois: ' + r.current.title);
    await until(async () => (await yt(A)).status === 'playing' && (await yt(B)).status === 'playing', 'toca nos dois', 40000);
    ok(lost > 1, 'player que não carrega é refeito sozinho');
    await A.waitForTimeout(3500);
    const [a, c] = await Promise.all([yt(A), yt(B)]);
    ok(Math.abs(a.pos - c.pos) < 1.2, `mesma música no mesmo ponto: ${a.pos.toFixed(1)} s e ${c.pos.toFixed(1)} s`);
    await A.screenshot({ path: OUT + 'radio.png' });
    await B.click('.dock [aria-label="Próxima"]');
    await until(async () => (await peek(A)).radio.current?.vid === 'jNQXAC9IVRw', 'amigo pula a faixa');
    ok(true, 'os dois controlam a fila');
    await A.click('.dock [aria-label="Pausar"]');
    await until(async () => (await yt(B)).status === 'paused', 'pausa nos dois', 15000);
    ok(true, 'pausa vale para os dois');
    return [A, B];
  },
  async caixa(b) {
    const [A] = await table(b, 'Marina');
    const [, pop] = await Promise.all([
      (async () => {
        await A.click('.top [aria-label="Rádio"]');
        await A.fill('.add input', 'https://youtu.be/M7lc1UVf-VE');
        await A.click('.found .primary');
        await A.waitForTimeout(1000);
        await A.click('text=Som avançado');
        await A.click('text=Usar caixa de som real');
      })(),
      A.waitForEvent('popup', { timeout: 20000 }),
    ]);
    await pop.waitForLoadState();
    await until(async () => (await A.evaluate(() => window.cacapa.radio.status.value)) === 'playing', 'toca na janelinha', 30000);
    ok(true, 'vídeo toca na janelinha');
    await A.click('text=Ligar na caixa');
    await A.waitForSelector('text=Caixa de som real ligada.', { timeout: 10000 });
    const lv = await until(async () => { const x = await A.evaluate(() => window.cacapa.radio.level()); return x > 0.02 && x; }, 'som chega ao filtro', 25000);
    ok(true, 'áudio do YouTube passa pelo filtro, nível ' + lv.toFixed(2));
    await A.screenshot({ path: OUT + 'caixa.png' });
    await A.click('text=Desligar');
    await until(async () => pop.isClosed(), 'janelinha fecha');
    ok(true, 'desliga e volta ao modo normal');
    return [A];
  },
  /** Alguém com o link e o código do jogo alterado tenta mandar na mesa. */
  async ataque(b) {
    const [A, B, hash] = await duo(b);
    await play([A, B], 0.5);
    await synced([A, B], 'antes');
    const X = await player(b, 'Invasor', { hash, ctx: A.context() });
    await until(async () => (await peek(X))?.phase === 'playing' && (await peek(X)).online.length === 3, 'invasor assiste');
    const a0 = await peek(A);
    await X.evaluate(async () => {
      const s = window.cacapa.session.value, m = s.mesh, st = s.state.value, now = Date.now();
      const win = structuredClone(st);
      win.host = s.id; win.epoch++; win.rev++; win.match.wins = [9, 9]; win.chat.push({ id: 'x', by: s.id, nick: 'x', hue: 1, text: 'INVADIDO', at: now });
      // 1. Toma o lugar do anfitrião. 2. Finge que o estado é do anfitrião.
      m.send({ k: 'state', s: win, now }); m.send({ k: 'state', s: { ...win, host: st.host }, now });
      // 3. Lixo. 4. Joga e desiste pelos outros. 5. Expulsa.
      for (const bad of [null, [], {}, { ...win, members: null }, { ...win, match: { game: {} } }, { ...win, epoch: 1e300 }]) m.send({ k: 'state', s: bad, now });
      const me = m.user, f = m.me;
      for (const id of st.match.players) {
        m.user = id; m.me = id + '.falso';
        m.send({ k: 'int', iid: 'z' + id, i: { t: 'concede' } }, { relay: true });
        m.send({ k: 'bye', leave: true }, { relay: true });
      }
      m.user = me; m.me = f;
      for (const i of [{ t: 'concede' }, { t: 'kick', id: st.match.players[0] }, { t: 'config', patch: { mode: 'bola9' } }, { t: 'sub', level: 'toString' }, { t: 'radio', op: { o: 'add', vid: '"><img src=x>', title: 1 } }, 5, null]) m.send({ k: 'int', iid: Math.random().toString(36), i });
      // 6. Enxurrada.
      for (let k = 0; k < 400; k++) m.send({ k: 'int', iid: 'c' + k, i: { t: 'chat', text: 'spam ' + k } });
    });
    await A.waitForTimeout(4000);
    const [a, c] = await Promise.all([peek(A), peek(B)]);
    ok(a.phase === 'playing' && a.balls === a0.balls && a.epoch === a0.epoch && c.epoch === a0.epoch, 'ninguém toma o comando nem encerra a partida dos outros');
    ok(!a.chat.includes('INVADIDO') && !c.chat.includes('INVADIDO'), 'estado forjado recusado');
    ok(a.chat.filter((t) => t.startsWith('spam')).length <= 6, 'enxurrada na conversa segurada');
    await play([A, B], 0.5);
    await synced([A, B], 'depois');
    const h = a.host ? A : B, x = await peek(X);
    await h.evaluate((id) => window.cacapa.session.value.kick(id), x.me);
    await X.waitForSelector('text=/removeu|removido/', { timeout: 10000 });
    ok(!(await peek(h)).names[x.me], 'invasor removido');
    return [A, B];
  },
  /** Os pedidos de interface, conferidos na tela. */
  async interface(b) {
    const p = await player(b, 'Marina', { size: { width: 1360, height: 800 } });
    await p.click('text=Jogar contra o bot');
    const box = async (t) => p.locator(`.lobby footer button:has-text("${t}")`).boundingBox();
    const [go, inv] = [await box('Começar'), await box('Convidar')];
    ok(go.height === inv.height && go.width === inv.width && go.y < inv.y, 'Começar em cima, convite embaixo, mesma altura');
    await p.click('.lobby footer >> text=Convidar');
    await p.waitForSelector('dialog[open] .qr');
    const png = (await p.locator('.qr').screenshot()).toString('base64');
    const px = await p.evaluate(async (b64) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return { w: i.width, h: i.height, d: [...g.getImageData(0, 0, i.width, i.height).data] }; }, png);
    const read = jsQR(Uint8ClampedArray.from(px.d), px.w, px.h)?.data;
    ok(read === (await p.evaluate(() => location.href)), 'QR code na tela leva à mesa: ' + read);
    await p.keyboard.press('Escape');
    ok((await p.locator('.opts .ask').count()) >= 4, 'cada regra tem botão de explicação');
    await p.click('[aria-label="Explicar: Linhas de mira"]');
    await p.waitForSelector('.more:has-text("Parcial")');
    await p.click('.opts >> text=Desligada');
    await p.click('text=Começar');
    await until(async () => (await peek(p)).phase === 'playing', 'começou');
    ok((await p.locator('[title], input[type=range], input[type=checkbox]').count()) === 0, 'nenhum title nem controle nativo');
    await p.evaluate(() => { const s = window.cacapa.session.value, st = structuredClone(s.state.value); st.match.game.turn = st.match.game.breaker = st.match.players.indexOf(s.id); st.rev++; s.set(st); });
    await until(async () => (await peek(p)).myTurn, 'minha vez');
    await p.hover('.top [aria-label="Rádio"]');
    await p.waitForSelector('#dica:popover-open');
    ok(true, 'tooltip aparece');
    const t = await p.locator('.power .track').boundingBox();
    await p.mouse.move(t.x + 20, t.y + 20); await p.mouse.down(); await p.mouse.move(300, 300, { steps: 5 }); await p.mouse.move(200, 60, { steps: 5 });
    ok((await p.evaluate(() => getSelection().toString())) === '', 'puxar a força não seleciona texto');
    await p.keyboard.press('Escape'); await p.mouse.up();
    ok((await peek(p)).shotNo === 0, 'Esc cancela a tacada');
    await p.click('.plate.p1');
    await p.waitForSelector('.ficha >> text=Encaçapadas');
    ok((await p.locator('dialog[open]').count()) === 0, 'ficha do adversário abre sem modal');
    await p.click('.top [aria-label="Mesa e fila"]');
    await p.click('text=Propor impasse');
    await p.waitForSelector('dialog[open] >> text=progresso');
    const id = await p.evaluate(() => JSON.stringify(window.cacapa.session.value.state.value.match.game.seed));
    await p.click('text=Continuar jogando');
    ok(id === (await p.evaluate(() => JSON.stringify(window.cacapa.session.value.state.value.match.game.seed))), 'impasse pede confirmação antes');
    await p.click('.tabs >> text=Conversa');
    await p.fill('.chat input', 'me dá uma dica?');
    await p.keyboard.press('Enter');
    const reply = await until(() => p.evaluate(() => { const c = window.cacapa.session.value.state.value.chat, k = c.findIndex((m) => /dica/.test(m.text)); return c.slice(k + 1).find((m) => m.by.startsWith('bot:'))?.text; }), 'bot responde', 12000);
    ok(true, 'bot responde: ' + reply);
    await p.keyboard.press('Escape');
    await p.keyboard.press('?');
    await p.waitForSelector('dialog[open] >> text=Como jogar');
    ok(true, 'ajuda abre com ?');
    return [p];
  },
  /** O painel de efeito não pode se mexer enquanto o dedo escolhe, e a bola entra na caçapa sem parar no ar. */
  async efeito(b) {
    const out = [];
    for (const [nome, o] of [['computador', {}], ['celular', { size: { width: 390, height: 780 }, hasTouch: true, isMobile: true }], ['deitado', { size: { width: 780, height: 390 }, hasTouch: true, isMobile: true }]]) {
      const p = await player(b, 'Marina', o);
      await scene(p, 'Parcial');
      // Branca colada na tabela: é onde aparecem também os avisos de inclinação.
      await p.evaluate(() => { const c = window.cacapa.ctrl.value; c.setCam('mira'); });
      await p.click('.spin-mini');
      await p.waitForTimeout(500);
      const at = () => p.evaluate(() => ['.face.big', '.spin-panel', '.tilt', '.spin-mini'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => n.toFixed(2)).join(); }).join('|'));
      const seen = new Set(), names = new Set(), f = await p.locator('.face.big').boundingBox();
      await p.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
      await p.mouse.down();
      for (let i = 0; i <= 40; i++) {
        const a = i * 0.47, r = (i / 40) * 0.24 * f.width;
        await p.mouse.move(f.x + f.width / 2 + Math.cos(a) * r, f.y + f.height / 2 + Math.sin(a) * r);
        await p.evaluate(() => { const c = window.cacapa.ctrl.value; c.minElev.value = Math.random() < 0.5 ? 0 : 0.3; });
        seen.add(await at());
        names.add(await p.textContent('.spin-panel header strong'));
      }
      await p.mouse.up();
      ok(names.size >= 6, `${nome}: o texto troca (${names.size} nomes)`);
      if (seen.size > 1) console.log([...seen].slice(0, 3).join('\n'));
      ok(seen.size === 1, `${nome}: nada se mexe durante a escolha`);
      ok(await p.evaluate(() => [...document.querySelectorAll('.spin-panel :is(strong, span, small, p)')].every((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1)), `${nome}: nenhum texto cortado`);
      await p.screenshot({ path: `${OUT}efeito-${nome}.png` });
      if (nome === 'computador') {
        await p.keyboard.press('Escape');
        // Encaçapa de verdade e lê a bola desenhada, quadro a quadro.
        const path = await p.evaluate(async () => {
          const c = window.cacapa.ctrl.value, s = window.cacapa.session.value, st = structuredClone(s.state.value), g = st.match.game, q = c.stage.g.pockets[4];
          g.balls = [{ id: 0, x: 0.7, y: 0.2 }, { id: 3, x: q.mx - Math.sign(q.x) * 0.2, y: q.my - Math.sign(q.y) * 0.2 }, { id: 8, x: -0.5, y: 0.1 }, { id: 9, x: -0.6, y: 0.4 }].map((b) => (b.id ? b : { id: 0, x: q.mx - Math.sign(q.x) * 0.55, y: q.my - Math.sign(q.y) * 0.55 }));
          st.match.shotNo++; st.rev++; s.set(st);
          await new Promise((r) => setTimeout(r, 300));
          c.setDir(g.balls[1].x - g.balls[0].x, g.balls[1].y - g.balls[0].y);
          const out = [];
          c.setPower(0.5); c.shoot();
          const t0 = performance.now();
          await new Promise((done) => { const f = () => { const b = c.stage.balls.get(3), fall = c.anim?.falls.get(3); if (b && fall) out.push([performance.now() - t0, b.x, b.y, b.z, fall.done]); if (fall?.done || performance.now() - t0 > 6000) done(); else requestAnimationFrame(f); }; f(); });
          return out;
        });
        ok(path.length > 4 && path.at(-1)[4], `a bola caiu até o fundo em ${path.length} quadros`);
        ok(path.slice(1).every((q, i) => q[4] || Math.hypot(q[1] - path[i][1], q[2] - path[i][2], q[3] - path[i][3]) > 1e-4), 'e não parou em nenhum quadro');
      }
      out.push(p);
    }
    return out;
  },
  /** Telefone: cada queixa de quem jogou com o dedo, reproduzida com toques de verdade. */
  async toque(b) {
    const p = await player(b, 'Marina', { size: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
    await scene(p, 'Parcial');
    await aim(p, 0.24, 0.085);
    // Efeito: a marca do painel e a sola do taco ficam no mesmo ponto da bola.
    await p.click('.spin-mini');
    for (const [a, b] of [[0.45, 0], [-0.3, 0.3], [0, -0.45]]) {
      await p.evaluate(([a, b]) => window.cacapa.ctrl.value.setTip(a, b), [a, b]);
      await p.waitForTimeout(400);
      const v = await p.evaluate(() => {
        const f = document.querySelector('.face.big').getBoundingClientRect(), m = document.querySelector('.face.big .chalk').getBoundingClientRect();
        const c = window.cacapa.ctrl.value, st = c.stage, q = st.cue.group.position, R = st.g.spec.R, el = c.elevation;
        // Sola em relação ao centro da branca, medida à direita e para cima do taco.
        const x = q.x - c.cue.x, y = -q.z - c.cue.y, z = q.y - R;
        return { panel: [((m.x + m.width / 2 - f.x) / f.width - 0.5) * 2, -((m.y + m.height / 2 - f.y) / f.height - 0.5) * 2], cue: [(x * c.dy - y * c.dx) / R, ((x * c.dx + y * c.dy) * Math.sin(el) + z * Math.cos(el)) / R] };
      });
      const far = Math.max(...v.panel.map((q, i) => Math.abs(q - v.cue[i])));
      if (far > 0.02) throw new Error('falhou: painel e taco discordam ' + JSON.stringify(v));
    }
    ok(true, 'taco encosta onde o painel mostra');
    await p.evaluate(() => window.cacapa.ctrl.value.setTip(0, 0));
    await p.keyboard.press('Escape');
    await p.waitForTimeout(600);
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const drag = async (x, y, dx, dy, n, ms, end = true) => { await touch('touchStart', [[x, y]]); for (let i = 1; i <= n; i++) { await touch('touchMove', [[x + (dx * i) / n, y + (dy * i) / n]]); await p.waitForTimeout(ms / n); } if (end) await touch('touchEnd', []); };
    const get = () => p.evaluate(() => { const c = window.cacapa.ctrl.value, s = c.stage; return { a: (Math.atan2(c.dy, c.dx) * 180) / Math.PI, pitch: s.pitch, dist: s.dist, zoom: s.topZoom, cam: c.cam.value }; });
    const turn = (u, v) => { let d = v.a - u.a; d -= 360 * Math.round(d / 360); return d; };
    const settle = () => p.waitForTimeout(500);
    await p.waitForTimeout(1200);
    let was = await get();
    for (const [x, y] of [[195, 560], [120, 540], [100, 330], [250, 400]]) { await touch('touchStart', [[x, y]]); await touch('touchEnd', []); await settle(); }
    ok(Math.abs(turn(was, await get())) < 1e-6, 'toque no pano ou no taco não mexe na mira');
    await drag(150, 480, 2, 90, 9, 200); await settle();
    let now = await get();
    ok(now.pitch === was.pitch && now.dist === was.dist, 'arrastar para mirar não inclina a câmera');
    was = await get(); await drag(120, 480, 60, 0, 60, 2600); await settle(); now = await get();
    ok(Math.abs(turn(was, now)) > 0.5 && Math.abs(turn(was, now)) < 4, `60 px devagar giram ${Math.abs(turn(was, now)).toFixed(2)}°`);
    was = await get(); await drag(60, 480, 260, 0, 8, 130); await settle(); now = await get();
    ok(Math.abs(turn(was, now)) > 25, `260 px rápido giram ${Math.abs(turn(was, now)).toFixed(0)}°`);
    // Tremor ao soltar: 3 px nos últimos milissegundos não contam.
    await touch('touchStart', [[120, 480]]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [[120 + i * 4, 480]]); await p.waitForTimeout(25); }
    await p.waitForTimeout(250); await touch('touchMove', [[160.5, 480]]); const calm = await get(); await touch('touchMove', [[163, 481]]); await touch('touchEnd', []); await settle();
    ok(Math.abs(turn(calm, await get())) < 0.02, 'soltar o dedo não desloca a mira');
    // Tocar numa bola aponta para ela.
    await aim(p, 0.24, 0.085); await p.waitForTimeout(900);
    const at = await p.evaluate(() => { const c = window.cacapa.ctrl.value, q = c.balls.find((x) => x.id === 14), s = c.stage.project(q.x, q.y); return [s.x, s.y, (Math.atan2(q.y - c.cue.y, q.x - c.cue.x) * 180) / Math.PI]; });
    await touch('touchStart', [[at[0] + 9, at[1] + 9]]); await touch('touchEnd', []); await p.waitForTimeout(1500);
    ok(Math.abs(turn({ a: at[2] }, await get())) < 0.01, 'tocar perto de uma bola aponta para ela');
    // Mão na força: outro dedo na mesa não faz nada, e raspão não taca.
    was = await get();
    const t = await p.locator('.power .track').boundingBox(), x = t.x + 25, y = t.y + 25;
    await touch('touchStart', [[x, y]]); await touch('touchMove', [[x, y + 90]]); await touch('touchStart', [[x, y + 90], [120, 400]]); await touch('touchMove', [[x, y + 90], [190, 430]]);
    ok(Math.abs(turn(was, await get())) < 1e-6, 'outro dedo não estraga a mira ao puxar a força');
    ok(await p.evaluate(() => document.querySelector('.room').classList.contains('pulling')), 'interface sai da frente ao puxar');
    await touch('touchMove', [[x, y + 4], [190, 430]]); await touch('touchEnd', []); await settle();
    ok((await p.evaluate(() => window.cacapa.ctrl.value.myTurn && window.cacapa.ctrl.value.power.value === 0)), 'voltar ao topo cancela');
    // Trocar de câmera a 60 quadros por segundo: nenhum quadro pode dar um tranco.
    const jumps = await p.evaluate(async () => {
      const st = window.cacapa.ctrl.value.stage, cam = st.camera, real = st.updateCamera.bind(st), out = [];
      st.updateCamera = () => {};
      for (let k = 0; k < 4; k++) {
        const was = st.camMode;
        document.querySelector('.cams button').click();
        for (let i = 0; i < 60 && st.camMode === was; i++) await new Promise((r) => setTimeout(r, 50));
        let lq = cam.quaternion.clone(), most = 0, total = 0;
        for (let i = 0; i < 90; i++) { real(1 / 60); const g = (lq.angleTo(cam.quaternion) * 180) / Math.PI; most = Math.max(most, g); total += g; lq = cam.quaternion.clone(); }
        out.push([+most.toFixed(1), Math.round(total)]);
      }
      delete st.updateCamera;
      return out;
    });
    ok(jumps.every(([m, tot]) => tot > 30 && m < 12), 'troca de câmera sem tranco, maior giro por quadro e total: ' + JSON.stringify(jumps));
    // De cima: mesa em pé, pinça aproxima e o zoom não sobra para a próxima tacada.
    await p.click('.cams button');
    // Em máquina lenta a transição demora mais: mede só com a câmera parada.
    let seen = '';
    await until(async () => { await p.waitForTimeout(600); const c = await p.evaluate(() => { const s = window.cacapa.ctrl.value.stage; return s.camMode + s.camera.position.toArray().map((q) => q.toFixed(3)) + s.offset.x.toFixed(0) + s.offset.y.toFixed(0); }); const same = c === seen && c.startsWith('topo'); seen = c; return same; }, 'câmera assenta', 15000);
    const box = await p.evaluate(() => { const c = window.cacapa.ctrl.value.stage, g = c.g.pockets.map((q) => c.project(q.x, q.y)); const xs = g.map((q) => q.x), ys = g.map((q) => q.y); return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), top: Math.min(...ys), left: Math.min(...xs), right: Math.max(...xs), bottom: Math.max(...ys) }; });
    ok(box.h > box.w * 1.8 && box.h > 400, `mesa em pé com ${Math.round(box.h)} px de comprimento`);
    const hud = await p.evaluate(() => ['.score', '.top', '.cams', '.power', '.spin', '.fine'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [q, r.left, r.top, r.right, r.bottom]; }));
    for (const [q, l, tt, rr, bb] of hud) if (l < box.right + 4 && rr > box.left - 4 && tt < box.bottom + 4 && bb > box.top - 4) throw new Error('falhou: ' + q + ' cobre a mesa');
    ok(true, 'nada cobre a mesa vista de cima');
    was = await get();
    await touch('touchStart', [[120, 300]]); await touch('touchStart', [[120, 300], [200, 300]]); for (let i = 1; i <= 6; i++) { await touch('touchMove', [[120 - i * 9, 300], [200 + i * 9, 300]]); await p.waitForTimeout(20); } await touch('touchEnd', []);
    now = await get();
    ok(now.zoom > 1.8 && Math.abs(turn(was, now)) < 1e-6, 'pinça aproxima sem mexer na mira');
    await p.screenshot({ path: OUT + 'pinca.png' });
    await play([p], 0.2);
    await until(async () => !(await peek(p)).anim, 'bolas param', 40000);
    ok((await get()).zoom === 1, 'zoom volta ao normal');
    // Alvos do dedo.
    const small = await p.evaluate(() => { document.querySelector('.menu-btn').click(); return new Promise((r) => setTimeout(() => r([...document.querySelectorAll('.room button')].map((q) => [q.getAttribute('aria-label') ?? q.textContent, q.getBoundingClientRect()]).filter(([, q]) => q.width && (q.width < 43.5 || q.height < 43.5)).map(([n]) => n)), 300)); });
    ok(!small.length, 'todo botão tem pelo menos 44 px ' + small);
    // Girar o aparelho no meio do jogo.
    await p.keyboard.press('Escape'); await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(800);
    const out = await p.evaluate(() => [...document.querySelectorAll('.score, .top, .power, .spin, .fine, .cams')].filter((q) => { const r = q.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight; }).map((q) => q.className));
    ok(!out.length, 'deitado, tudo cabe na tela ' + out);
    return [p];
  },
  /** Vibração: confirma o que a mão faz e fica quieta no resto. */
  async vibra(b) {
    const p = await player(b, 'Marina', { size: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
    await p.evaluate(() => { window.pulsos = []; navigator.vibrate = (v) => { window.pulsos.push([].concat(v).join('-')); return true; }; });
    const take = () => p.evaluate(() => window.pulsos.splice(0));
    await scene(p, 'Parcial');
    await aim(p, 0.24, 0.085);
    await p.waitForTimeout(1200);
    await take();
    await p.waitForTimeout(1500);
    ok(!(await take()).length, 'parado não vibra');
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const t = await p.locator('.power .track').boundingBox(), x = t.x + 25, y = t.y + 25;
    const pull = async (to) => { await touch('touchStart', [[x, y]]); for (let i = 1; i <= 12; i++) { await touch('touchMove', [[x, y + (to * i) / 12]]); await p.waitForTimeout(40); } };
    await pull(t.height * 1.2);
    let v = await take();
    ok(v.includes('22') && v.filter((q) => q === '8').length >= 2 && v.length <= 5, 'puxar marca os degraus e o máximo: ' + v.join(' '));
    await touch('touchMove', [[x, y]]);
    await touch('touchEnd', []);
    v = await take();
    ok(v.at(-1) === '10-40-10', 'voltar ao topo avisa que cancelou: ' + v.join(' '));
    await pull(t.height * 0.4);
    await take();
    const no = (await peek(p)).shotNo;
    await touch('touchEnd', []);
    await until(async () => (await peek(p)).shotNo > no || (await peek(p)).anim, 'tacada sai', 15000);
    v = await take();
    ok(/^\d+$/.test(v[0]) && +v[0] >= 12 && +v[0] <= 40, 'a batida vibra uma vez: ' + v.join(' '));
    // Desligada nos ajustes, nada passa.
    await p.click('.menu-btn');
    await p.click('.menu >> text=Ajustes');
    await p.click('text=Vibrar nos momentos da jogada');
    await until(async () => !(await peek(p)).anim, 'bolas param', 40000);
    await take();
    await p.waitForTimeout(6000);
    ok(!(await take()).length, 'desligada nos ajustes, não vibra');
    return [p];
  },
  /** Os quatro jogos rodando sozinhos: nada pode travar nem dar erro. */
  async modos(b) {
    const ps = await Promise.all(['Bola 8', 'Bola 9', 'Par ou ímpar', 'Sinuca brasileira'].map(async (m) => {
      const p = await player(b, 'Marina', { size: { width: 700, height: 500 } });
      await p.click('text=Jogar contra o bot');
      await p.click('text=Trocar nível');
      await p.click('text=Profissional');
      await p.click(`.modes >> text="${m}"`);
      await p.click('text=Começar');
      await p.evaluate(() => { const s = window.cacapa.session.value, st = structuredClone(s.state.value); st.members.find((x) => x.id === s.id).auto = 'clube'; st.rev++; s.set(st); });
      return [p, m];
    }));
    let last = ps.map(() => [-1, Date.now()]);
    const end = Date.now() + 60000;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 1500));
      for (const [i, [p, m]] of ps.entries()) {
        const v = await peek(p);
        if (v.phase === 'result') continue;
        if (v.shotNo !== last[i][0]) last[i] = [v.shotNo, Date.now()];
        else if (Date.now() - last[i][1] > 30000) throw new Error(m + ' travou na tacada ' + v.shotNo);
      }
    }
    for (const [p, m] of ps) { const v = await peek(p); ok(v.shotNo > 2, `${m}: ${v.shotNo} tacadas, ${v.phase === 'result' ? 'partida terminada' : 'em andamento'}`); }
    return ps.map((x) => x[0]);
  },
};

const args = process.argv.slice(2);
if (args[0] === '--one') {
  // O parâmetro não aceita acento: um pedaço do título "Caçapa Rádio" basta.
  // O Playwright roda mudo; para medir a captura o som precisa existir, só que sem ir às caixas.
  const b = await launch(['--auto-select-tab-capture-source-by-title=apa R', '--disable-audio-output'], { ignoreDefaultArgs: ['--mute-audio'] });
  let code = 0;
  try {
    const ps = await tests[args[1]](b);
    const errs = ps.flatMap((p) => p.errors);
    ok(!errs.length, 'sem erro no console ' + errs.join(' | '));
  } catch (e) {
    code = 1;
    console.log('  ERRO', String(e.message ?? e).slice(0, 600));
    for (const c of b.contexts()) for (const p of c.pages()) { const v = await Promise.race([peek(p).catch(() => null), new Promise((r) => setTimeout(r, 1000))]); if (v) console.log('   ', JSON.stringify({ ...v, balls: undefined, erros: p.errors })); }
  }
  await Promise.race([b.close(), new Promise((r) => setTimeout(r, 3000))]);
  process.exit(code);
}
const names = args.length ? args : Object.keys(tests);
let bad = 0;
const one = (n) => new Promise((done) => {
  const t = Date.now(), c = spawn(process.execPath, [fileURLToPath(import.meta.url), '--one', n]);
  let out = '';
  const kill = setTimeout(() => { out += '  ERRO passou de 150 s\n'; c.kill('SIGKILL'); }, 150000);
  c.stdout.on('data', (d) => { out += d; });
  c.stderr.on('data', (d) => { out += d; });
  c.on('close', (k) => { clearTimeout(kill); if (k !== 0) bad++; console.log(`${k === 0 ? 'PASSOU' : 'FALHOU'} ${n} (${Math.round((Date.now() - t) / 1000)} s)\n${out}`); done(); });
});
const queue = [...names];
// Sem placa de vídeo, cada navegador ocupa vários núcleos: em máquina pequena, um cenário por vez.
const lanes = Math.max(1, Math.min(3, Math.floor(os.availableParallelism() / 6)));
await Promise.all(Array.from({ length: lanes }, async () => { while (queue.length) await one(queue.shift()); }));
console.log(bad ? `${bad} de ${names.length} falharam` : `${names.length} cenários passaram`);
process.exit(bad ? 1 : 0);
