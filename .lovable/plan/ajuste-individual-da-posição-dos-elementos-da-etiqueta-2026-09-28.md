# Ajuste individual da posição dos elementos da etiqueta

## Resultado esperado
Na Configuração da Etiqueta, cada linha de texto e cada elemento gráfico poderá ser deslocado horizontalmente e verticalmente, com a prévia refletindo imediatamente a posição final de impressão. A posição atual continuará sendo o padrão quando não houver ajustes.

## Implementação
1. Adicionar uma seção compacta de **Posição dos elementos** com valores X e Y em milímetros, relativos à posição original, para Cliente, identificação da chapa/instância, Projeto, Módulo, Peça, Dimensões, Material, Fitas, Empresa, Croqui, Logo e Código de barras. Permitir valores positivos e negativos e oferecer restauração individual e geral.
2. Aplicar cada deslocamento somente ao elemento escolhido no SVG da etiqueta, sem deslocar automaticamente as demais linhas; preservar dimensões, conteúdo e posição padrão atual. Usar a mesma configuração no SVG de prévia, no HTML baixado e na impressão/PDF.
3. Manter os controles utilizáveis em telas estreitas e testar deslocamentos em X/Y, restauração e igualdade entre prévia e impressão, inclusive com campos ocultos e tamanhos de etiqueta diferentes.

## Detalhes técnicos
- Estender `LabelOptions` com um mapa tipado de deslocamentos por elemento; converter milímetros para as unidades do SVG conforme a largura configurada.
- Agrupar cada trecho desenhado em `<g transform="translate(...)">` para mover textos, croqui, logo e barras sem alterar o cálculo original de posições; separar chapa e instância se necessário para controlar cada texto de forma independente.
- Preservar a transformação própria de textos verticais e os elementos internos do croqui dentro de seu grupo.
- Cobrir o comportamento com testes de `labelSvg` e `labelsHtml` e validar a prévia em desktop e celular.
