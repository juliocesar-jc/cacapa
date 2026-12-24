# Como contribuir

O código é proprietário (veja [LICENSE](LICENSE)). Correções e ideias são bem-vindas; ao enviar uma, você autoriza o uso dela no projeto, como descreve a licença.

1. Antes de uma mudança grande, abra uma issue contando o problema.
2. Rode `npm run typecheck`, `npm test` e, se mexeu em tela, sala ou rede, `npm run e2e`.
3. Um assunto por commit, em português, no formato `tipo(área): o que mudou`. Exemplo: `fix(regras): castigo conta na bola da vez`.

## Combinados do código

- `src/physics` e `src/rules` são puros: sem relógio, sem sorteio fora da semente, sem tela.
- Na física, use só as quatro operações e raiz quadrada. Seno e exponencial variam entre navegadores e dessincronizam a partida.
- Campo novo no estado da sala precisa entrar em `src/room/guard.ts`, com valor padrão para cópias antigas.
- Nada de `title` em botão: use `tip()`, com `aria-label` quando só houver ícone. Nada de controle nativo: use `src/ui/controls.tsx`.
- Serviço externo novo precisa entrar na CSP do `vercel.json` e na lista de privacidade do [SECURITY.md](SECURITY.md).
