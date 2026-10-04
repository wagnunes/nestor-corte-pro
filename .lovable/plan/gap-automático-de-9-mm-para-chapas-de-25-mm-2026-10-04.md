# GAP automático de 9 mm para chapas de 25 mm

## Resultado esperado
- Sempre que a chapa tiver espessura de **25 mm**, o GAP do nesting passa automaticamente de 7 mm para **9 mm**.
- Nas demais espessuras, o GAP continua 7 mm (ou o valor que o usuário ajustou manualmente).
- A regra vale tanto para chapas vindas de importação (CSV/JSON/PDF) quanto para o projeto padrão.

## Como será implementado
1. **Regra central:** criar uma função única `gapForThickness(thickness)` em `src/lib/cnc/import-sheet.ts` (ou módulo compartilhado): retorna `9` quando a espessura é 25 mm (com tolerância de 0,05 mm) e `7` nos demais casos.
2. **Importação:** em `applyImportedSheet` (`src/lib/cnc/import-sheet.ts`), o GAP deixa de ser fixo em 7 e passa a usar `gapForThickness(sheet.thickness)`. Assim, ao importar uma lista com chapa de 25 mm, o GAP já entra como 9 mm; se a importação não informar espessura, mantém o GAP atual.
3. **Projeto padrão/demo:** em `src/lib/cnc/demo.ts`, o GAP inicial passa a vir da mesma função (espessura 18 → continua 7 mm).
4. **Ajuste manual preservado:** o campo GAP em Configurações continua editável. Se o usuário mudar o GAP manualmente, o valor dele não é sobrescrito até uma nova importação aplicar a regra.
5. **Nesting e validações:** nenhuma alteração — eles já leem `settings.sheet.gap`, então passam a respeitar o novo valor automaticamente (inclusive o mínimo obrigatório de 7 mm, que 9 mm atende).

## Detalhes técnicos
- Arquivos alterados: `src/lib/cnc/import-sheet.ts`, `src/lib/cnc/demo.ts`, e testes em `src/lib/cnc/import-sheet.test.ts`.
- Novos testes: importação com espessura 25 → GAP 9; espessura 18/15 → GAP 7; importação sem espessura → GAP atual preservado; tolerância (25,0 / 24,98).
- Validação: `bunx vitest run src/lib/cnc` e `bunx tsgo --noEmit -p .`.
