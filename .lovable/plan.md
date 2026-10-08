# Furos maiores que Ø35 tratados como recortes

## Regra
Todo furo com diâmetro **maior que 35 mm** (Ø35 exato continua como hoje: broca ou interpolado) passa a ser um recorte circular:
- Camada **05_RECORTES** no DXF, em vez de uma camada de furo.
- No .TAP: contorno circular com compensação para dentro (mesma folga dos recortes), corte passante, feito **antes** do corte externo da peça, com a fresa dos recortes.
- Desenho, simulação, plano e etiquetas mostram o furo como recorte.
- Profundidade informada no arquivo é ignorada: recorte é sempre passante. Aviso na exportação quando o arquivo indicava um furo não passante maior que Ø35, para conferência.

Furos até Ø35 não mudam.

## Verificação
- Testes: Ø36 e Ø60 viram recorte circular passante (camada, ferramenta, ordem antes do corte externo, raio = Ø/2 − folga); Ø35 e Ø8 inalterados; Raizen continua idêntico nos arquivos de referência sem furos > Ø35.
- Conferir no Nesting/CNC uma peça com furo grande.

## Detalhes técnicos
- Helper único `isLargeHoleCut(op)` (diâmetro > 35 + 0,05) em `dxf.ts`, usado por `layerNameForOperation`/`buildHoleLayerMap` (excluir do mapa de furos) e pela prévia DXF.
- `operation-mapper.ts`: antes do ramo DRILL, se `isLargeHoleCut`, `push("INNER_CUT", …, through=true)` com `circlePath(c, d/2 − innerOffset)` e `nominalPaths` com o círculo nominal; ferramenta pela camada 05_RECORTES.
- Encaixe por contorno (`nesting-shapes`) já considera vazios de recortes passantes: incluir esses círculos.
- Registrar regra em `src/lib/cnc/AGENTS.md`.
