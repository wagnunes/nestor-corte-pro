# Resolver "DRILL desceria a Z-6.500 (abaixo da mesa)" — lote RHEX

## Causa provável
O furo pede uma profundidade 6,5 mm maior que a espessura da chapa, e o .TAP bloqueia para a broca não descer na mesa.

No importador RHEX há um ponto confirmado no código: furos de **lateral/borda** (Face "Left"/"Right" no arquivo) ficam com face "não informada" e **mesmo assim entram no .TAP como furos verticais pela face de cima**. Um furo de borda tem profundidade medida para dentro da peça (ex.: 22 mm), maior que a espessura da chapa (15/18 mm). Isso bate com o erro.

Sem o arquivo das peças 6750 e 6804 não dá para confirmar qual dos dois casos é. Por isso o plano trata os dois.

## O que muda
1. **Furo de lateral (RHEX Left/Right) sai do .TAP**, com aviso por peça: "furo na lateral ESQUERDA/DIREITA não entra no TAP (precisa de furação horizontal)". Funciona como já acontece com furos da face de baixo. Assim evitamos furar a face da peça no lugar errado, e nesse caso não convertemos para passante.
2. **Furo na face mais fundo que a chapa vira passante** (sua escolha): desce até atravessar a chapa mais a sobra de passagem configurada (0,2 mm), com o aviso "furo Ø8 pedia 21,5 mm numa chapa de 15 mm; cortado como passante".
3. **Mensagens mais claras**: os avisos passam a mostrar diâmetro, profundidade pedida e espessura da chapa.
4. Nada muda em DXF, nesting ou 3D. Só muda a montagem do .TAP.

## Detalhes técnicos
- `src/lib/cnc/cnc/operation-mapper.ts`, laço de operações: logo após o teste de `face === "BOTTOM"`, pular as operações com `metadata.rhexLateralFace` em LEFT/RIGHT e emitir um WARNING.
- No ramo `DRILL` (broca exata e Ø35 em modo broca): se `op.depth > surfaceZ + 0.01`, chamar `push` com `depth = surfaceZ` e `through = true`, e emitir um WARNING com os valores. Os ramos BORE/POCKET continuam com o erro atual.
- O erro "abaixo da mesa" continua como proteção final, agora com profundidade e espessura no texto.
- Testes em `operation-mapper` (vitest):
  - furo RHEX Left com depth 22 em chapa 15: sem ERROR, com WARNING e fora das ops;
  - furo TOP Ø8 com depth 21,5 em chapa 15: vira DRILL com zCut = −0,2 e WARNING;
  - furo normal de 12 mm: sem mudança.
- Registrar a regra no `src/lib/cnc/AGENTS.md`.
