# Alinhar percurso e peças na simulação CNC

## Resultado esperado
- Na tela CNC .TAP, as linhas de corte, furos, deslocamentos e a posição da fresa coincidem com as peças desenhadas na chapa, inclusive ao escolher qualquer um dos quatro pontos zero.
- Os valores X/Y exibidos continuam sendo os do arquivo de máquina; medição, seleção de peça, zoom e navegação pelas passadas continuam funcionando.
- O arquivo exportado e suas operações permanecem inalterados.

## Correção
1. Converter apenas as coordenadas dos movimentos emitidos do referencial do ponto zero escolhido para o referencial físico da chapa usado no desenho. Aplicar essa conversão a todos os elementos visuais derivados dos movimentos, inclusive arcos, furos, deslocamentos, marcas de corte e posição da ferramenta; não converter novamente contornos e operações que já estão no referencial físico.
2. Manter as leituras numéricas no referencial do .TAP, separadas das coordenadas usadas para desenhar. A medição permanece em milímetros físicos da chapa.
3. Acrescentar testes de alinhamento para os quatro cantos, incluindo arco, deslocamento e furo, e conferir a simulação em tela com dados representativos antes de concluir.

## Detalhes técnicos
- `generateTap` grava `SheetTapResult.moves` com X/Y já transformados para `CncSettings.sheetOrigin`, enquanto `sheet.items` e `result.ops` conservam coordenadas físicas com origem inferior esquerda. A função `transformForOrigin` é involutiva para cada canto e pode trazer os movimentos de volta somente na camada de apresentação.
- A simulação deverá receber o ponto zero usado na geração do resultado, evitando que mudanças posteriores na configuração façam uma prévia antiga parecer válida. Não alterar gerador, pós-processador nem texto do G-code.