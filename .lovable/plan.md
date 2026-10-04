# Análise: .TAP com ponto zero superior direito

## Resultado da verificação
Gerei arquivos de teste com uma chapa real (1840 × 2740) e um furo perto do canto superior direito, com o pós Raizen embutido e com o seu TURBO_DUO_DNA_ASPIRE.pp.

- **As coordenadas seguem a configuração.** O furo na posição física X1818 Y2708 sai como **X22 Y32** no arquivo com zero superior direito — exatamente a distância até esse canto. Com zero inferior esquerdo, continua X1818 Y2708.
- **Os dois pós** (Raizen e TURBO_DUO) saem com as coordenadas convertidas e com a linha `( PONTO ZERO: SUPERIOR DIREITO )` no cabeçalho.
- **Arcos:** espelhar os dois eixos mantém o sentido (G2 continua G2) e I/J são recalculados. Isso está correto e já tem teste.
- **Nesting:** ao reprocessar, as peças partem do canto superior direito e giram 180° quando a rotação é permitida. Somada à conversão do arquivo, cada peça mantém a mesma distância até o zero da máquina.
- **Simulação:** converte o percurso de volta apenas para desenhar; as leituras mostram os valores do arquivo.

## Problema encontrado
- **Os limites da chapa enviados ao pós (XMIN, XMAX, YMIN, YMAX)** são calculados no referencial inferior esquerdo, mesmo com zero superior direito. No teste, o corte está em X22 Y32, mas o pós receberia X ≈ 1818 e Y ≈ 2708. O TURBO_DUO e o Raizen não imprimem esses valores, então os arquivos de hoje estão corretos. Um .pp que use esses valores no cabeçalho (comum em pós do Aspire) receberia números errados.

## Ponto a confirmar na máquina (sem mudar código)
- A conversão considera que, no zero superior direito, o X+ da máquina aponta para a esquerda e o Y+ para baixo (para dentro da chapa), deixando todos os valores positivos. Se a sua máquina usa coordenadas negativas a partir desse canto, me avise e eu ajusto.

## Correção
1. Calcular os limites do pós a partir das coordenadas já convertidas (trocando mínimo/máximo quando um eixo é espelhado).
2. Criar um teste completo com zero superior direito: peça girada perto do canto, furo, corte externo e arco, conferindo os valores finais do arquivo, a linha do cabeçalho e os limites, no Raizen e num pós Vectric.
3. Manter o Raizen idêntico byte a byte com zero inferior esquerdo (testes existentes).

## Detalhes técnicos
- `cnc-exporter.ts`: `boundsOf(ordered, cnc, sheet, origin)` aplica `transformForOrigin` em cada ponto antes do mínimo/máximo.
- Novo teste em `tap-origin.test.ts` usando `exportSheetTap` com `sheetOrigin: "tr"`.
