# Corrigir o salvamento de sobras

## Causa confirmada
O app pede ao banco a informação "sobra reservada para um projeto", mas o banco ainda não tem esse campo. Toda consulta de sobras falha com "column offcuts.reserved_project_id does not exist". Por isso a lista de sobras não carrega e o salvamento/reserva das sobras dá erro.

## O que será feito
1. Aplicar no banco a atualização que já existe no projeto (reserva e baixa de sobras por bipagem). Ela só **adiciona** campos, histórico e regras. Não apaga nem dá baixa em nenhuma sobra existente.
2. Atualizar a descrição do banco usada pelo app e tirar os atalhos provisórios do código.
3. Ajustar o cadastro de sobras para seguir a regra de área mínima de Configurações (hoje o servidor ainda exige 500 × 500 mm fixo).
4. Conferir: listar sobras no Nesting e no Estoque, cadastrar uma sobra, "Exportar todas (ZIP)" salvando as sobras, e salvar o projeto reservando as sobras usadas.

## Detalhes técnicos
- Migração: conteúdo de `supabase/migrations/20261019010000_offcut_reservation_scan_consumption.sql` (colunas `reserved_project_id`, `reserved_at`, tabela `offcut_stock_events`, RPCs `reserve_project_offcuts`, `consume_reserved_offcut`, `release_reserved_offcut`), revisado para usar `organization_id`/RLS por empresa e grants corretos antes de aplicar.
- `offcuts.functions.ts`: remover casts `as any`; validação `width/height` passa a `min(100)` com checagem de área no cliente.
- Corrigir os erros de tipo pendentes em `estoque.tsx`.
