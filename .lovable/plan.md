# Importar DXF de contornos para uma peça existente

## Objetivo
No editor de peças, o botão "Importar DXF de contornos" lê um arquivo DXF e acrescenta à peça aberta operações de contorno: recortes internos e, se você escolher, o contorno externo. A peça não é recriada e as dimensões, o material, as fitas e as outras operações continuam iguais.

## Fluxo para o usuário
1. Abra a peça no editor e clique em "Importar DXF de contornos".
2. Escolha o arquivo `.dxf`.
3. Uma prévia mostra a peça (L × A) com as formas lidas sobrepostas. Em cada forma você vê:
   - o papel sugerido: recorte interno (INNER_CUT) ou contorno externo (OUTER_CUT);
   - a camada de origem;
   - a profundidade: passante quando a camada indica passante; caso contrário, "NÃO INFORMADO", que você precisa preencher.
4. Em cada forma, você pode desmarcar a importação ou trocar o papel.
5. Ao clicar em "Aplicar", as operações entram na peça e o plano de corte fica marcado como desatualizado para gerar o nesting de novo.

## Regras
- O DXF é lido em mm reais, com a origem no canto inferior esquerdo da peça. Não aplicamos escala, centralização nem ajuste automático.
- Uma forma que sai dos limites da peça (tolerância de 0,5 mm) fica bloqueada, com aviso. Não recortamos nem deslocamos a forma.
- Só formas fechadas são aceitas: polilinhas, arcos com bulge, círculos, ou linhas e arcos que se encadeiam. Formas abertas aparecem como aviso e são ignoradas.
- Contorno externo: quando você confirma, a forma passa a ser o contorno da peça (`piece.contour`) e precisa envolver os recortes internos.
- Sem profundidade confirmada, a operação não é liberada para o .TAP. Não inventamos nenhum valor.
- Círculos com Ø ≤ 35 mm continuam como furos e não entram como contorno. Seguem a regra atual (`isLargeHoleCut` / `hole35Mode`).

## Detalhes técnicos
- Novo módulo puro `src/lib/cnc/dxf-piece-contours.ts`:
  - `parseDxfContoursForPiece(text, piece)` reutiliza `readDxfShapes` e `bulgePoints` de `dxf-import.ts`;
  - retorna os candidatos (pontos, camada, papel sugerido, profundidade ou null, status de validação);
  - `applyDxfContours(piece, accepted)` gera um `CNCOperation` imutável com `metadata.points` (o mesmo formato de rhex/F4G, lido por `decodePoints`), mais `metadata.source = "dxf-contour"` e `sourceFile`.
- O papel sugerido vem da camada externa configurável (`DEFAULT_DXF_IMPORT`) e da forma de maior área que envolve as outras. A camada de recorte (05_RECORTES ou o nome da camada) define se a forma é passante.
- UI: um diálogo no `PieceEditor.tsx` com uma prévia SVG simples, salvando pelo fluxo atual do editor (store → server fn).
- O DXF de saída, o nesting e o .TAP já consomem `INNER_CUT` / `OUTER_CUT` com `points`. Nenhum exportador muda.
- Testes Vitest: retângulo interno, círculo Ø80, forma com bulge, forma fora da peça (bloqueada), forma aberta (ignorada), contorno externo em L, imutabilidade da peça original e profundidade ausente = null.
- Uma regra nova em `src/lib/cnc/AGENTS.md`.

## Optional ideas
- Ajustar a escala ou o ponto zero do DXF manualmente antes de aplicar.
