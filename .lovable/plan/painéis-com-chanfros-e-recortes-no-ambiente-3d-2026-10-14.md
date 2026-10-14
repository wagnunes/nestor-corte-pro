# Painéis com chanfros e recortes no Ambiente 3D

## Situação atual
- Hoje, um painel só sai com o formato real quando a face de cima traz mais de 4 pontos e todos os lados são retos. É o caso das peças em L do closet.
- Não há nenhuma conferência dessa forma. Se o arquivo trouxer uma forma inválida, o 3D pode sair com buracos ou com faces cruzadas.
- O seu arquivo CLOSET só traz peças retangulares e em L. Ainda não temos um .promob com chanfro, curva ou furo vazado dentro da peça. Por isso, a forma como o Promob grava esses casos precisa ser confirmada num arquivo real.

## O que vai mudar
1. **Chanfros e cantos cortados:** os painéis com quinas cortadas aparecem com o corte, e não como retângulo.
2. **Recortes e curvas na borda:** os recortes em U e em degrau e as bordas curvas seguem o contorno do arquivo. Quando a curva vier marcada como arco, ela é desenhada suave, sem cantos.
3. **Recortes vazados dentro da peça** (por exemplo, a passagem de um cabo): quando o arquivo informar, aparecem como furo atravessando a espessura.
4. **Conferência da forma antes de desenhar.** A forma real só é usada quando passa nestes testes:
   - o contorno é fechado, tem área e não se cruza;
   - o contorno cabe nas medidas gerais da peça, com folga de 0,5 mm;
   - as faces de cima e de baixo têm a mesma forma, quando as duas vêm no arquivo;
   - os recortes vazados ficam dentro da peça e não se sobrepõem.
5. **Se a forma falhar na conferência:** a peça é desenhada como retângulo, como antes, e recebe o aviso "Contorno do Promob inválido" na peça selecionada. Nenhuma forma é inventada ou corrigida pelo sistema.
6. **Painel da peça selecionada:** passa a mostrar o formato (retangular, L, chanfro, recorte ou curva) e quantos recortes a peça tem.
7. **O que não muda:** o lote de corte, as etiquetas, o nesting, o DXF e o .TAP continuam como estão. Isso é só visual. Levar o contorno real para a produção seria outra etapa.
8. **Link do montador:** os links novos já levam essas formas. Os links antigos continuam como estão.

## Detalhes técnicos
- `promob-3d.ts`:
  - `panelOutline` passa a devolver `{ outer, holes, issues }`. O contorno externo vem da região `*_FACE_SUPERIOR_*`, ou da `*_FACE_INFERIOR_*` espelhada em X quando a normal C é menor que 0.
  - As regiões do tipo `REGIONSMASK` ou as regiões extras da face viram recortes vazados. A forma exata de leitura só será fechada depois de conferir um arquivo real.
  - Os arcos gravados como `BULGE` ou atributo de arco no `POINT` são convertidos com o `bulgeArcPoints` de `geometry.ts`. Sem essa marcação, o trecho fica reto.
  - O retângulo de 4 pontos continua no desenho rápido da caixa. Com 4 pontos ou mais e qualquer diferença do retângulo, a peça vai para `shape`, incluindo chanfros simples.
- Nova função pura `validatePanelShape(outer, holes, lo, hi)` em `promob-3d.ts`:
  - usa `hasSelfIntersection` e `calculateArea` de `geometry.ts`;
  - confere os limites com a tolerância de 0,5 mm;
  - confere os recortes com o Clipper: cada furo dentro do contorno externo e sem sobreposição entre furos;
  - compara as faces de cima e de baixo pela área e pela caixa envolvente.
  - Quando falha, a peça fica sem `shape` e recebe `shapeIssue` com a mensagem.
- `Promob3DPart.shape` ganha `holes` (local e mundo). A triangulação com furos usa ponte para os furos mais ear-clipping, sem dependência nova. As paredes laterais também são geradas para cada furo, com a normal para dentro.
- `Ambiente3DViewer.tsx`: usa o mesmo caminho de `shape`, com os lados dos furos na cor da borda. A seleção, o raio-X, o explodir e a escolha por clique continuam iguais.
- `ambiente-3d.tsx` e `montagem.$token.tsx`: mostram o formato, o número de recortes e o aviso `shapeIssue` na peça selecionada.
- Testes:
  - chanfro com 5 pontos;
  - L real do CLOSET;
  - contorno que se cruza, que é rejeitado;
  - contorno fora dos limites, que é rejeitado;
  - furo interno válido;
  - furo encostado na borda, que é rejeitado;
  - arco por bulge;
  - triangulação com furo que cobre a área exata.
- `AGENTS.md` (`src/lib/cnc`): substituir a regra de painéis com `shape` pela regra nova de conferência e de retorno ao retângulo.
- Pendência: conferir o formato real de chanfros, curvas e furos vazados com um .promob do cliente que tenha esses casos.
