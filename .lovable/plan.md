# Prévia visual dos percursos de pocket (Offset e Raster)

## O que muda
Na tela CNC, dentro da simulação, um novo painel **"Pockets"** lista cada pocket da chapa (peça, medida, ferramenta, profundidade). Ao escolher um:
- Mostra a peça com o contorno do pocket e, por cima, o percurso da fresa.
- Botão para alternar **Offset / Raster** só na prévia, comparando os dois lado a lado (sem mudar a configuração salva).
- Os passes são numerados e coloridos em sequência (do 1º ao último: claro → escuro), com uma animação "Reproduzir" que desenha o percurso na ordem real, e a largura da fresa sombreada para ver a área coberta.
- Indicação da profundidade: valor final em mm e as passadas em Z (ex.: 1ª a −6 mm, 2ª a −12 mm), com uma barrinha de corte lateral mostrando cada nível.
- Resumo por pocket: nº de anéis/passes, comprimento do percurso e tempo estimado de cada estratégia.

Nada muda no .TAP; a prévia usa a mesma rotina que gera o percurso real.

## Detalhes técnicos
- Novo `src/components/cnc/PocketPreview.tsx`: recebe as ops `POCKET` de `result.ops`, recalcula as duas estratégias com `offsetClearPaths`/`rectClearPaths` a partir da geometria nominal (guardar `nominalPaths` no POCKET em `operation-mapper.ts`), SVG com Y invertido só na tela, `requestAnimationFrame` para a animação.
- Níveis Z derivados das mesmas regras de passada do `tap-generator.ts` (exportar helper `depthLevels`).
- Integrado em `ToolpathSimulation.tsx` como aba/painel na coluna direita.
- Teste: helper de comprimento/contagem de passes e `depthLevels` com valores concretos.
