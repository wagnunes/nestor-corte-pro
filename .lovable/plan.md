# Negrito apenas no número da chapa

## Resultado esperado
No cabeçalho da etiqueta, o nome da chapa aparece como "MATERIAIS NN" (ex.: "MDF 01"). Somente o número sequencial de dois dígitos fica em negrito; a descrição do material volta ao peso normal de antes. O sufixo "SOBRA", quando existir, também permanece no peso normal.

## Implementação
1. Em `src/lib/cnc/labels.ts`, no texto do cabeçalho (linha do `positioned("sheet", ...)`), remover o `font-weight="700"` do texto inteiro e dividir `sheetLabel` em duas partes: a descrição (nome do material, mais " SOBRA" se houver) em peso normal e o número final de dois dígitos em negrito, usando um `<tspan font-weight="700">` dentro do mesmo `<text>`.
2. Quando o rótulo não termina em número (rótulo padrão "Chapa —"), renderizar tudo em peso normal, sem tspan.
3. Manter o alinhamento à direita (`text-anchor="end"`) e a posição atual: como tudo continua dentro de um único `<text>`, a posição não muda.

## Detalhes técnicos
- Extração do número: regex `/^(.*?)(\d{1,2})\s*$/` sobre `sheetLabel`; se casar, descrição = grupo 1 e número = grupo 2; se não, sem tspan.
- Atualizar o teste de `labelSvg` para cobrir: "MDF 01" gera `<tspan font-weight="700">01</tspan>` com "MDF" em peso normal; "Chapa —" sem tspan.
- Prévia, HTML baixado e impressão continuam compartilhando o mesmo SVG, sem mudanças nos offsets X/Y.
