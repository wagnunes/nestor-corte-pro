# Cadastro de sobras na tela Estoque

## Objetivo

Permitir cadastrar novas sobras diretamente na tela Estoque, sem precisar ir ao Nesting.

## O que será feito

- Botão "Cadastrar sobra" no cabeçalho da tela Estoque, ao lado do contador.
- Ao clicar, abre um formulário (janela sobreposta) com os campos:
  - Material (obrigatório, texto livre)
  - Espessura em mm (obrigatório)
  - Largura X em mm (mínimo 900)
  - Altura Y em mm (mínimo 900)
  - Observação (opcional)
- Validação na tela: medidas mínimas de 900 × 900 mm, espessura positiva, material preenchido; mensagens de erro claras em português.
- Ao salvar, a sobra entra no estoque como origem "Manual", a lista é atualizada automaticamente e aparece uma confirmação.
- Regras existentes preservadas: estoque separado por usuário, filtros e ordenação continuam funcionando, sobras cadastradas ficam disponíveis para o nesting.

## Detalhes técnicos

- Reutiliza a server fn `createOffcuts` já existente em `src/lib/offcuts.functions.ts` (já valida com zod: material 1–200 caracteres, medidas 900–10000 mm, espessura ≤ 200 mm).
- Novo formulário em `src/routes/_authenticated/estoque.tsx` usando Dialog do shadcn, com `useQueryClient` para invalidar a query `["offcuts"]` após salvar.
- Sem mudanças no banco de dados, no Nesting ou em outras telas.
