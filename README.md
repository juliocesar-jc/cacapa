# Caçapa

Sinuca 3D no navegador, com amigos por um link, contra o bot ou na linha de fora esperando a vez.

**[Jogar agora: jogacacapa.vercel.app](https://jogacacapa.vercel.app)**

![Mira parcial na bola 3, com a caixa de som ao fundo](docs/img/parcial.jpg)

Não há servidor de jogo nem cadastro: o site é só arquivos estáticos e os navegadores conversam entre si.

## O que tem

| | |
|---|---|
| Jogos | Bola 8, Bola 9, Sinuca brasileira e Par ou ímpar, com faltas, castigo e caçapa cantada |
| Mesa | física por eventos, efeito, curva, salto; o taco inclina quando a tabela ou outra bola obriga e encosta no ponto exato do efeito escolhido |
| Formatos | 1 contra 1, duplas (os parceiros se revezam a cada entrada) e campeonato de 4 ou 8, com bots nas vagas que sobram |
| Desafios | 12 mesas fixas e uma nova por dia, com estrelas e solução para assistir |
| Replay | qualquer jogada recente em câmera lenta, e um link que mostra o lance a quem abrir |
| Aparência | seis tacos, seis panos e três salões, tudo liberado, escolhido antes de a partida começar |
| Linhas de mira | faixa translúcida, anéis nos contatos e contorno pulsando na bola visada; alcance completo, parcial ou desligado, escolhido ao criar a sala |
| Celular | em pé ou deitado, com roda de ajuste fino, vibração (Android) e interface que some enquanto se mira |
| Sala | até 16 pessoas, plateia, fila (vencedor fica, perdedor vai para o fim), conversa, voz e reações de um toque |
| Bot | cinco níveis, cada um com taco e jeito de falar próprios, até o Baianinho de Mauá, que joga de tabela, combinada, curva e salto; também entra no lugar de quem caiu |
| Rádio | vídeos do YouTube no mesmo ponto para todos, fila compartilhada e efeito de caixa de som |
| Histórico | vitórias, placar contra cada pessoa e 15 conquistas, só no seu aparelho |
| Aplicativo | instala no celular ou no computador; bot e desafios funcionam sem internet |
| Quedas | pausa, volta ao mesmo lugar, troca de anfitrião e W.O. |

| Efeito e inclinação | Rádio |
|---|---|
| ![Painel de efeito na bola branca](docs/img/efeito.jpg) | ![Rádio com fila e estações](docs/img/radio.jpg) |
| **Linha completa** | **Vista de cima** |
| ![Linhas completas, com a saída das bolas](docs/img/completa.jpg) | ![Mesa vista de cima](docs/img/de-cima.jpg) |

| Desafios | Replay |
|---|---|
| ![Lista de desafios com estrelas](docs/img/desafios.jpg) | ![Replay em câmera lenta](docs/img/replay.jpg) |
| **Campeonato** | **Salão, pano e taco** |
| ![Chave do campeonato](docs/img/campeonato.jpg) | ![Escolha da aparência na sala](docs/img/aparencia.jpg) |

| No celular | De cima | Convite |
|---|---|---|
| ![Mira no celular em pé](docs/img/celular.jpg) | ![Mesa em pé vista de cima no celular](docs/img/celular-de-cima.jpg) | ![Convite com QR code](docs/img/convite.jpg) |

## Como jogar

1. Abra o site, escreva seu nick e clique em **Jogar com amigos**.
2. Clique em **Convidar**: quem está do lado aponta a câmera para o QR code, quem está longe recebe o link.
3. Com os dois na mesa, clique em **Começar**. Quem chegar depois assiste e pode entrar na fila.

| Ação | Mouse | Toque |
|---|---|---|
| Mirar | arraste na mesa ou clique numa bola | arraste em qualquer lugar ou toque numa bola |
| Ajuste fino | arraste devagar, roda embaixo ou `Shift` + arraste | arraste devagar ou roda embaixo |
| Força | puxe o taco da direita e solte | igual |
| Cancelar | volte ao topo ou `Esc` | volte ao topo |
| Efeito e inclinação | clique na branca pequena | toque na branca pequena |

Para instalar, use **Instalar como aplicativo** na tela inicial. No iPhone: Safari, **Compartilhar**, **Adicionar à Tela de Início**.

A tecla `?` abre o guia completo dentro do jogo, com os comandos de teclado.

## Rodar no seu computador

Precisa do Node 22 ou mais novo.

```bash
npm install
npm run dev
```

## Testes

```bash
npm test
```

Física, regras, bot, sala, mira, QR code, validação e identidade. Os cenários em navegador usam até quatro pessoas ao mesmo tempo (quedas, fila, duplas, campeonato, voz, ataque, rede real, rádio, uso sem internet) e pedem o site montado em outro terminal:

```bash
npm run build && npx vite preview --port 4517
```

```bash
npm run e2e
```

`npm run e2e -- fila` roda só um. `rede`, `ponte`, `vozrede`, `radio` e `caixa` precisam de internet.

## Publicar

Cada envio à branch `main` publica na Vercel. O `vercel.json` define os cabeçalhos de segurança. A pasta `dist/`, gerada por `npm run build`, também funciona em outra hospedagem estática **com https**; nesse caso, repita os cabeçalhos lá.

## Limites conhecidos

- A pessoa que abre a sala confere as jogadas. Se ela alterar o próprio código, pode trapacear: é um jogo entre amigos.
- Os jogadores se encontram por servidores públicos gratuitos. Se todos caírem, salas novas não se formam.
- A conexão direta mostra seu IP a quem está na mesa. Dá para esconder em **Ajustes**.
- A voz só existe na conexão direta. Se a rede de alguém não permite, a partida segue e a voz dessa pessoa não liga.
- Histórico, conquistas e estrelas ficam no navegador: limpar os dados apaga.
- O navegador não deixa filtrar o som do YouTube. O modo **caixa de som real** contorna isso, só no Chrome e no Edge de computador.

## Documentação

- [Arquitetura, física, rede e rádio](docs/ARQUITETURA.md)
- [Regras e adaptações](docs/REGRAS.md)
- [Segurança e privacidade](SECURITY.md)
- [Como contribuir](CONTRIBUTING.md)
- [Avisos de terceiros](AVISOS-DE-TERCEIROS.md)

## Homenagem

O bot Baianinho de Mauá é uma homenagem de fã a Josué Ramalho da Silva, o Baianinho de Mauá. Ele não participou nem endossou este projeto, e as falas do bot são inventadas.

## Licença

**Todos os direitos reservados.** O código está aberto para leitura, não para uso: não é permitido copiar, modificar, publicar nem distribuir, no todo ou em parte. Jogar no site oficial é livre. Veja [LICENSE](LICENSE).
