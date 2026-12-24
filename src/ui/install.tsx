/** Instalar no aparelho: pelo aviso do navegador ou, no iPhone, explicando o caminho. */
import { signal, useSignal } from '@preact/signals';
import { Icon, toast } from './bits';
import { Leave } from './motion';

interface InstallPrompt extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
const ask = signal<InstallPrompt | null>(null);
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask.value = e as InstallPrompt; });
addEventListener('appinstalled', () => { ask.value = null; toast('Caçapa instalado. Procure o ícone da bola 8.', 'good', 5000); });
const inside = matchMedia('(display-mode: standalone)').matches || !!(navigator as { standalone?: boolean }).standalone;
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function InstallLink() {
  const how = useSignal(false);
  if (inside || (!ask.value && !apple)) return null;
  const go = async () => {
    const p = ask.value;
    if (!p) { how.value = !how.value; return; }
    await p.prompt();
    if ((await p.userChoice).outcome) ask.value = null;
  };
  return (
    <div class="install">
      <button class="link past" aria-expanded={apple ? how.value : undefined} onClick={() => void go()}><Icon n="install" size={18} />Instalar como aplicativo</button>
      <Leave>{how.value && <p class="more">No Safari, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>. O jogo passa a abrir em tela cheia, como um aplicativo.</p>}</Leave>
    </div>
  );
}

/** Só no site publicado: no desenvolvimento, guardar arquivos atrapalharia. */
export function registerWorker() {
  if (import.meta.env.PROD && 'serviceWorker' in navigator && !new URLSearchParams(location.search).has('net')) navigator.serviceWorker.register('./sw.js').catch(() => { /* sem https ou bloqueado: o jogo segue igual */ });
}
