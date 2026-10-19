# Implantação segura — reserva e baixa de sobras por bipagem

**Branch:** `feat/offcut-reservation-scan-consumption` · **PR:** [#10](https://github.com/wagnunes/nestor-corte-pro/pull/10)

**Projeto Supabase correto do Nestor Corte Pro:** `unslmvkcatybpfuspdvl` (conforme `supabase/config.toml`).
**NÃO modificar o projeto Supabase `uojzycmpokrjzziqcbpq` (Sofistkato 3D).**

Esta implementação é **schema-first**: deve-se preparar o banco com a migração antes de publicar o código, que depende dos novos campos e RPCs.

## Passo a passo para Lovable

1. No Lovable, abrir o projeto **Nestor Corte Pro** conectado ao GitHub `wagnunes/nestor-corte-pro`.
2. Confirmar que o backend Supabase/Lovable Cloud realmente usa **`unslmvkcatybpfuspdvl`**. Não aplicar migrações se o project ref for diferente. Fazer um backup do banco antes de modificar.
3. Revisar e aplicar **uma única vez** a migração SQL do PR #10:
   `supabase/migrations/20261019010000_offcut_reservation_scan_consumption.sql`.
   - Adiciona `offcuts.reserved_project_id`, `offcuts.reserved_at`.
   - Cria `offcut_stock_events` (auditoria).
   - Cria RPCs `reserve_project_offcuts`, `consume_reserved_offcut`, `release_reserved_offcut`.
   - Protege status contra UPDATE direto, impede exclusões de sobras com histórico.
   - **Não apaga ou consome registros existentes.** Sobras com `consumed_at` continuam consumidas.
4. Antes da publicação, confirmar a existência das tabelas e funções e os privilégios no Supabase (SQL de consulta abaixo). Parar a implantação se houver erro.
5. Verificar o código do PR #10 e mesclar a branch na `main` **somente após a migração funcionar**. Publicar no Lovable e testar com um usuário de produção autorizado.
6. Após validação física da leitura no equipamento, liberar para operadores.

## Verificações somente leitura no SQL Editor do Supabase

```sql
SELECT column_name, data_type FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'offcuts'
 AND column_name IN ('id', 'reserved_project_id', 'reserved_at', 'consumed_at', 'consumed_project_id')
 ORDER BY column_name;
SELECT routine_name FROM information_schema.routines WHERE routine_schema = 'public'
 AND routine_name IN ('reserve_project_offcuts', 'consume_reserved_offcut', 'release_reserved_offcut')
 ORDER BY routine_name;
SELECT count(*) AS historico_eventos FROM public.offcut_stock_events;
SELECT
  count(*) FILTER (WHERE consumed_at IS NULL AND reserved_project_id IS NULL) AS disponiveis,
  count(*) FILTER (WHERE consumed_at IS NULL AND reserved_project_id IS NOT NULL) AS reservadas,
  count(*) FILTER (WHERE consumed_at IS NOT NULL) AS consumidas
FROM public.offcuts;
```

Compare as contagens antes/depois da implantação; a migração não deve baixar nenhuma sobra.

## Teste de aceitação (ambiente supervisionado, com sobras de teste)

1. **Cadastro e identidade:** cadastrar duas sobras de teste idênticas (por exemplo, 1579 × 780 × 25 mm Jequitibá Trend). Ambas devem possuir UUIDs e códigos `SBR1...` diferentes ao imprimir a etiqueta na tela **Estoque**.
2. **Reservar:** criar nesting usando a primeira sobra e **Salvar** o projeto. Estado esperado: `Reservada` para esse projeto; `consumed_at` continua vazio. Ela não pode aparecer no nesting de outro projeto.
3. **Não repetir reserva:** salvar novamente sem alterar o plano não deve criar evento `RESERVED` extra.
4. **Bipar na produção:** em **Produção → Bipar sobra**, ler o ID da primeira sobra seguido de Enter. Esperado: `Consumida`, com `consumed_at` e projeto registrados; 1 evento `CONSUMED`.
5. **Bipagem repetida:** ler o mesmo código novamente. Esperado: aviso `já consumida` e **zero novas baixas/eventos**.
6. **Etiqueta antiga:** código sem ID (`1579-780-25-JEQUITIBA TREND` ou `1579=780=25=jEQU~T~BA TRE`) deve ser recusado em Produção, sem alterar estoque.
7. **Cancelar reserva:** reservar a segunda sobra em outro plano e usar **Liberar reserva** antes de cortar. Ela volta a `Disponível`; o plano é marcado como desatualizado. Tentar salvar o mesmo plano antigo deve falhar até **reprocessar nesting**.
8. **Concorrência:** tentar reservar uma mesma sobra em dois projetos deve impedir a segunda reserva, sem alterar a primeira.
9. **Conferir auditoria:** `offcut_stock_events` deve registrar `RESERVED`, `RELEASED`, `CONSUMED` com operador, data e projeto, sem duplicação.
10. **Leitor real:** imprimir a etiqueta de estoque 100 × 70 mm, testar leitura física `SBR1...` e conferir alinhamento, velocidade e confirmação sonora/visual.

## Regras importantes

- A etiqueta *preliminar* `SOBRA` criada a partir do nesting contém dimensões, mas não é prova de cadastro. Primeiro cadastre a sobra em **Estoque → Ler etiqueta**; depois imprima ali a nova etiqueta **com ID único**. Só esta última funciona para baixa por bipagem.
- Nenhuma bipagem pode consumir sobra **Disponível** sem reserva vinculada a nesting salvo.
- Alterar geometrias CNC, nesting, TAP ou DXF está **fora do escopo**.
- **Rollback seguro:** se o site apresentar erro, reverter a publicação do frontend para a versão anterior; **não remover colunas ou apagar histórico** do banco de forma automática. Planejar reversão da migração apenas com backup e revisão dos dados já movimentados.
- A verificação `tsc --noEmit` do repositório ainda encontra um erro **preexistente** na tela CNC (`ocrBlocked`, TS2379) fora deste PR; as verificações padrão de testes e compilação devem permanecer obrigatórias.

## Prompt para Lovable

> No projeto Nestor Corte Pro, conectado ao repositório `wagnunes/nestor-corte-pro`, prepare a implantação do PR #10 `feat/offcut-reservation-scan-consumption`. Primeiro confirme que o Supabase conectado é `unslmvkcatybpfuspdvl`. Nunca altere `uojzycmpokrjzziqcbpq`. Analise a migração `supabase/migrations/20261019010000_offcut_reservation_scan_consumption.sql` e solicite minha confirmação antes de aplicá-la à produção. Preserve todos os dados e realize backup. Após a migração, valide as RPCs, a listagem de sobras, o cadastro, a reserva ao salvar nesting e a bipagem do ID único, inclusive leituras repetidas. Não altere algoritmos CNC/nesting ou outros módulos. Não publique o frontend antes de confirmar a compatibilidade do backend. Registre os resultados de cada etapa.
