# Ajustar o link HTTPS do Ambiente 3D para celular

## Objetivo
Deixar a página pública de montagem confortável em celulares, mantendo o ambiente 3D visível e os controles acessíveis em telas pequenas, inclusive durante a leitura do QR Code.

## Ajustes previstos
- Reorganizar cabeçalho, visualização, informações da peça e ações para retrato e paisagem, respeitando as áreas seguras do celular e sem cortes ou sobreposição.
- Fazer o visor 3D recalcular o enquadramento conforme o tamanho e a orientação da tela, preservando a peça selecionada.
- Adicionar zoom por pinça com dois dedos e limitar a aproximação e o afastamento para impedir que o modelo desapareça ou atravesse a câmera.
- Manter a rotação com um dedo, permitir deslocamento com dois dedos e normalizar o zoom por roda/trackpad no computador.
- Melhorar os alvos de toque e incluir controles visíveis de aproximar, afastar e reenquadrar, úteis quando o gesto não for conveniente.
- Transformar a câmera do QR Code em uma camada móvel adequada ao celular, com vídeo dimensionado, fechamento acessível e retorno automático ao 3D após localizar a peça.
- Garantir que mensagens, dados da peça, controle de vista explodida e botão de escanear continuem acessíveis sem ocupar indevidamente o visor.

## Validação
- Conferir o link público em celular estreito, celular alto e modo paisagem.
- Testar rotação, pinça, deslocamento, reenquadramento, seleção da peça e abertura/fechamento da câmera.
- Verificar que o ambiente permanece utilizável após mudança de orientação e que a página não rola por trás do visor durante os gestos.
- Confirmar a compilação e os erros do navegador antes de concluir.

## Detalhes técnicos
A página já usa altura dinâmica e bloqueia o gesto padrão dentro do visor, mas o visualizador hoje trata apenas um ponteiro, não possui pinça nem limites de zoom. O ajuste será concentrado na página pública de montagem, no visor WebGL compartilhado e no leitor de QR, sem alterar a cena salva, as etiquetas ou a identificação das peças.
