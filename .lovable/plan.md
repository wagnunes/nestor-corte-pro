# Ponto zero orientando o Nesting real

## Resultado esperado
- A primeira foto é a referência para **inferior esquerdo**: o conjunto de peças ocupa a parte de baixo da chapa.
- A segunda foto é a referência para **superior direito**: o mesmo conjunto ocupa a parte de cima e à direita, girado fisicamente em 180°, inclusive furos, recortes e inscrições nas peças. Não será apenas uma rotação da imagem.
- Os outros dois cantos também passam a orientar o encaixe para perto do ponto zero escolhido. A configuração continua valendo para todas as chapas do projeto, inclusive sobras.

## Implementação
1. Fazer a otimização gerar o encaixe e posicionar as peças com preferência pelo canto configurado. Para superior direito, aplicar ao plano real a rotação de 180° demonstrada na foto, preservando margem, GAP, dimensão da chapa e sentido longitudinal do veio. Para os cantos restantes, ancorar as posições sem espelhar a geometria das peças.
2. Manter as coordenadas internas físicas da chapa em milímetros e atualizar as rotações das peças no resultado salvo, para que furos, canais, recortes e contornos acompanhem cada peça. Não girar apenas o visor; respeitar operações e restrições de rotação do projeto.
3. Ao mudar o ponto zero no Nesting ou aplicar um perfil de máquina com outro canto, exigir novo processamento antes de exportar. Depois de reprocessar, o visor deve mostrar o novo plano; arrastar e selecionar peças continuam operando nas coordenadas reais da chapa.
4. Conferir o resultado físico em Plano/DXF e no .TAP. O DXF mantém sua convenção de coordenadas inferior esquerda, mas passa a representar o **novo posicionamento real**; o .TAP usa o mesmo posicionamento e converte as coordenadas para o zero da máquina uma única vez. A prévia CNC continua refletindo os movimentos do arquivo.
5. Adicionar testes para os quatro cantos, com ênfase no par das fotos: encaixe no canto correto, rotações/operações coerentes, margem/GAP/veio preservados, correspondência entre visor, DXF e .TAP, e regressão de planos antigos sem configuração (inferior esquerdo).

## Detalhe técnico
O modelo e os exportadores compartilham `NestedSheet.items`; hoje o seletor de ponto zero altera leituras/eixos do visor e coordenadas de emissão do .TAP, mas o empacotador ainda cria posições a partir da origem interna inferior esquerda. A mudança deve atuar no resultado do empacotamento, antes de salvar/exportar, sem aplicar uma segunda rotação visual ou duplicar a conversão no G-code.