# Etiqueta: afastar cabeçalho da descrição "Chapa: material"

## O que muda
O conjunto do cabeçalho à direita da etiqueta — "Chapa 01" (sequência da chapa) e "2.S" (sequência da etiqueta) — desloca um pouco para a esquerda para não colidir com o campo vertical "Chapa: material" na borda direita.

- Sequência da chapa: âncora direita sai de 130 para 170 unidades (≈ 4 mm para a esquerda).
- Sequência da etiqueta: âncora direita sai de 24 para 64 unidades (≈ 4 mm para a esquerda).
- A distância entre os dois textos permanece a mesma.

## Arquivos
- `src/lib/cnc/labels.ts` — linha do cabeçalho: muda `x="${W - 130}"` (sheet) e `x="${W - 24}"` (instance) para `W - 170` e `W - 64`. A linha divisória do cabeçalho e os demais elementos não mudam.

## Sem outras mudanças
- Os deslocamentos X/Y configuráveis na tela Etiquetas continuam valendo por cima dessas posições.
- Medidas, código de barras, croqui e impressão não mudam.

## Validação
- `bunx vitest run src/lib/cnc`
- Conferir a prévia na tela Etiquetas (cabeçalho afastado do texto vertical).
