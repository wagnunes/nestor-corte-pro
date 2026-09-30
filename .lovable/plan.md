# Editor de peças em janela separada

## Objetivo
A tela Peças passa a mostrar só a lista das peças importadas, ocupando a largura toda e sem rolar a página. A coluna da direita com a edição sai da tela. Cada peça ganha um botão "Editar" que abre o editor dessa peça numa nova janela do navegador.

## O que muda na tela Peças
- A coluna da direita sai: visualização, fitas/rotação, dobradiças, operações, dados da peça, excluir e "Exportar DXF da peça".
- A lista das peças fica fixa e ocupa toda a largura. Só a lista rola, por dentro.
- Um botão "Editar" aparece no começo de cada linha. Ele abre a nova janela do editor (dá para deixar ao lado ou em outro monitor).

## Novo editor de peças (janela separada)
- Página própria, sem o menu superior, com o código e o nome da peça no título.
- Traz tudo o que estava na coluna da direita, sem mudar o funcionamento: visualização com cotas, fitas e rotação, dobradiças, operações (editar, adicionar e remover), dados da peça, excluir peça e exportar o DXF.
- Ao excluir a peça, a janela avisa e fecha.
- Se a peça não existir mais, mostra "Peça não encontrada".

## Sincronização entre as janelas
- Quando você edita no editor, a lista da tela Peças atualiza na hora, e o contrário também.
- O salvamento do projeto continua do mesmo jeito.

## Detalhes técnicos
- Nova rota `src/routes/_authenticated/pecas.editar.$pieceId.tsx`, protegida pelo login, com `head()` próprio. Ela fica fora do AppShell por um ajuste no layout: o layout deixa de envolver no AppShell os caminhos que começam com `/pecas/editar`. A tela abre com `window.open(url, "nestor-editor-peca")`, sempre reaproveitando a mesma janela.
- Os painéis (`PieceViewer`, `BandingRotationPanel`, `HingePanel`, `OperationsPanel`, `Inspector` e os auxiliares) saem de `pecas.tsx` e vão para `src/components/cnc/PieceEditor.tsx`. Essa parte só troca os painéis de lugar, sem mudar o que eles fazem.
- Sincronização: `store.tsx` passa a publicar cada mudança de estado num `BroadcastChannel("cnc-nest-pro")`. Cada janela aplica o estado que chega das outras. Um id por janela evita que ela receba de volta a própria mensagem.
- O CSS usa altura fixa para a tela Peças, com rolagem interna na tabela.
