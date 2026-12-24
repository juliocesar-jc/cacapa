# Arquitetura

O site é só arquivos estáticos. Toda a partida acontece nos navegadores de quem está na mesa.

```mermaid
flowchart LR
  subgraph Navegador de cada pessoa
    UI["ui: telas (Preact)"] --> S["room/session: intenções, reconexão"]
    C["game/controller: mira e animação"] --> S
    C --> R["render: mesa 3D (Three.js)"]
    S --> ST["room/state: estado da sala"]
    ST --> RU["rules: regras"]
    RU --> P["physics: simulação"]
    B["ai: bot (em worker)"] --> S
    S --> G["room/guard: validação"]
    G --> M["net/mesh: rede"]
  end
  M <-->|"WebRTC direto"| O["Outros navegadores"]
  M <-->|"encontro cifrado e assinado"| Q["Brokers MQTT públicos"]
  Q <--> O
```

## Por onde começar a ler

| Pasta | O que faz |
|---|---|
| `src/physics` | simulação por eventos, geometria da mesa |
| `src/rules` | os quatro jogos, como função pura: estado e tacada entram, estado novo sai |
| `src/room` | estado replicado, sucessão de anfitrião, validação do que chega, perfil |
| `src/net` | encontro por MQTT, canal WebRTC, chaves e assinaturas |
| `src/ai` | escolha da tacada, ritmo do bot e conversa |
| `src/drill` | mesas de desafio, estrelas e a mesa do dia |
| `src/audio` | sons sintetizados das batidas |
| `src/game` | liga o estado à cena: mira, câmera, animação da tacada |
| `src/render` | mesa, bolas, sala, linhas de mira, bolas que caem no chão |
| `src/radio` | YouTube sincronizado e caixa de som |
| `src/ui` | telas e controles |

## Física

Está em `src/physics`. A simulação não anda em passos fixos: calcula o instante exato do próximo evento (choque, tabela, caçapa, fim do deslize) e resolve a trajetória entre eventos por fórmula. Nenhuma bola atravessa outra, em qualquer força.

- deslize, rolamento e giro com atritos separados; seguida, recuo e efeito lateral;
- arrasto entre bolas (throw) e transferência de giro;
- tabela com impulso integrado, que responde a velocidade, ângulo e efeito;
- contato elástico para triângulo e bolas coladas;
- taco elevado: curva, massé e salto.

Usa só soma, subtração, multiplicação, divisão e raiz quadrada, que dão o mesmo resultado em qualquer navegador. Por isso a rede transmite a tacada, e não a posição das bolas.

### Bola que voa

A bola só sai da mesa quando sobe mais que a tabela: força alta com taco inclinado, ou batida de cima para baixo em outra bola. Uma tacada reta a 100% fica na mesa. O que acontece depois está em [REGRAS.md](REGRAS.md).

### Sons

Não há gravações. `src/audio/synth.ts` monta cada batida a partir do que a física calculou: a força do choque muda volume e brilho, e cada material (bola, tabela, couro, madeira, ardósia) tem as próprias ressonâncias.

Os avisos e as musiquinhas ficam em `src/audio/music.ts`: frases curtas em ré maior, tocadas por violão de náilon, vibrafone e surdo também sintetizados. `src/room/ending.ts` decide qual música cada pessoa ouve no fim (vitória, título, derrota), e ela só toca com as bolas paradas.

As fotos das linhas de mira na preparação vêm do próprio jogo: `e2e/miras.mjs` fotografa a mesma tacada nos três modos. Rode de novo se mudar o desenho da mira.

## Replay e desafios

O replay guarda as posições e a tacada, não um vídeo. O link (`#/r/…`, até uns 700 caracteres) leva isso codificado, e quem abre refaz a conta. O link carrega também uma soma de conferência: se a física mudar numa versão futura, a tela avisa que o lance pode sair diferente.

As mesas de desafio usam as regras do bola 8. Foram geradas e resolvidas pelo próprio simulador, e um teste refaz todas as soluções a cada mudança.

## Mira

| Arquivo | O que decide |
|---|---|
| `src/game/guide.ts` | o que cada regra mostra, a partir da mesma simulação da tacada |
| `src/render/aimline.ts` | o desenho: faixa de 0,6 diâmetro com bordas claras, anéis e contorno pulsante, em shaders próprios |
| `src/game/steer.ts` | quanto a mira gira por pixel |
| `src/game/haptics.ts` | quando o aparelho vibra |
| `src/render/cue.ts` | o desenho do taco e a conta que põe a sola no ponto exato do efeito |

Encaçapar a 1 m pede cerca de 0,2° de precisão. Por isso o arrasto é relativo e o ganho depende da velocidade: devagar, 0,02° por pixel; rápido, até 0,3°. Encostar na mesa nunca muda a mira, e o tremor ao soltar o dedo é descartado.

A câmera de mira enquadra a branca e a bola visada sozinha. Trocar de câmera sempre passa de uma à outra, sem corte.

A vibração usa `navigator.vibrate`, que não existe no Safari do iPhone. Travar a rotação também só funciona no Android; no iPhone o jogo explica como girar.

## Rede

1. **Encontro.** Brokers MQTT públicos (EMQX, HiveMQ, Mosquitto), ao mesmo tempo. O tópico é um hash do código da sala e o conteúdo vai cifrado com AES-GCM; a chave sai do código, que só existe no link.
2. **Jogo.** Canal WebRTC direto entre os navegadores.
3. **Contingência.** Se a rede impedir a ligação direta, a partida segue pelo encontro cifrado, com um pouco mais de atraso.

Quem tem o link entra na sala: trate-o como convite. Veja [SECURITY.md](../SECURITY.md). Os brokers são serviços gratuitos de terceiros, sem garantia. Se os três caírem juntos, salas novas não se formam e quem depende da contingência perde a conexão.

Para melhorar a ligação direta em redes fechadas, defina um TURN antes do build: `VITE_TURN_URL`, `VITE_TURN_USER`, `VITE_TURN_PASS`. Essas credenciais ficam visíveis no site publicado.

Um dos navegadores é o anfitrião: confere as jogadas e distribui o estado. Todos têm a cópia completa.

| Situação | O que acontece |
|---|---|
| Alguém recarrega ou reabre o link | volta ao próprio lugar, com a mesa igual |
| Jogador cai | partida e relógio pausam; o outro espera, chama um bot ou, após 45 s, vence por W.O. |
| Não volta em 3 min | W.O. automático |
| Anfitrião cai | o participante mais antigo assume em segundos |
| Anfitrião volta | retoma o lugar de jogador, sem disputar o comando |
| Os dois caem juntos | a partida volta da cópia salva no navegador (até 12 h) |
| Alguém sai de propósito | o outro vence e, se preciso, vira anfitrião |

Como não há servidor, um anfitrião que altere o próprio código pode trapacear. É um jogo entre amigos.

### Duplas e campeonato

- **Duplas:** o estado continua com dois lados. `match.players` diz quem está com o taco em cada um, e `match.teams` guarda a dupla. Quando a entrada acaba, o lado passa para o parceiro. Se um cai, o outro joga por ele; a partida só pausa se o lado ficar vazio.
- **Campeonato:** `src/room/cup.ts` guarda a chave no estado da sala, então ela sobrevive à troca de anfitrião. As partidas são uma por vez na mesma mesa; bot contra bot é decidido por sorteio com peso pelo nível.

### Voz e reações

A voz (`src/net/voice.ts`) abre uma segunda conexão WebRTC por par, só de áudio, separada da do jogo. Só conecta quem entrou na voz, e a negociação vai pelas mensagens assinadas da sala. A rádio abaixa enquanto alguém fala. Não há caminho reserva: áudio não cabe nos servidores de encontro.

As reações não entram no estado da sala: são mensagens soltas, com intervalo mínimo por pessoa, que somem sozinhas.

### Como o bot joga e fala

| Arquivo | O que faz |
|---|---|
| `src/ai/bot.ts` | gera tacadas, simula cada uma com as regras reais e soma o tremor da mão, que muda por nível |
| `src/ai/magic.ts` | ideias de tabela, branca pela tabela, combinada, massé e salto, e o reconhecimento do truque que saiu |
| `src/ai/voices.ts` | as falas; o tipo obriga cada bot a ter resposta própria para todo assunto |
| `src/ai/talk.ts` | entende a mensagem por palavras-chave e comenta os lances |

O Baianinho repete cada finalista nove vezes com o próprio tremor e olha uma tacada à frente. Beleza conta ponto, mas só vence quando a bola cai. Em 110 partidas simuladas contra o Profissional, ganhou 82; cerca de 6 em cada 10 bolas dele caíram com truque.

### Por que um bot não trava a partida

O bot pensa num worker. O anfitrião acompanha pelo relógio da sala: se o worker falhar, morrer ou passar de 9 s, uma tacada simples entra no lugar. Trocar de anfitrião no meio do pensamento também não perde a vez.

## Rádio

O navegador não deixa uma página mexer no áudio de um vídeo do YouTube incorporado. Por isso há dois modos, ambos desligáveis em Ajustes:

- **Efeito de caixa de som** (padrão, em todo navegador): o volume acompanha a distância até a caixa e entram chiado e ronco de alto-falante. O som do vídeo em si não é filtrado.
- **Caixa de som real** (Chrome e Edge no computador): o vídeo toca numa janelinha, você autoriza compartilhar o áudio dela e o som passa por filtro de alto-falante, saturação, eco do salão e posição 3D.

Vídeos cujo dono proíbe tocar fora do YouTube são pulados.

## Aplicativo e uso sem internet

`src/sw.js` vira `sw.js` no build, com a lista de arquivos daquela versão. A página vem sempre da rede quando há rede, para ninguém ficar numa versão velha; os arquivos com hash vêm do aparelho. A versão anterior fica guardada para uma aba que ainda esteja aberta nela. Os ícones saem de `e2e/icones.mjs`.
