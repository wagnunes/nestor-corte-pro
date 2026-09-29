# Comparação visual do recorte interno

## Objetivo
Mostrar no simulador, sobre a chapa, a diferença entre o contorno nominal do recorte interno e a trajetória efetivamente compensada.

## Alterações
- Transportar junto da operação CNC o contorno nominal já convertido para as coordenadas da chapa.
- Desenhar o contorno original tracejado e a trajetória compensada destacada, sem alterar o `.TAP`.
- Exibir uma cota entre os dois percursos com o valor configurado do offset, incluindo o padrão de 3 mm.
- Acrescentar uma legenda visual para distinguir contorno original, trajetória compensada e área usinada.
- Cobrir a comparação com teste automatizado e validar a tela do simulador.

## Detalhes técnicos
A sobreposição utilizará os dados produzidos pelo mesmo mapeador que gera a geometria real, evitando recalcular ou divergir da trajetória enviada à máquina. O offset continuará configurável; a cota mostrará o valor efetivamente aplicado.
