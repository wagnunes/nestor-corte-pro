# Visualizar todas as chapas do lote no Nesting

## Resultado esperado
- Mostrar todas as chapas do nesting simultaneamente no quadro central, em uma disposição lado a lado que se adapta ao espaço disponível, mantendo cada chapa vertical e identificada pelo seu nome, dimensões, quantidade de peças e aproveitamento.
- Ao abrir ou usar “Ajustar”, enquadrar o lote completo; manter zoom pela roda e pelos botões, além do arraste do quadro, sem alterar medidas físicas nem o nesting gerado.
- Selecionar e editar peças diretamente em qualquer chapa exibida. O painel esquerdo continua listando todas as chapas; clicar em uma delas a destaca e a centraliza no quadro, sem ocultar as demais.

## Implementação
1. Transformar o visualizador central em um único espaço de zoom e deslocamento contendo todas as chapas, com disposição calculada conforme quantidade e proporções, espaçamento visual e dimensões físicas preservadas dentro de cada chapa.
2. Associar cada peça exibida à sua chapa para converter corretamente o ponteiro em coordenadas locais ao selecionar, arrastar, validar colisões, mostrar operações e exibir posição. Atualizar o painel de peça selecionada e “Mover peça para outra chapa” para usar a chapa real da peça, mesmo quando a seleção vier de outra chapa.
3. Ajustar seleção, destaque e enquadramento ao trocar de chapa, redimensionar a janela ou reprocessar; preservar desfazer/refazer, rotação, exclusão, estoque e avisos. Manter as colunas laterais e a apresentação adaptada a telas estreitas.

## Verificação
- Conferir lotes com uma e várias chapas, inclusive de tamanhos diferentes; seleção e movimento em chapas distintas; troca de chapa de destino; zoom e Ajustar; tela larga e estreita.
- Verificar que as coordenadas continuam locais a cada chapa, que não há sobreposição visual entre chapas e que os resultados e arquivos de produção permanecem inalterados.
