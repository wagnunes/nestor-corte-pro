# Corrigir "Peça não encontrada" no editor de peças

## Causa provável
A janela do editor recebe as peças da janela principal por um canal de mensagens do navegador (BroadcastChannel). A cópia de reserva fica no armazenamento local, que não comporta projetos grandes. Na prévia do Lovable, o app roda dentro de um quadro do site lovable.dev. Já a janela do editor abre como janela própria. O navegador separa o canal e o armazenamento dessas duas situações, então as janelas não se enxergam. Resultado: o editor abre vazio e, depois de 2,5 s, mostra "Peça não encontrada". O mesmo acontece em projetos grandes que não cabem no armazenamento local.

## Ajuste
- Criar uma ligação direta entre a janela principal e a janela do editor, que funciona mesmo com essa separação. O editor fala com a janela que o abriu, e ela responde com o estado do projeto.
- As edições continuam sincronizando nos dois sentidos: o editor envia cada mudança para a janela principal, e a janela principal envia as mudanças para o editor aberto.
- O canal atual continua como caminho extra, para abas abertas de outras formas.
- O editor pede o estado de novo a cada 500 ms, por até 5 s, antes de mostrar a mensagem de erro.
- Nova mensagem para quando o editor for aberto sem a janela principal: "Abra o editor pelo botão Editar (Peças) ou com dois cliques na peça (Nesting)."

## Detalhes técnicos
- `src/lib/cnc/store.tsx`:
  - Guardar as referências das janelas filhas em um registro do módulo, preenchido por um helper `openPieceEditor(pieceId)` exportado. Esse helper chama `window.open` com o nome "nestor-editor-peca" e registra a janela retornada.
  - Ouvir `window.addEventListener("message")` somente quando `e.origin === location.origin`:
    - `{type:"hello"}` responde com `e.source.postMessage({type:"state", state})`;
    - `{type:"state"}` aplica o estado recebido com `fromRemote`.
  - No efeito de difusão, além do BroadcastChannel, enviar com `postMessage` para `window.opener` (se houver) e para as janelas filhas que ainda estiverem abertas.
  - Na janela filha, enviar "hello" para `window.opener` com repetição até receber o estado.
  - O estado carregado do armazenamento local nunca é retransmitido, para manter a proteção atual.
- `src/routes/_authenticated/pecas.tsx` e `nesting.tsx`: usar `openPieceEditor` no lugar de `window.open` direto.
- `src/routes/_authenticated/pecas_.editar.$pieceId.tsx`: espera de até 5 s e a nova mensagem de erro.
- Verificar com Playwright: abrir Peças, clicar em Editar e confirmar que a peça carrega na janela nova.
- Nesting, exportações e .TAP não mudam.
