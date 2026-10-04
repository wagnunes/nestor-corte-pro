# Corrigir dois cliques na peça do Nesting

## Causa
Ao pressionar o mouse sobre uma peça, a área do visualizador "captura" o ponteiro para permitir o arraste. Com isso o navegador entrega o evento de duplo clique à área do visualizador, e não à peça — por isso o editor não abre.

## Ajuste
- Detectar o segundo clique já no próprio pressionar do mouse sobre a peça (contagem de cliques do evento = 2, ou dois toques em menos de 350 ms no mesmo item, sem movimento).
- Nesse caso: não iniciar arraste, liberar a captura e abrir o editor da peça na janela "nestor-editor-peca" (reaproveitada).
- Um clique continua selecionando e arrastando como hoje.
- Remover o `onDoubleClick` atual que nunca dispara.

## Detalhes técnicos
- `src/components/cnc/NestingCanvas.tsx`: no handler `onPointerDown(e, slot, item)`, se `item && (e.detail >= 2 || últimoToque mesmo instanceId < 350 ms)`, chamar `onEditPiece(item.pieceId)` e retornar antes de `setPointerCapture`/`onDragStart`. Guardar último toque em `useRef`.
- Sem mudanças em nesting, coordenadas, exportações ou na rota do editor.
