# Nesting 2D técnico: chapas em linhas por material e espessura

## O que muda
Na visão "Todas as chapas" do Nesting 2D, as chapas deixam de ser distribuídas numa grade única. Cada combinação de **material + espessura** ocupa sua própria linha (ex.: "Branco TX · 15 mm", "Savana · 18 mm"), com um título no início da linha mostrando material, espessura e quantidade de chapas.

- Ordem das linhas: material (A–Z), depois espessura (menor para maior).
- Dentro da linha, chapas na ordem da sequência (01, 02, …); sobras do estoque ficam na linha do seu material/espessura.
- Material/espessura ausentes aparecem como "NÃO INFORMADO".
- Linhas muito longas quebram em sublinhas do mesmo grupo para caber na tela, sem misturar grupos.
- Zoom, seleção, arrastar peças e mover entre chapas continuam funcionando igual. Exportações (DXF, .TAP, PDF) não mudam.

## Detalhes técnicos
- `src/components/cnc/NestingCanvas.tsx`: reescrever `layoutSheets` para agrupar por chave `material|thickness` (mesma normalização de `sheet-naming.ts`), escolher nº de colunas por grupo que melhor encaixe na viewport, empilhar grupos verticalmente com faixa de título (`GROUP_LABEL_HEIGHT`). Slots mantêm `index` original para não afetar seleção/transferência.
- Renderizar o título de cada grupo no SVG.
- Teste unitário de `layoutSheets` (exportado): chapas de grupos diferentes nunca compartilham linha; ordem por material e espessura.
