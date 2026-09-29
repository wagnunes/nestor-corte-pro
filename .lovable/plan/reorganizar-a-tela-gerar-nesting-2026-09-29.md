# Reorganizar a tela Gerar Nesting

## Resultado esperado
- Organizar a área de trabalho em três colunas: informações das chapas à esquerda, visualização da chapa ao centro e configurações à direita, seguindo a imagem anexada como referência de disposição, sem incorporá-la à tela.
- Manter a chapa central em posição vertical, como na imagem: X corresponde à largura menor e Y à altura maior. Preservar as dimensões e coordenadas reais do projeto, sem girar peças nem alterar o resultado do nesting.
- Deixar a tela de trabalho fixa na altura disponível abaixo da navegação. Listas e opções extensas rolam dentro de suas próprias colunas; a roda sobre a chapa aplica zoom somente à visualização, sem rolar a página. Preservar o arraste da chapa e das peças.

## Organização da tela
1. **Esquerda — chapas:** lista para alternar entre chapas, identificação/material/espessura/dimensões, indicadores de aproveitamento e quantidade, resumo do plano e dados da peça selecionada com suas ações de edição.
2. **Centro — chapa:** dar à visualização toda a altura útil e centralizar a chapa automaticamente ao abrir, trocar de chapa, redimensionar a janela ou usar “Ajustar”. Manter zoom, coordenadas, indicadores de colisão, legenda e controles acessíveis sem reduzir excessivamente a área desenhada.
3. **Direita — configurações:** reunir controles do nesting e da edição (gerar/reprocessar, colisão, uso de sobras) e o cadastro/consulta de sobras já existentes. Manter desfazer/refazer e avisos importantes visíveis em posição apropriada, sem esconder controles.
4. Em telas estreitas, oferecer uma disposição adaptada sem colunas comprimidas nem conteúdo inacessível; o painel da chapa continua utilizável e a rolagem da página fica disponível quando não couber tudo.

## Detalhes técnicos
- Refatorar apenas a apresentação da rota de nesting e os componentes de visualização/estoque envolvidos; não modificar cálculo de nesting, persistência, exportação ou orientação física dos dados.
- Calcular o encaixe da chapa com base nas dimensões efetivas da área central, com observação de redimensionamento. Vincular zoom da roda a um listener não passivo, normalizar a intensidade da roda e manter o ponto sob o cursor estável; botões de zoom usam o centro da área visível.
- Conservar as validações de margem/GAP, seleção, arraste, rotação, movimentação entre chapas e gerenciamento das sobras.
- Verificar visualmente desktop e celular, troca de chapas, ajuste, zoom, rolagem independente dos painéis e ausência de sobreposição; conferir o resultado da compilação.
