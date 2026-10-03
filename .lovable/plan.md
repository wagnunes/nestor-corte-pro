# Prévia animada da sequência de usinagem CNC

## Resultado esperado
Na tela **CNC .TAP**, antes de baixar o arquivo, a chapa mostrará a ordem real de execução com distinção clara entre **cortes**, **furos** e **deslocamentos sem corte**. Será possível reproduzir, pausar e percorrer a sequência para conferir cada operação.

## O que será feito
1. **Evoluir a prévia existente**, sem criar uma segunda simulação: manter os controles atuais de reprodução, velocidade, avanço por movimento e linha do tempo. Aplicar cores e traços diferentes para corte, furação e deslocamento em vazio, tanto no percurso quanto na posição animada da ferramenta; indicar furos verticais no ponto correto mesmo quando não há deslocamento X/Y.
2. **Facilitar a conferência da ordem**: mostrar a operação ativa, sua peça, ferramenta e posição na sequência; incluir uma lista compacta e numerada das operações na ordem do arquivo, com seleção para saltar ao início de cada uma. A lista acompanha a reprodução e a busca na linha do tempo, sem alterar a medição, o zoom nem a visualização das duas passadas das peças pequenas.
3. **Preservar a saída CNC**: usar os movimentos já produzidos junto com o arquivo .TAP para que a prévia siga a mesma ordem e geometria. A animação é somente visual; não modifica nesting, operações, pós-processador, validação nem G-code exportado. Manter a exportação bloqueada quando a validação já apontar erro e não apresentar uma prévia inválida como pronta para corte.
4. **Verificar**: acrescentar testes para classificar movimentos (incluindo furo vertical e interpolado), para a ordenação/navegação das operações e para a correspondência com os movimentos gerados. Conferir a leitura visual e os controles em tamanhos de tela distintos e respeitar a preferência de movimento reduzido.

## Detalhes técnicos
- A tela já usa `ToolpathSimulation` com `result.moves` vindo de `generateTap`, que emite o .TAP e os movimentos na mesma execução; não interpretar um DXF ou reordenar operações para a prévia.
- Classificar a prévia pelos campos `g`, `kind`, `operationId` e `pass` de `CncMove`; usar os tokens existentes de corte/furo/aviso. Para deslocamentos Z sem movimento XY, representar o evento no ponto da chapa sem inventar uma linha horizontal.
- Derivar a navegação sequencial dos movimentos efetivamente emitidos (não apenas da lista abstrata de operações); reiniciar reprodução e foco ao trocar de chapa ou parâmetros CNC.
- Duração de rápidos é ilustrativa, pois a velocidade real da máquina não consta do arquivo; manter essa distinção clara sem prometer tempo exato.
