# Aba "Materiais" no Orçamento: chapas e fitas por material, espessura e metragem

## Objetivo
Na tela Orçamento, adicionar uma aba de visualização (ao lado da visão de preços atual) que consolida:
- **Chapas**: quantidade de chapas do nesting, separadas por material e espessura, com metragem (área em m²) de cada grupo e total.
- **Fitas de borda**: metragem total (metros lineares) separada por nome da fita (ex.: "FITA BRANCO15 0,45"), e por material/espessura da peça quando a fita não tiver nome.

## Comportamento
- Dois botões no topo da página: **Preços** (visão atual, padrão) e **Materiais** (nova).
- Aba Materiais mostra dois painéis:
  1. **Chapas** — tabela: Material | Espessura | Qtd de chapas | Área por chapa (m²) | Área total (m²). Usa o resultado do nesting já gerado; se o nesting estiver desatualizado ou não existir, mostra aviso "Gere o nesting para ver as chapas" e estima pelas peças (área total das peças por material/espessura, sem contar chapas).
  2. **Fitas de borda** — tabela: Fita | Material da peça | Espessura | Metragem (ml). Soma as arestas marcadas de cada peça multiplicado pela quantidade, usando `pieceTapes()` (nomes reais das fitas, incluindo cores diferentes na mesma peça). Fita sem nome entra como "FITA NÃO IDENTIFICADA" — nunca inventa nome.
- Totais no rodapé de cada tabela. Nenhum valor inventado: material/espessura ausentes aparecem como "NÃO INFORMADO".

## Detalhes técnicos
- `src/lib/cnc/pricing.ts` (ou novo `materials-summary.ts`): funções puras `summarizeSheets(nesting)` e `summarizeTapes(pieces)` retornando grupos ordenados; testes unitários com peças de fitas mistas e chapas de materiais diferentes.
- `src/routes/_authenticated/orcamento.tsx`: estado `tab: "precos" | "materiais"`, lê `nesting` e `pieces` do `useCnc()`; renderiza as duas tabelas com o mesmo visual `panel`/`tech-label` existente.
- Sem alteração em cálculo de preços, nesting ou exportação PDF.
