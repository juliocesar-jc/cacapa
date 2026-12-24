import { YtSync } from './yt';

const ch = new BroadcastChannel('cacapa-radio');
let offset = 0;
const note = document.getElementById('nota')!;
const yt = new YtSync(document.getElementById('video')!, () => Date.now() + offset, {
  ended: (id) => ch.postMessage({ k: 'ended', id }),
  error: (id, code) => ch.postMessage({ k: 'error', id, code }),
  info: (id, title, dur) => ch.postMessage({ k: 'info', id, title, dur }),
  status: (s) => {
    ch.postMessage({ k: 'status', s });
    note.textContent = s === 'blocked' ? 'Clique aqui para liberar o som' : s === 'idle' ? 'Nenhuma música na fila' : 'Deixe esta janela aberta (pode ficar atrás do jogo)';
  },
});
yt.setVolume(1);
ch.onmessage = (e) => {
  if (e.data.k !== 'radio') return;
  offset = e.data.offset;
  yt.set(e.data.on ? e.data.radio : null);
};
document.addEventListener('click', () => yt.resume());
ch.postMessage({ k: 'hello' });
if (!opener) note.textContent = 'Abra esta janela pelo jogo.';
