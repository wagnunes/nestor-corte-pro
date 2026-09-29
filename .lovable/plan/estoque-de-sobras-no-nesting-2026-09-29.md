# Estoque de sobras no Nesting

## Objetivo

Cadastrar sobras de chapa (manual e automaticamente) e usá-las primeiro nos próximos cálculos de nesting, no projeto atual ou em projetos futuros.

## Regras definidas

- Tamanho mínimo para guardar: 900 × 900 mm (sobras menores são ignoradas).
- Cadastro manual: material, espessura, largura (X), altura (Y), observação opcional.
- Cadastro automático: ao fim do nesting, o sistema detecta áreas retangulares livres de pelo menos 900 × 900 mm e as sugere; o usuário confirma quais salvar.
- Uso: o nesting preenche primeiro as sobras compatíveis (mesmo material e espessura), depois abre chapas inteiras.
- Baixa imediata: as sobras usadas saem do estoque quando o projeto é salvo.
- Veio sempre em Y, origem inferior-esquerda, margem e GAP iguais aos das chapas.
- Estoque separado por usuário.

## Tela (aba Nesting)

- Novo painel "Sobras": lista (material, espessura, medidas, origem, data), botão "Cadastrar sobra", excluir.
- Opção "Usar sobras do estoque" ligada por padrão mas pode ser desligda.
- Após calcular: bloco "Sobras detectadas" com seleção e botão "Salvar no estoque".
- Chapas geradas a partir de sobra aparecem identificadas como SOBRA no nome e no visual.

## Detalhes técnicos

- Tabela `offcuts` (user_id, material, thickness, width, height, source manual|auto, origin_project_id, notes, consumed_at, consumed_project_id), GRANTs, RLS `auth.uid() = user_id`, trigger updated_at.
- Server fns `listOffcuts`, `createOffcuts`, `deleteOffcut`, `consumeOffcuts` com `requireSupabaseAuth` em `src/lib/offcuts.functions.ts`.
- `runNesting` recebe lista opcional de sobras; tenta posicionar em cada sobra compatível antes das chapas padrão. `NestedSheet` ganha `offcutId` opcional.
- Detecção de sobras livres por retângulos máximos a partir das peças posicionadas, respeitando margem.
- `saveToCloud` chama `consumeOffcuts` com os `offcutId` usados.
- Nomes de chapa mantêm a regra de material + sequência, com sufixo de sobra.
- Testes para detecção de sobras e prioridade no nesting. DXF/.TAP seguem usando as dimensões reais da sobra.