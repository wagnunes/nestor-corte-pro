# Conferência das fitas de borda

## O que foi verificado

1. **Leitura do lote Felder (planilha + .f4g)** — correta.
   - F → baixo, T → cima, E → esquerda, D → direita (conforme você definiu).
   - "Lam 1C" → lados do comprimento (baixo/cima); "Lam 1L" → lados da largura (esquerda/direita).
   - O comprimento do .f4g fica no eixo X da peça, então as fitas do comprimento ficam realmente nas arestas longas.

2. **Giro automático para o veio em Y** — **erro encontrado**.
   Quando uma peça importada com veio horizontal é girada 90°, cima e baixo vão para o lugar certo, mas **esquerda e direita ficam trocadas**:
   - A aresta de cima deveria ir para a esquerda, mas está indo para a direita.
   - A aresta de baixo deveria ir para a direita, mas está indo para a esquerda.
   Furos, canais e contorno giram corretamente; só as fitas ficam no lado oposto. Isso afeta peças vindas de SMART/.rhex, Promob, JSON e CSV com veio horizontal (as do Felder entram sem veio definido e não são giradas).

## O que será feito

- Corrigir o giro das fitas para acompanhar exatamente o giro da peça (cima → esquerda, baixo → direita, esquerda → baixo, direita → cima), tanto na marcação de fita quanto no nome da fita.
- Adicionar um teste automático: peça com fita só em um lado, girada, deve ter a fita no lado correspondente ao giro dos furos.
- Planos salvos já recalculam ao abrir; peças já importadas com veio horizontal precisam ser reimportadas para corrigir o lado.

## Detalhes técnicos

- `orientPieceToGrainY` em `src/lib/cnc/parser.ts`: rotação `(x,y) → (h−y, x)` mapeia y=0 → x=h (direita) e y=h → x=0 (esquerda). Corrigir para `left: top`, `right: bottom` em `edgeBanding` e `edgeTapes` (top/bottom já corretos).
- Novo teste em `src/lib/cnc/parser.test.ts` comparando a posição da fita com a de um furo próximo à mesma aresta após o giro.
- Sem mudanças em .TAP, DXF ou leitura do Felder.
