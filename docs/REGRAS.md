# Regras e adaptações

O resumo de cada jogo aparece dentro do próprio jogo, no botão **Regras**. Aqui ficam as fontes e o que mudou por não haver árbitro.

## Fontes

- Bola 8 e Bola 9: [WPA, 15/09/2025](https://www.hkbilliardsports.org.hk/wp-content/uploads/2026/03/2025.09.15-WPA-Rules-WPA-Regs-NP.pdf)
- Sinuca brasileira: [regra da CBBS](https://www.juventus.com.br/wp-content/uploads/2016/09/Regras-Sinuca.pdf)
- Par ou ímpar: [regulamento municipal](https://s3.amazonaws.com/el.com.br/portal/uploads/2035/documentos/1735/8a667cf5dbb7e22dfb921ca9fb5e17a1.pdf). O jogo varia de bar para bar.

## Adaptações

- **Brasileira:** a primeira bola tocada conta como a bola pretendida. A partida acaba quando os pontos restantes não bastam para virar.
- **Brasileira:** não achei as medidas oficiais da mesa; usei 2,84 × 1,42 m com bolas de 54 mm.
- **Par ou ímpar:** se a 1 cair na saída, volta para a mesa.
- Impasse por acordo remonta a partida; contra bot, ele sempre aceita.
- **Taco e tabela:** o taco nunca atravessa a madeira nem outra bola. Perto da tabela, ou com uma bola atrás da branca, ele é obrigado a inclinar, e a tacada sai com menos controle. Onde pular bola é proibido, a inclinação só passa do limite quando a mesa obriga.
- Faltas de corpo (tocar bola com a mão, pé fora do chão, dois toques) não existem no jogo.

## Bola para fora da mesa

Bola que sobe na tabela e volta **não** saiu (WPA 2.6). Se cair fora, vale isto:

| Jogo | Bola numerada para fora | Branca para fora |
|---|---|---|
| Bola 8 | Falta e branca na mão. A bola fica fora do jogo. Se for a 8, perde a partida; na saída, a 8 volta para a marca | Falta, branca na mão |
| Bola 9 | Falta e branca na mão. Só a 9 volta para a marca | Falta, branca na mão. Três faltas seguidas perdem |
| Par ou ímpar | Falta. A bola volta a um palmo (22 cm) da caçapa mais próxima de onde saiu, inclusive a 1, e o adversário tem a menor bola dele retirada | Falta, branca na metade de saída |
| Brasileira | Falta de 7 pontos. A bola volta para a marca dela | Falta de 7 pontos, branca no D |

Se uma bola numerada sai, isso também conta como "chegar à tabela" depois do contato (WPA 2.7).

## Opções da sala

| Opção | Valores |
|---|---|
| Linhas de mira | **Completa**: tabelas da branca, a bola visada até a caçapa ou a tabela, e a branca depois do contato. **Parcial** (padrão): faixa até a primeira bola ou tabela e duas saídas curtas, de dois diâmetros. **Desligada**: nenhuma linha |
| Tempo por tacada | livre, 30, 45, 60 ou 90 s, com uma extensão de 30 s por jogador |
| Cantar caçapa | nunca, só na bola decisiva, ou em toda tacada |
| Partida | vence quem fizer 1, 2, 3, 5 ou 7 vitórias |
| Saída | alternada ou de quem venceu |

As duas usam o mesmo desenho, inspirado na mira da sinuca do GTA 6 e medido em quadros de vídeos do jogo, como [este tutorial](https://youtu.be/aanpxMZrvHs). O desenho e o código são próprios. Uma diferença: aqui, mirar numa bola que dá falta avermelha o anel e o contorno dela.

## Formatos

- **Duplas:** vale o jogo escolhido, com dois de cada lado. Quem mata continua; quando a entrada acaba, na próxima vez daquele lado joga o parceiro. Grupo, pontos e faltas são da dupla. Desistir vale para os dois.
- **Campeonato:** mata-mata de 4 ou 8, sorteado ao começar. Quem está na mesa entra primeiro, depois a fila; bots ocupam o resto. Quem sai ou não volta perde a vaga para o adversário.
- **Desafios:** mate as lisas e depois a 8. Errar só gasta tacada. Falta, ou a 8 antes da hora, devolve as bolas e conta a tacada. Três estrelas pedem o número de tacadas da mesa; ver a solução limita a uma.
