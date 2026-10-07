# GAP para chapas de 25 mm ou mais

## O que muda
Em Configurações, ao lado do GAP atual, novo campo **"GAP chapas ≥ 25 mm"** com valor inicial **8 mm** (editável). Também um campo de espessura mínima (padrão 25 mm).

- Chapas com espessura igual ou acima do limite usam esse GAP no nesting, na movimentação manual de peças e na validação de colisão.
- Chapas mais finas continuam usando o GAP normal.
- Num mesmo lote com chapas de 18 e 25 mm, cada grupo usa o seu GAP.
- Substitui a regra automática antiga "25 mm → 9 mm" na importação: o GAP normal volta a 7 mm na importação e as chapas grossas passam a usar o novo campo (8 mm).
- Projetos antigos sem o campo assumem 8 mm.

## Detalhes técnicos
- `types.ts` (`SheetSpec`): `thickGap?: number` (padrão 8) e `thickGapMinThickness?: number` (padrão 25).
- `import-sheet.ts`: novo `gapForSheet(settings, thickness)`; `gapForThickness` deixa de devolver 9 (importação mantém GAP normal).
- `nesting.ts`: usar o GAP do grupo (por `groupThickness`) em `packSheet`/`packSheetOrdered`/`MaxRectsSheet`/`shapesClear`; demais usos de `sheet.gap` (mover peça, validação) usam a espessura da chapa.
- `configuracoes.tsx`: dois campos novos.
- Atualizar memória "GAP por espessura" e testes (`import-sheet.test.ts`, teste novo de nesting 25 mm com GAP 8).
