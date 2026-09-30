# Visualização da peça com tamanho fixo

## Objetivo
Na tela Peças, o quadro da visualização da peça (cotas, furos, rasgos e fitas) passa a ter tamanho fixo, sem crescer ou encolher conforme as medidas de cada peça. O desenho é reduzido para caber inteiro dentro do quadro, centralizado.

## O que muda

Arquivo: `src/routes/_authenticated/pecas.tsx` (componente `PieceViewer`)

- O quadro interno do desenho recebe uma altura fixa (o mesmo valor em qualquer peça).
- O SVG do desenho passa a preencher o quadro com `preserveAspectRatio="xMidYMid meet"`, de modo que qualquer peça (quadrada, larga ou estreita) apareça inteira, centralizada, dentro do mesmo quadro.

Arquivo: `src/styles.css`

- Nova regra de altura fixa para o quadro do desenho no visualizador de peças (desktop; em telas estreitas, altura reduzida para caber no celular).

## O que não muda
- Medidas reais das peças, cotas, legenda, painéis de fitas/rotação e a escala exportada — apenas a apresentação na tela.
- Outras telas (Nesting, Plano, DXF, CNC) não são afetadas.
