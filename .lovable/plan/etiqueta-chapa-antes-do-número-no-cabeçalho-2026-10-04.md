# Etiqueta: "Chapa" antes do número no cabeçalho

## O que muda
No cabeçalho da etiqueta (Etiquetas, prévia e impressão), o texto volta a exibir a palavra "Chapa" antes do número sequencial, que continua em negrito.

- Antes: `01`
- Depois: `Chapa 01` — apenas o número `01` em negrito; "Chapa" fica com o peso normal.

## Arquivos
- `src/lib/cnc/labels.ts` — em `sheetLabelParts()`, quando o rótulo da chapa termina em número, emitir `Chapa <tspan font-weight="700">N</tspan>`; quando não há número reconhecível, mantém o nome completo como hoje (fallback).
- `src/lib/cnc/labels.test.ts` — ajusta o teste do cabeçalho para esperar `Chapa ` antes do `<tspan>` em negrito.

## Sem outras mudanças
- Campo lateral "Chapa: material" permanece como está.
- Nenhum outro texto, medida ou exportação é alterado.

## Validação
- `bunx vitest run src/lib/cnc` (testes de etiquetas)
- Conferir a prévia na tela Etiquetas (cabeçalho e impressão).
