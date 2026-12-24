# Caçapa

Sinuca 3D no navegador, para jogar com amigos por um link, contra o bot ou assistindo da linha de fora. Não há servidor de jogo: o site é só arquivos estáticos e os navegadores conversam entre si.

## Rodar

```bash
npm install
npm run dev
```

Para publicar:

```bash
npm run build
```

Suba a pasta `dist/` em qualquer hospedagem estática **com https** (GitHub Pages, Cloudflare Pages, Netlify). Os caminhos são relativos, então funciona em subpasta. Sem https, só `localhost`: o navegador bloqueia a criptografia que a sala usa.

## O que tem

| | |
|---|---|
| Jogos | Bola 8, Bola 9, Sinuca brasileira, Par ou ímpar |
| Partida | melhor de 1 a 7, relógio por tacada, linha de mira configurável, caçapa cantada |
| Sala | até 16 pessoas, plateia, fila (vencedor fica, perdedor vai para o fim), conversa |
| Bot | quatro níveis; também entra no lugar de quem caiu |
| Rádio | vídeos do YouTube no mesmo ponto para todos, fila compartilhada |

## Física

Está em `src/physics`. A simulação não anda em passos fixos: calcula o instante exato do próximo evento (choque, tabela, caçapa, fim do deslize) e resolve a trajetória entre eventos por fórmula. Nenhuma bola atravessa outra, em qualquer força.

- deslize, rolamento e giro com atritos separados; seguida, recuo e efeito lateral;
- arrasto entre bolas (throw) e transferência de giro;
- tabela com impulso integrado, que responde a velocidade, ângulo e efeito;
- contato elástico para triângulo e bolas coladas;
- taco elevado: curva, massé e salto.

Usa só soma, subtração, multiplicação, divisão e raiz quadrada, que dão o mesmo resultado em qualquer navegador. Por isso a rede transmite a tacada, e não a posição das bolas.

## Rede

1. **Encontro.** Brokers MQTT públicos (EMQX, HiveMQ, Mosquitto), ao mesmo tempo. O tópico é um hash do código da sala e o conteúdo vai cifrado com AES-GCM; a chave sai do código, que só existe no link.
2. **Jogo.** Canal WebRTC direto entre os navegadores.
3. **Contingência.** Se a rede impedir a ligação direta, a partida segue pelo encontro cifrado, com um pouco mais de atraso.

Quem tem o link entra na sala: trate-o como convite. Os brokers são serviços gratuitos de terceiros, sem garantia. Se os três caírem juntos, salas novas não se formam e quem depende da contingência perde a conexão.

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

## Rádio

O navegador não deixa uma página mexer no áudio de um vídeo do YouTube incorporado. Por isso há dois modos, ambos desligáveis em Ajustes:

- **Efeito de caixa de som** (padrão, em todo navegador): o volume acompanha a distância até a caixa e entram chiado e ronco de alto-falante. O som do vídeo em si não é filtrado.
- **Caixa de som real** (Chrome e Edge no computador): o vídeo toca numa janelinha, você autoriza compartilhar o áudio dela e o som passa por filtro de alto-falante, saturação, eco do salão e posição 3D.

Vídeos cujo dono proíbe tocar fora do YouTube são pulados.

## Regras

- Bola 8 e Bola 9: [WPA, 15/09/2025](https://www.hkbilliardsports.org.hk/wp-content/uploads/2026/03/2025.09.15-WPA-Rules-WPA-Regs-NP.pdf)
- Sinuca brasileira: [regra da CBBS](https://www.juventus.com.br/wp-content/uploads/2016/09/Regras-Sinuca.pdf)
- Par ou ímpar: [regulamento municipal](https://s3.amazonaws.com/el.com.br/portal/uploads/2035/documentos/1735/8a667cf5dbb7e22dfb921ca9fb5e17a1.pdf). O jogo varia de bar para bar.

Adaptações, porque não há árbitro:

- **Brasileira:** a primeira bola tocada conta como a bola pretendida. A partida acaba quando os pontos restantes não bastam para virar.
- **Brasileira:** não achei as medidas oficiais da mesa; usei 2,84 × 1,42 m com bolas de 54 mm.
- **Par ou ímpar:** se a 1 cair na saída, volta para a mesa.
- Impasse por acordo remonta a partida; contra bot, ele sempre aceita.
- Faltas de corpo (tocar bola com a mão, pé fora do chão, dois toques) não existem no jogo.

## Testes

```bash
npm test
```

Física, regras, bot e sala. Para os cenários em navegador (duas a quatro pessoas, quedas, fila, rede real, rádio):

```bash
npm run build && npx vite preview --port 4517
```

```bash
npm run e2e
```

O segundo comando usa o primeiro, então abra outro terminal. `npm run e2e -- fila` roda só um. Os cenários `rede`, `ponte`, `radio` e `caixa` precisam de internet.
