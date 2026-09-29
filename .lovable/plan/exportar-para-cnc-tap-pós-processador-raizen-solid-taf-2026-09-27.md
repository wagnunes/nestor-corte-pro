# Exportar para CNC (.TAP — pós-processador RAIZEN SOLID TAF)

## Objetivo
Nova aba "Exportar para CNC" que gera um `.tap` por chapa otimizada (CHAPA_001.tap, CHAPA_002.tap…) a partir dos dados do nesting (peças, posições, rotações, operações) — sem converter o DXF e sem alterar o otimizador.

## O que foi lido nos arquivos de referência
- Formato exato do pós: cabeçalho M157/M158/M162/T M6/M3 S/M150, G00, primeiro G1 com F, G2/G3 com I/J incrementais, troca de ferramenta com M5, rodapé M5/M159/M163/M151/G53 Z-5/G53 X30 Y2800/M30 e `%`. X/Y/Z/I/J com 3 casas, F com 1, CRLF, numeração N1 +1.
- No TAP de exemplo o Z zero é a mesa (não o topo da chapa): chapa de 15 mm, furo P1 → Z14, P13 → Z2, P15-5 → Z-0,5, corte total → Z-0,2, segurança Z20,080. Regra usada: **Z = espessura − profundidade**, com sobrecorte configurável no corte total.
- O exemplo usa T1 (furos), T2, T8 e T3 (contorno com cantos em arco, F7500).

## Funcionalidades
1. **Configurações CNC / Pós Raizen** (salvas no projeto): nome da máquina, pós, unidade (mm), Z seguro (20,080), sobrecorte do corte total (0,2), avanço de mergulho e de corte, tabela de ferramentas T1/T2/T3/T8 editável (descrição, diâmetro, spindle, avanço) e tabela "tipo de operação/camada → ferramenta" editável.
2. **Tela Exportar para CNC**: seleção de chapa, resumo (dimensão, contagem de furos/rasgos/canais/recortes/pockets/corte externo/marcações, ferramentas usadas, total de G00/G1/G2/G3), simulação da trajetória sobre a chapa (rápidos tracejados em uma cor, usinagem em outra por tipo), botões "EXPORTAR TAP" (chapa atual) e "Exportar todas" (ZIP com um .tap por chapa).
3. **Ordem de usinagem determinística**: agrupada por ferramenta (furos → rasgos/canais/pockets → recortes internos → corte externo por último), vizinho mais próximo dentro do grupo; sempre subir a Z seguro, G00, descer em G1, usinar, subir.
4. **Arcos reais**: contornos curvos e cantos arredondados saem como G2/G3 (não quebrados em G1); furos maiores que a ferramenta viram interpolação circular.
5. **Validação bloqueante**: geometria/chapa válidas, toda operação com ferramenta configurada e profundidade válida, sem NaN/infinito, I/J válidos em arcos, trocas de ferramenta corretas, cabeçalho, rodapé e `%` final. Com erro, o download fica bloqueado e a operação com problema é listada (peça + operação).

## Detalhes técnicos
Módulos novos em `src/lib/cnc/cnc/`: `geometry-parser.ts` (peças posicionadas → segmentos linha/arco em coordenadas da chapa, reutilizando transformações do DXF), `operation-mapper.ts` (operação → DRILL/SLOT/CHANNEL/POCKET/INNER_CUT/OUTER_CUT/MARK com a mesma camada do DXF), `tool-manager.ts`, `raizen-post.ts` (templates do .pp), `tap-generator.ts`, `tap-validator.ts`, `cnc-exporter.ts` (orquestra; interface de pós permite outros no futuro). Nova rota `src/routes/cnc.tsx` + item no menu; configurações em `ProjectSettings.cnc` (opcional, com padrões). Testes vitest comparando a estrutura do TAP gerado com o `CHAPA_001.tap` (cabeçalho, numeração, trocas, G00/G1/G2/G3, F/S, Z seguro, rodapé, `%`).

## Pontos a confirmar depois (valores iniciais editáveis, não inventados como definitivos)
- Qual ferramenta faz cada tipo de operação (inicial: T1 furos, T2 rasgos/canais, T8 pockets/recortes, T3 corte externo) e diâmetros/rotações — o usuário ajusta na tabela.
- Entradas em rampa (vistas no exemplo) ficam como opção futura; inicialmente mergulho vertical em G1.
