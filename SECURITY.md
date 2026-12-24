# Segurança e privacidade

## Avisar sobre uma falha

Use **Security > Report a vulnerability** neste repositório. O aviso é privado. Não abra uma issue pública antes da correção.

## O que o jogo protege

| Risco | Proteção |
|---|---|
| Ler a conversa ou a partida nos servidores de encontro | tudo passa cifrado (AES-GCM); a chave sai do código da sala, que fica no `#` do link e não é enviado à hospedagem |
| Jogar, desistir ou falar por outra pessoa | cada navegador tem um par de chaves; o id é o hash da chave pública e toda mensagem do encontro é assinada |
| Repetir mensagens capturadas | cada mensagem tem número e vale uma vez |
| Entrar no canal direto de outros | o canal nasce de uma oferta assinada e só aceita mensagens do dono |
| Tomar o lugar do anfitrião | a troca só vale se ele sumiu, ou se ele mesmo reconhece o novo |
| Dados malformados que travam o jogo | tudo que vem da rede ou do armazenamento é conferido e reconstruído campo a campo (`src/room/guard.ts`) |
| Tacada impossível | direção, força, efeito, inclinação e posição da branca são conferidas antes da simulação |
| Enxurrada de mensagens | limites por pessoa, por tamanho, por sala, na conversa e nas reações |
| Escutar a voz da mesa | o áudio vai direto entre os navegadores, cifrado, e só para quem entrou na voz; oferta de quem está fora é ignorada |
| Link de lance adulterado | todo campo é conferido; o que não serve é recusado com aviso |
| Quem foi removido voltar | a identidade fica bloqueada naquela mesa |
| Código injetado na página | textos nunca viram HTML; a CSP limita scripts, conexões e quadros |

O cenário `ataque` dos testes de navegador tenta esses golpes contra uma partida em andamento.

## O que o jogo não protege

- **Anfitrião desonesto.** Sem servidor, alguém precisa conferir as jogadas. Quem altera o próprio código e é anfitrião pode trapacear.
- **Queda fingida.** Numa mesa de duas pessoas, o adversário pode simular que perdeu a conexão com o anfitrião e assumir o comando.
- **Quem tem o link.** O link é a chave da sala. Uma pessoa removida pode voltar com outra identidade ou continuar lendo. Para se livrar dela de vez, abra outra mesa.
- **Disponibilidade.** Os servidores de encontro são públicos e gratuitos.

## Privacidade

- Não há cadastro, cookies nem estatísticas de uso no código do jogo.
- Nick, foto, ajustes, histórico, conquistas, estrelas, músicas recentes, chaves e a cópia da mesa ficam no armazenamento do navegador. Nick e foto vão para quem está na sala.
- A conexão direta revela seu IP aos outros participantes, como em qualquer chamada por WebRTC. **Ajustes > Esconder meu IP** desliga esse canal, e com ele a voz.
- O microfone só abre quando você toca em **Entrar na voz** e fecha ao sair. Nada é gravado.
- O link de um lance leva seu nick, as posições das bolas e a tacada, e nada mais.
- Os servidores de encontro (EMQX, HiveMQ, Mosquitto) e os de descoberta de rede (Google e Cloudflare) veem seu IP, mas não o conteúdo.
- Com a rádio ligada, o vídeo é carregado do YouTube, e o título vem do YouTube ou do noembed.com.
