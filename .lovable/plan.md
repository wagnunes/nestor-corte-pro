# Etiqueta de sobra: código de barras com as medidas

## Resultado esperado

No código de barras da etiqueta de sobra (tela Etiquetas e impressão), o valor lido pelo leitor passa a conter as medidas da sobra: largura, altura e espessura, em mm — e não apenas o número sequencial de hoje.

Formato codificado: `L{largura}xA{altura}xT{espessura}` (ex.: `L1840xA900xT15`).
- L = largura, A = altura, T = espessura. O gerador atual (Code 128-B) já aceita letras e números, sem mudança de biblioteca.
- Espessura ausente → não sai o trecho de T (ex.: `L1840xA900`), como nas demais regras do sistema ("NÃO INFORMADO" nunca inventado).

## O que será feito

1. **`src/lib/cnc/labels.ts`** — em `offcutLabelSvg`, trocar o valor codificado (hoje: apenas os dígitos de `d.code`, ex. `01011840900`) pelo texto com as medidas, usando `d.length` (largura X), `d.width` (altura Y) e `d.thickness`.
   - O texto impresso sob/à frente do código de barras não muda; a medida grande da etiqueta continua como está.
   - Nada muda nas etiquetas de peças normais.
2. **Teste novo** (`src/lib/cnc/labels.test.ts`): etiqueta de sobra cujo SVG contenha o Code 128 codificando `L1840xA900xT15` (dados: 1840 × 900 × 15) e o caso sem espessura codificando `L1840xA900`.

## Validação

- `bunx vitest run src/lib/cnc` e typecheck.
- Conferir na tela Etiquetas: gerar nesting com sobra e verificar a prévia da etiqueta de sobra.
