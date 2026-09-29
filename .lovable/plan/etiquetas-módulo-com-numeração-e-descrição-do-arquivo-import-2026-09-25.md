# Etiquetas — Módulo com numeração e descrição do arquivo importado

## Objetivo
No campo **Módulo** da etiqueta, mostrar a numeração e a descrição do módulo vindas do arquivo importado (SMART/Gabster `.rhex`), em vez da primeira letra da descrição da peça.

## Origem dos dados (confirmada com o usuário)
- Campo `Module` de cada peça no arquivo `.rhex` (número/código do módulo).
- Campo `LabelData.smart_03` do arquivo: `Description = "Estrutura"` (nome/descrição do módulo) e `Value` = número correspondente do módulo.

## Estado atual
- `rhex.ts` lê `part.Module`, mas o mistura no código da peça (`Module / Description`) e não guarda o módulo separado; `LabelData` é declarado no tipo, mas não é lido.
- `labels.ts` (`moduleOf`) procura `modulo/module/MODULO` no metadata da primeira operação e, sem achar, cai na descrição da peça; a etiqueta renderiza só `charAt(0)`.

## Mudanças

1. **`src/lib/cnc/rhex.ts`**
   - Ler `part.LabelData` e extrair as entradas `smart_xx` (em particular `smart_03`): guardar `Description` (nome do módulo) e `Value` (número do módulo).
   - Gravar na peça um campo de módulo estruturado, ex.: `piece.module = { number: <Module || smart_03.Value>, description: <smart_03.Description> }`, sem alterar o `code` atual.
   - Manter fallbacks: se `smart_03` não existir, usar `part.Module`; se nada existir, `null` (nunca inventar valor).

2. **`src/lib/cnc/types.ts`**
   - Adicionar `module?: { number: string | null; description: string | null } | null` ao tipo `Piece`.

3. **`src/lib/cnc/promob.ts` (CSV/JSON Promob)**
   - Se existirem colunas `MODULO` / `MODULO_DESCRICAO` (ou equivalentes), preencher o mesmo campo `piece.module`; caso contrário, deixar `null`.

4. **`src/lib/cnc/labels.ts`**
   - `moduleOf` passa a priorizar `piece.module`: exibir `número - descrição` (ex.: `03 - Estrutura`); se só houver número, só o número; se só houver descrição, só a descrição.
   - Remover o `charAt(0)` da renderização: o campo Módulo mostra o texto completo (mantendo a fonte 42 px bold, com redução automática de tamanho se o texto for longo, para não estourar a etiqueta).
   - Fallback final permanece `—` quando o arquivo não trouxer módulo.

5. **Verificação**
   - `bunx tsgo --noEmit` limpo.
   - Teste com o arquivo `1_SANDRO_1_GOURMET_SMART.rhex`: etiquetas mostram o número e a descrição do módulo de cada peça.

## Fora de escopo
- Nenhuma mudança em nesting, DXF, orçamento ou demais campos da etiqueta.
