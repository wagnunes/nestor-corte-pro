# Importar peças de arquivos DXF (com arcos) e gerar o DXF fiel

## O que o arquivo contém
- `Cores_Branco_Tx_15mm_Corte_1.dxf`: DXF mínimo (só seção ENTITIES + tabela de camadas), uma peça.
- Uma POLYLINE fechada na camada `PECAS`, 4 vértices, espessura 15 mm (código 39), Z 15,25.
- Dois vértices têm "bulge" (código 42 = -0,22 e -0,54): os lados que saem deles são **arcos**, não retas. Hoje o leitor de DXF do app ignora esse código e desenharia retas — a peça sairia errada.
- Contorno ocupa X 15–891,7 e Y 15–1459,6 (já deslocado 15 mm da origem). Material e espessura vêm do nome do arquivo: "Branco Tx", 15 mm.

## O que será feito
1. **Leitor de DXF completo para contornos**: ler POLYLINE/LWPOLYLINE com bulge (convertendo em arcos reais, sentido horário/anti-horário pelo sinal), LINE, ARC e CIRCLE; juntar linhas soltas em contornos fechados (tolerância 0,01 mm); aceitar arquivos sem HEADER.
2. **Parâmetros de importação** (painel em Importar → "DXF de peças"):
   - Camada do contorno externo (padrão: `PECAS`, também aceita `0`/`01_CORTE`); camadas de furos/recortes mapeáveis.
   - Espessura: código 39 do arquivo → nome do arquivo ("15mm") → campo manual; aviso quando divergirem.
   - Material: extraído do nome do arquivo (texto antes da espessura, sem "Cores_"/"Corte_N") ou manual.
   - Precisão do arco: passo máximo de discretização (padrão 0,5 mm) para o contorno salvo.
   - Normalizar origem: mover o canto inferior esquerdo da peça para 0,0 (padrão ligado).
   - Sentido/fechamento automático e alerta para contornos abertos ou que se cruzam.
3. **Peça gerada**: uma peça por contorno fechado, largura/altura pelo envelope, `contour` com a forma real; furos/recortes internos viram operações conforme a regra existente (Ø>35 = recorte).
4. **DXF de saída fiel**: o exportador R12 já usa o contorno da peça; garantir que os arcos saiam suaves e na mesma posição/rotação do Nesting.
5. **Testes** com este arquivo como fixture: 1 peça, 876,7 × 1444,6 mm, 15 mm, Branco Tx, contorno com arcos nas duas arestas corretas; reexportação comparada ao original.

## Detalhes técnicos
- Novo `src/lib/cnc/dxf-import.ts` (bulge → arco: ângulo = 4·atan(bulge), centro pela corda) reutilizando `parseDxf` estendido com código 42 por vértice.
- O .TAP continua vindo do nesting; arcos discretizados no contorno seguem o mesmo caminho do DXF/CNC já usado para contornos importados.

## Dúvida para confirmar depois
- Os outros arquivos do lote podem ter furos em outras camadas; se tiver, envie um exemplo para mapear as camadas.
