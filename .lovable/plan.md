# Percurso Offset (espiral concêntrica) nos pockets

## O que muda
- Usinagens POCKET passam a ser esvaziadas no estilo **Offset** da imagem: anéis concêntricos que acompanham o contorno, do centro para fora, terminando com uma passada de acabamento na borda.
- Nova opção nas Configurações CNC (Pós-processador): **Estratégia de pocket** = Offset (padrão) ou Raster (zigue-zague atual), e **Direção do corte** = Subir (climb, padrão) ou Convencional.
- Rasgos e canais continuam com o percurso atual (zigue-zague ao longo do eixo maior).
- Pockets poligonais (com pontos) também recebem anéis offset pelo contorno real.
- Sobreposição entre anéis: 80% do diâmetro da fresa (mesmo passo do raster atual). Rampa e profundidades por passada continuam valendo.

## Detalhes técnicos
- `geometry-parser.ts`: nova `offsetClearPaths(points, toolD, stepover, climb)` usando `ClipperOffset` repetido (−r, −r−step, …) até sumir; anéis ordenados de dentro para fora, ligados por movimento em linha dentro do material (sem levantar quando o anel seguinte contém o anterior); sentido CCW/CW conforme climb/convencional. Retorna null se a fresa não cabe.
- `types.ts` (cnc): `CncSettings.pocketStrategy?: "OFFSET" | "RASTER"`, `pocketClimb?: boolean`.
- `operation-mapper.ts`: para `kind === "POCKET"` (retângulo e polígono) usa `offsetClearPaths` quando estratégia = OFFSET; SLOT/CHANNEL inalterados.
- `cnc.tsx`: dois campos de rádio na coluna de configurações.
- Simulação já desenha `paths` genéricos — sem mudança.
- `tap.test.ts`: testes — pocket 100×60 com fresa Ø6 gera anéis concêntricos dentro do retângulo com último anel a r da borda; climb vs convencional invertem o sentido; RASTER mantém o comportamento antigo; fresa maior que o pocket gera erro.
