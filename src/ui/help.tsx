/** Comandos do jogo, explicados por jeito de jogar. */
import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { Dialog } from './bits';
import { Key } from './controls';

type Way = 'mouse' | 'teclado' | 'toque';
interface Item { do: ComponentChildren; get: string }
interface Group { name: string; why: string; mouse: Item[]; teclado: Item[]; toque: Item[] }

const GROUPS: Group[] = [
  {
    name: '1. Mire', why: 'O taco aponta para onde a branca vai. As linhas mostram mais ou menos, conforme a regra da sala.',
    mouse: [{ do: 'Arraste na mesa', get: 'gira a mira; quanto mais devagar, mais fino' }, { do: 'Clique numa bola', get: 'aponta direto para ela' }, { do: <>Arraste a roda de baixo, <Key>Shift</Key> + arraste ou <Key>Shift</Key> + roda do mouse</>, get: 'ajuste bem fino' }],
    teclado: [{ do: <><Key>←</Key> <Key>→</Key></>, get: 'um toque dá um passo mínimo; segurar acelera' }, { do: <><Key>Shift</Key> + <Key>←</Key> <Key>→</Key></>, get: 'ajuste bem fino' }],
    toque: [{ do: 'Arraste em qualquer lugar', get: 'gira a mira; quanto mais devagar, mais fino' }, { do: 'Toque numa bola', get: 'aponta direto para ela' }, { do: 'Arraste a roda de baixo', get: 'ajuste bem fino' }],
  },
  {
    name: '2. Dê a força', why: 'Quanto mais o taco recua, mais forte. Soltar é tacar.',
    mouse: [{ do: 'Puxe o taco da direita para baixo e solte', get: 'taca' }, { do: <>Volte ao topo ou <Key>Esc</Key></>, get: 'cancela sem tacar' }],
    teclado: [{ do: <>Segure <Key>Espaço</Key> e solte</>, get: 'a força sobe e desce; soltar taca' }, { do: <Key>Esc</Key>, get: 'cancela' }],
    toque: [{ do: 'Puxe o taco da direita para baixo e solte', get: 'taca' }, { do: 'Volte o dedo ao topo', get: 'cancela sem tacar' }],
  },
  {
    name: '3. Efeito e inclinação', why: 'Em cima, a branca segue. Embaixo, volta. Dos lados, muda o ângulo na tabela. Perto da tabela o taco é obrigado a inclinar, e a bola pode pular ou fazer curva.',
    mouse: [{ do: 'Clique na branca pequena', get: 'abre o efeito e a inclinação' }, { do: 'Duplo clique nela', get: 'volta ao centro' }],
    teclado: [{ do: <><Key>W</Key> <Key>S</Key></>, get: 'seguida e puxada' }, { do: <><Key>A</Key> <Key>D</Key></>, get: 'efeito lateral' }, { do: <><Key>Q</Key> <Key>E</Key></>, get: 'baixam e levantam o taco' }],
    toque: [{ do: 'Toque na branca pequena', get: 'abre o efeito e a inclinação' }, { do: 'Toque em Centralizar', get: 'tira o efeito' }],
  },
  {
    name: '4. Olhe a mesa', why: 'A vista de cima é a melhor para escolher a jogada; a de mira, para executar.',
    mouse: [{ do: 'Roda do mouse', get: 'aproxima e afasta' }, { do: 'Botão direito e arraste', get: 'inclina a câmera' }],
    teclado: [{ do: <Key>1</Key>, get: 'mira' }, { do: <Key>2</Key>, get: 'de cima' }, { do: <Key>3</Key>, get: 'livre' }, { do: <Key>?</Key>, get: 'abre esta ajuda' }],
    toque: [{ do: 'Dois dedos', get: 'aproximam, afastam e arrastam a vista de cima; atrás do taco, também inclinam' }, { do: 'Botão De cima ou Mira', get: 'troca de câmera' }, { do: 'Menu', get: 'câmera livre e girar a tela' }],
  },
  {
    name: 'Situações', why: 'Aparecem só quando valem.',
    mouse: [{ do: 'Branca na mão', get: 'arraste a branca para onde quiser jogar' }, { do: 'Caçapa cantada', get: 'clique na caçapa antes de tacar' }],
    teclado: [{ do: 'Branca na mão e caçapa', get: 'use o mouse ou o toque' }],
    toque: [{ do: 'Branca na mão', get: 'arraste a branca para onde quiser jogar' }, { do: 'Caçapa cantada', get: 'toque na caçapa antes de tacar' }],
  },
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const way = useSignal<Way>(matchMedia('(pointer: coarse)').matches ? 'toque' : 'mouse');
  const names: [Way, string][] = [['mouse', 'Mouse'], ['teclado', 'Teclado'], ['toque', 'Toque']];
  return (
    <Dialog wide title="Como jogar" onClose={onClose}>
      <div class="pick" role="tablist" aria-label="Jeito de jogar">
        {names.map(([k, t]) => <button key={k} role="tab" aria-selected={way.value === k} onClick={() => { way.value = k; }}>{t}</button>)}
      </div>
      <div class="howlist">
        {GROUPS.map((g) => (
          <section key={g.name}>
            <h3>{g.name}</h3>
            <p>{g.why}</p>
            <dl class="keys">{g[way.value].map((i) => [<dt>{i.do}</dt>, <dd>{i.get}</dd>])}</dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
