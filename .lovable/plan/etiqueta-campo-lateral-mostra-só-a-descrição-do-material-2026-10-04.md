# Etiqueta: campo lateral mostra só a descrição do material

## O que muda
No campo lateral vertical (borda direita da etiqueta), o texto deixa de começar com "Chapa:" e passa a mostrar apenas a descrição do material, como já é hoje com a espessura.

- Antes: `Chapa: MDF Branco TX 15mm`
- Depois: `MDF Branco TX 15mm`

## Arquivo
- `src/lib/cnc/labels.ts` — no campo `material`, remove o prefixo `Chapa: ` do texto vertical.

## Sem outras mudanças
- Cabeçalho, croqui, fitas, código de barras e impressão não mudam.

## Validação
- `bunx vitest run src/lib/cnc`
- Conferir a prévia na tela Etiquetas.
