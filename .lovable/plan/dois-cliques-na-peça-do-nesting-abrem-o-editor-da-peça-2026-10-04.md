# Dois cliques na peça do Nesting abrem o editor da peça

## Objetivo
Na tela Nesting, dar dois cliques em uma peça abre a janela do editor daquela peça — a mesma janela separada que o botão "Editar" da tela Peças já abre.

## Como fica
- Um clique continua selecionando a peça (e permite arrastar), como hoje.
- Dois cliques na peça abrem a janela do editor com o código e o nome da peça no título, com visualização, fitas, dobradiças, operações, dados, excluir e exportar DXF.
- A janela é reaproveitada: se já estiver aberta, o mesmo editor troca para a peça clicada.
- Edições feitas na janela continuam sincronizando com a tela Nesting automaticamente (como já ocorre com a tela Peças).

## Detalhes técnicos
- `src/components/cnc/NestingCanvas.tsx`: no elemento da peça, adicionar `onDoubleClick` que chama uma nova prop `onEditPiece(pieceId)`; o arraste por `onPointerDown` permanece inalterado (o duplo clique só dispara sem movimento, então não conflita com o arraste).
- `src/routes/_authenticated/nesting.tsx`: passar `onEditPiece` que localiza a peça pelo `pieceId` e abre `window.open(`/pecas/editar/${id}`, "nestor-editor-peca", ...)`, reutilizando a mesma janela nomeada da tela Peças.
- Nenhuma mudança no cálculo de nesting, coordenadas, exportações ou na rota do editor.
