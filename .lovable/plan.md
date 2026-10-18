# Várias sobras por chapa

## Problema
Hoje o sistema acha as áreas livres da chapa, mas elas se sobrepõem. Ele fica com a maior e descarta tudo o que encosta nela. Por isso, quase sempre sai só uma sobra por chapa, mesmo quando sobra espaço em mais de um canto.

## O que muda
- Depois de escolher a maior sobra, o sistema "recorta" essa área da chapa e procura de novo no espaço que resta. Ele repete isso até não caber mais nenhuma sobra com a área mínima (mm²) e o lado mínimo de Configurações.
- Entre duas sobras vizinhas fica o GAP padrão, para a fresa poder cortar as duas sem colisão. A folga de 2× GAP em volta das peças continua igual.
- O sistema prefere sobras mais "quadradas" e úteis, e não faixas finas: na escolha, conta a área e também o menor lado.
- Limite de segurança de 20 sobras por chapa, para o cálculo não travar.
- DXF (camada 13_SOBRA), etiquetas, estoque e .TAP já trabalham com uma lista de sobras, então passam a receber todas sem outra mudança.

## Detalhes técnicos
- `src/lib/cnc/offcuts.ts`: `detectOffcuts` vira um laço guloso. A cada passo: `freeRects` com obstáculos = peças (folga 2×gap) + sobras já escolhidas (folga gap), escolhe o melhor candidato válido (pontuação área × fator de proporção) e adiciona aos obstáculos. Chaves `sheet:x:y` continuam iguais.
- `freeRects` passa a receber a lista de obstáculos com a folga de cada um.
- Testes em `src/lib/cnc/offcuts.test.ts`: chapa com peça no meio gera ≥2 sobras sem sobreposição e com GAP entre elas; nada abaixo da área mínima; chapa vazia continua com 1 sobra.
