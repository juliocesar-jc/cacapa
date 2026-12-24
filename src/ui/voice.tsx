/** Voz na sala: fica junto da conversa, com um botão de microfone à mão durante o jogo. */
import { useEffect, useRef } from 'preact/hooks';
import { sfx } from '../audio/sfx';
import { talking } from '../net/voice';
import { settings } from '../room/profile';
import { member } from '../room/state';
import type { Session } from '../room/session';
import { Avatar, Icon, toast } from './bits';
import { tip } from './controls';
import { muted } from './hud';

export function VoicePanel({ s }: { s: Session }) {
  const v = s.voice, st = s.state.value!, on = v.on.value, list = Object.entries(v.people.value).filter(([id]) => member(st, id));
  if (!s.online.value) return null;
  if (v.off) return <section class="voice"><p class="hint">{settings.value.hideIp ? 'A voz vai direto de um navegador para o outro, então mostra seu IP. Ela fica desligada enquanto "Esconder meu IP" estiver ligado nos ajustes.' : 'Este navegador não permite conversa por voz aqui.'}</p></section>;
  const enter = async () => { const why = await v.enter(); if (why) toast(why, 'info', 6000); };
  const row = (id: string, mic: boolean, note: string) => {
    const m = member(st, id);
    return m && <li key={id} class={talking.value.has(id) ? 'talking' : ''}><Avatar photo={s.photos.value[id]} nick={m.nick} hue={m.hue} size={26} /><b>{id === s.id ? 'Você' : m.nick}</b>{note && <small>{note}</small>}{!mic && <Icon n="micOff" size={16} />}</li>;
  };
  return (
    <section class={`voice${on ? ' on' : ''}`} aria-label="Voz">
      <header>
        <h3>Voz</h3>
        {on ? (
          <span class="row">
            {v.canTalk && <button aria-pressed={v.mic.value} onClick={() => v.setMic(!v.mic.value)}><Icon n={v.mic.value ? 'mic' : 'micOff'} size={18} />{v.mic.value ? 'Microfone aberto' : 'Mudo'}</button>}
            <button class="icon" aria-label="Sair da voz" onClick={() => v.leave()} {...tip('Sair da voz')}><Icon n="exit" size={18} /></button>
          </span>
        ) : <button class="primary" onClick={() => void enter()}><Icon n="mic" size={18} />Entrar na voz</button>}
      </header>
      {(on || list.length > 0) && <ul>{on && row(s.id, v.mic.value, '')}{list.map(([id, p]) => row(id, p.mic, !on ? '' : p.link === 'ok' ? (muted.value.has(id) ? 'silenciado' : '') : p.link === 'falhou' ? 'a rede não deixou conectar' : 'conectando'))}</ul>}
      {on && !list.length && <p class="hint">Só você por enquanto. Quem entrar na voz te escuta na hora.</p>}
      {on && v.blocked.value && <button onClick={() => v.resume()}>Ligar o som da voz</button>}
      {!on && !list.length && <p class="hint">Fale com quem está na mesa, direto entre os aparelhos. O microfone só abre se você entrar.</p>}
    </section>
  );
}

/** Mudo à mão, só para quem está na voz. */
export function MicButton({ s }: { s: Session }) {
  const v = s.voice, list = v.people.value, before = useRef<Set<string>>(new Set());
  useEffect(() => { v.setLevels(settings.value.voice, muted.value); }, [settings.value.voice, muted.value, list]);
  // Alguém entrou: avisa uma vez, com um som curto se eu também estiver na voz.
  useEffect(() => {
    const st = s.state.value, now = new Set(Object.keys(list));
    for (const id of now) if (!before.current.has(id) && st) { const m = member(st, id); if (m) { if (v.on.value) sfx.ui('pop'); else toast(`${m.nick} está na voz. Entre pela conversa.`, 'info', 4500); } }
    before.current = now;
  }, [Object.keys(list).sort().join()]);
  if (!v.on.value) return null;
  const open = v.mic.value;
  return (
    <button class={`mic-btn${open ? '' : ' shut'}${talking.value.has(s.id) ? ' talking' : ''}`} aria-label={!v.canTalk ? 'Você está só ouvindo' : open ? 'Fechar o microfone' : 'Abrir o microfone'} aria-pressed={open} disabled={!v.canTalk} onClick={() => v.setMic(!open)} {...tip(!v.canTalk ? 'Só ouvindo: sem microfone' : open ? 'Ficar mudo' : 'Voltar a falar')}><Icon n={open ? 'mic' : 'micOff'} size={22} /></button>
  );
}
