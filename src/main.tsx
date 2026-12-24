import '@fontsource-variable/bricolage-grotesque/wdth.css';
import '@fontsource-variable/instrument-sans';
import './style.css';
import { render } from 'preact';
import { App } from './ui/app';
import { registerWorker } from './ui/install';

// As texturas (números das bolas, lousa) usam as fontes: espera carregar, sem travar se falhar.
const fonts = Promise.all([
  document.fonts.load('700 40px "Instrument Sans Variable"', '0123456789'),
  document.fonts.load('700 40px "Bricolage Grotesque Variable"', 'Linha'),
]).catch(() => []);
void Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]).then(() => render(<App />, document.getElementById('app')!));

addEventListener('load', registerWorker);

// Página restaurada pelo botão Voltar: as conexões já foram encerradas, então recomeça e reentra na mesa.
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
