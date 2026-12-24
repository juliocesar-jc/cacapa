/** Desenha os ícones do aplicativo em public/icones. Uso: `npm run dev -- --port 4517` e depois `node e2e/icones.mjs`. */
import { launch, URL0 } from './lib.mjs';
const b = await launch(), p = await b.newPage({ viewport: { width: 512, height: 512 } });
await p.goto(URL0);
await p.evaluate(() => document.fonts.load('800 100px "Bricolage Grotesque Variable"', '8'));
/** r: raio da bola; round: cantos arredondados (o "maskable" e o do iPhone vão até a borda). */
const art = (r, round) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%" style="position:fixed;inset:0;z-index:99">
<defs><radialGradient id="g" cx=".4" cy=".25" r=".95"><stop offset="0" stop-color="#2f9c62"/><stop offset=".6" stop-color="#17663c"/><stop offset="1" stop-color="#0a3520"/></radialGradient>
<radialGradient id="k" cx=".36" cy=".28" r=".85"><stop offset="0" stop-color="#565a61"/><stop offset=".3" stop-color="#1d1f23"/><stop offset="1" stop-color="#050506"/></radialGradient>
<radialGradient id="w" cx=".4" cy=".3" r=".9"><stop offset="0" stop-color="#fffdf4"/><stop offset="1" stop-color="#d9cfb4"/></radialGradient>
<radialGradient id="s"><stop offset=".55" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
<rect width="512" height="512" rx="${round ? 112 : 0}" fill="url(#g)"/>
<ellipse cx="${256 + r * .14}" cy="${256 + r * .26}" rx="${r * 1.16}" ry="${r * 1.08}" fill="url(#s)"/>
<circle cx="256" cy="256" r="${r}" fill="url(#k)"/><circle cx="256" cy="256" r="${r * .52}" fill="url(#w)"/>
<text x="256" y="${256 + r * .285}" font-family="Bricolage Grotesque Variable" font-weight="800" font-size="${r * .82}" text-anchor="middle" fill="#17110d">8</text>
<ellipse cx="${256 - r * .4}" cy="${256 - r * .62}" rx="${r * .27}" ry="${r * .13}" transform="rotate(-32 ${256 - r * .4} ${256 - r * .62})" fill="#fff" opacity=".62"/></svg>`;
const out = new URL('../public/icones/', import.meta.url).pathname;
for (const [name, size, r, round] of [['192', 192, 196, true], ['512', 512, 196, true], ['cheio-512', 512, 164, false], ['iphone-180', 180, 186, false]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.evaluate((h) => { document.documentElement.style.background = document.body.style.background = 'transparent'; document.body.innerHTML = h; }, art(r, round));
  await p.screenshot({ path: `${out}${name}.png`, omitBackground: round });
}
await b.close();
