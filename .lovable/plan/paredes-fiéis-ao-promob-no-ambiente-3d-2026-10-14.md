# Paredes fiéis ao Promob no Ambiente 3D

## O que o arquivo mostra
Em CLOSET_JOIVILE_CAPELINI.promob, todas as paredes do cômodo são **um único objeto PAREDE**. O formato real dele não está nas medidas gerais: está no **contorno da planta**, uma linha fechada com 14 pontos, e cada trecho de parede tem 150 mm de espessura. O pé-direito é de 2657 mm.

Hoje o sistema usa só as medidas gerais (3810 × 5532 × 2657 mm). Por isso aparece um bloco cinza maciço, e não as paredes finas. O último ajuste esconderia esse bloco, mas o resultado seria o cômodo **sem nenhuma parede**.

Conferência: o contorno lido bate exatamente com as medidas gerais e com as 14 faces laterais do arquivo (por exemplo, os trechos de 3810, 3510, 2970 e 2892,857 mm). Ou seja, os pontos do arquivo bastam para desenhar as paredes exatamente como no Promob.

## O que vai mudar
1. As paredes passam a ser desenhadas pelo contorno do arquivo e sobem do chão até o pé-direito informado. O resultado é o mesmo "U/L" da sua imagem, com aberturas e espessuras reais.
2. Nada é inventado nem redimensionado. Se uma parede não tiver contorno no arquivo, ela não aparece.
3. Visual igual ao Promob: laterais brancas, topo mais claro e bordas escuras marcando cada aresta.
4. Piso e teto continuam ocultos. Paredes continuam fora da lista de peças, das etiquetas, do nesting, do DXF e do .TAP, e não podem ser selecionadas com clique.
5. O botão "Ocultar paredes" continua funcionando, inclusive no link do montador. Links criados a partir de agora já levam as paredes no formato correto.
6. A regra provisória do último ajuste (descartar caixas com mais de 60 cm) será removida, porque deixa de ser necessária.

## Detalhes técnicos
- `promob-3d.ts`: para cada nó `PAREDE` sem painel, ler `REGIONS/REGIONINVISIBLE[ID=PAREDE_FACE_SUPERIOR_MOVIMENTACAO]` (normal +Z). Pontos no mundo = `PONTOBASE` + `POINT` (a ausência de X/Y vale 0). Altura: de `LIMITS/MIN/Z` (padrão 0) até `LIMITS/MAX/Z`. Se essa região não existir, usar a região `*_FACE_INFERIOR_*` espelhando X (normal C=-1). Sem nenhuma das duas, a parede não é criada.
- Novo campo opcional `prism?: { outline: [x,y][]; z0; z1 }` em `Promob3DPart` (só em paredes). Os `vertices` continuam sendo a caixa de limites, usada para enquadramento e para o centro da cena.
- Triangulação por ear-clipping, em função pura nova `triangulatePolygon` (sem dependência nova), com normalização do sentido do polígono. Topo e base triangulados; uma face lateral por segmento, com a normal para fora.
- `Ambiente3DViewer.tsx`: quando `part.prism` existir, gerar os triângulos do prisma no lugar dos 6 lados da caixa. Laterais com `part.color`, topo com `edgeColor` e linhas de aresta escuras em cada segmento do contorno (base e topo) e nos cantos verticais. As paredes ficam fora do desenho de seleção por clique.
- `shared-scene.ts` / `scene-appearance.ts`: manter o campo `prism` ao salvar e ler cenas compartilhadas. Paredes continuam sem material do catálogo.
- Testes em `promob-3d.test.ts`: o trecho XML real da PAREDE deste arquivo gera um contorno de 14 pontos com limites (-725.52, -1227.478) a (3084.48, 4305.379) e altura de 2657 mm. A triangulação cobre a área do polígono. Uma parede sem região não é criada.
- Remover o filtro de espessura de 600 mm adicionado no ajuste anterior. Manter o filtro `hasWallChild`.
- Atualizar `AGENTS.md`: paredes são prismas do contorno real do Promob, nunca a caixa de limites.
