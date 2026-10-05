# Zoom e formato real da peça no editor de peças

## Objetivo

Na janela do editor de peças, a visualização deixa de ser um retângulo simples: passa a desenhar o contorno real da peça (o mesmo formato do DXF, com recortes internos passantes) e ganha zoom e arraste para inspeção de detalhes.

## Mudanças

1. **Formato real da peça**
   - `PieceViewer` passa a usar a geometria física compartilhada já usada pelo Nesting/Plano/DXF (contorno externo + vazios de recortes internos passantes).
   - Quando a peça não tiver contorno válido, mantém o retângulo como fallback, sem inventar geometria.
   - Mantém o destaque visual atual do editor (preenchimento, contorno, grade, cotas e rótulos).

2. **Zoom e arraste na visualização**
   - Zoom pela roda do mouse ancorado no cursor, com limites mínimo/máximo, e arraste para mover a vista.
   - Botões de +/− e "ajustar à tela" para controle rápido.
   - O zoom afeta apenas a visualização do editor — não altera a peça, o DXF nem exportações.

3. **Compatibilidade**
   - A janela popup do editor (`pecas_.editar.$pieceId.tsx`) e o botão Editar em Peças continuam funcionando como hoje, incluindo a sincronização entre janelas.

## Detalhes técnicos

- Reuso da geometria física compartilhada (mesma fonte do Nesting/Plano) — nada de reinterpretar DXF no editor.
- Zoom com fator proporcional ao delta da roda (listener nativo não-passivo), pan com offset ancorado no cursor.
- Testes existentes de etiquetas/nesting não são afetados; adicionar teste do fallback retangular quando não há contorno.
