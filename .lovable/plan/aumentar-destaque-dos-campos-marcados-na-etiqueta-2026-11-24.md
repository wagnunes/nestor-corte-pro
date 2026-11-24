# Aumentar destaque dos campos marcados na etiqueta

Reforçar visualmente os 4 itens marcados em verde, sem mudar posições (offsets X/Y) nem os demais campos.

## Mudanças

- **Cliente: HOTEL** — negrito (700) e fonte de 34 → 39.
- **Chapa 01** — texto "Chapa" em negrito e número maior (≈ 44, peso 900).
- **Material vertical (GIANDUIA_TRA_25MM 25.5mm)** — negrito (700) e fonte de 26 → 30, ajustado para caber na altura.
- **Legenda de fitas (B2: Gianduia...)** — cor cinza → preta, negrito, fonte de 22 → 28.

## Técnico

Apenas `src/lib/cnc/labels.ts` (linhas ~117-118, 717-726); mesmo SVG para tela e impressão. Atualizar `labels.test.ts` se afirmar tamanhos/pesos.