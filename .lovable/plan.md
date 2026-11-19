# Layout das chapas seguindo o ponto zero escolhido em Gerar Nest

## Situação atual (conferida)
- Em Gerar Nest já existe o seletor "Ponto zero da chapa" (inferior/superior, esquerdo/direito). Ao trocar, o encaixe é recalculado e a tela de nesting já mostra o marcador do zero e as setas X/Y no canto certo.
- A tela **Plano de Corte** (desenho da chapa, impressão e download) ignora essa escolha: o marcador de eixos fica sempre no canto inferior esquerdo e não há coordenadas das peças relativas ao zero.

## O que será feito
1. **Plano de Corte acompanha o ponto zero**
   - Marcador de zero (círculo) e setas X+/Y+ desenhados no canto escolhido, apontando para dentro da chapa.
   - Legenda no desenho: "Ponto zero: Superior direito" (etc.).
2. **Coordenada exata de cada peça**
   - Cada peça mostra X/Y (mm) do seu canto mais próximo do zero, medido a partir do canto escolhido. Ex.: com zero no superior direito, uma peça encostada no canto superior direito mostra X 0 / Y 0 (mais margem).
   - Mesma coordenada na lista lateral de peças da chapa e no plano impresso/baixado.
3. **Atualização automática**: trocar o ponto zero em Gerar Nest atualiza imediatamente o Plano de Corte (desenho, lista, impressão), sem nova ação do operador.
4. Peças, encaixe, DXF, .TAP, F4G e etiquetas não mudam — só a apresentação do layout.

## Detalhes técnicos
- `src/lib/cnc/plan-sheet.ts`: `sheetPlanSvg`/`planHtml` leem `project.settings.cnc?.sheetOrigin ?? "bl"`; posição do marcador/eixos (hoje fixa em `originX/originY` ~linha 385) passa a depender do canto; coordenada da peça via `transformForOrigin` sobre o canto do retângulo mais próximo do zero (modelo interno continua inferior-esquerdo, conforme src/lib/cnc/AGENTS.md).
- `src/routes/_authenticated/plano-corte.tsx`: `useMemo` do SVG passa a depender do ponto zero; lista lateral exibe X/Y convertidos.
- Função pura `pieceOriginCoordinate(placement, sheet, origin)` em `coordinates.ts` com testes Vitest para os 4 cantos (ex.: chapa 2740×1840, peça 500×300 em x=100,y=200 → bl (100,200); tr (2140,1340); br (2140,200); tl (100,1340)).
- Verificação: testes, build da prévia; visual do Plano de Corte não pode ser aberto por mim (login externo) — conferência final com você.
