# Importar o formato JSON "CorteCloud"

## O que o arquivo traz (1_BENO_1_564654_CORTECLOUD.json)
- Raiz `{ parts: [...] }`, 133 peças.
- Cada peça: `quantity`, `c` (comprimento), `l` (largura), `function` (ex. `A(LAT_ESQ` = módulo A + nome), `complement` (código, ex. 1402), `material` (ex. "Nuvem 18mm"), fitas `c1`, `c2`, `l1`, `l2` (ex. "Nuvem 0.45mm" ou null).
- 48 peças com `machining`: `x`, `y`, `z` (espessura), `startSide`, `verticalDrills[]` (316 furos: face "i", corner 3, x, y, depth, diameter, bolthole) e `furrowMachining` (19 rasgos de fundo: face "i", depth 8, width 6,7, distance 12/15).

## Como cada campo vai entrar
- Peça: largura = `c`, altura = `l`, espessura = `z` ou o número do material ("18mm" → 18); material = nome sem a espessura ("Nuvem"); quantidade = `quantity`.
- Código/nome: código = `complement` + nome da `function`; o prefixo antes de "(" (A, B, C…) vira o Módulo da etiqueta. Peças sem prefixo ficam com Módulo "—".
- Fitas: `c1`/`c2` = arestas do comprimento (inferior/superior), `l1`/`l2` = arestas da largura (esquerda/direita); null = sem fita. Nome da fita guardado por aresta.
- Furos: cada `verticalDrill` vira furo cego (ou passante quando a profundidade ≥ espessura), com X/Y, diâmetro e profundidade reais. `corner 3` = origem inferior-esquerda, igual ao sistema.
- Rasgo de fundo: `furrowMachining` vira um CANAL ao longo do comprimento, a `distance` mm da borda, largura e profundidade do arquivo.
- Face "i" = face inferior; o sistema marca a face e avisa quando a usinagem fica do lado de baixo.
- Veio: segue a lista de materiais com veio já usada nas importações.
- Nada inventado: campo ausente vira "NÃO INFORMADO" com aviso.

## Pontos a confirmar no primeiro teste
- Lado de referência do rasgo (`distance`) e significado de `startSide`; adoto distância a partir da borda `l2` (topo) e mostro aviso para conferência se não houver confirmação.
- Se "i" for face interna (superior) em vez de inferior, basta trocar uma regra.

## Técnico
- Novo `src/lib/cnc/cortecloud.ts`: `isCorteCloudData` (raiz `parts` com `c`, `l`, `function`, `material`) e `parseCorteCloud` retornando `PromobResult`, usando `orientPieceToGrainY`.
- `ImportPanel.tsx`: detecção antes de BoardPart/Promob no fluxo JSON (individual e lote).
- Teste `cortecloud.test.ts` com fixture reduzida do arquivo: 133 peças, materiais/espessuras, 316 furos Ø3 15,5 mm, 19 canais 6,7 × 8 mm, fitas por aresta, módulo "A".
- Registrar o formato em `mem://features/formato-json-padrao` (novo item) e regra no `src/lib/cnc/AGENTS.md`.
