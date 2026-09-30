# Visualizar as duas passadas das peças pequenas no CNC

## Resultado esperado
- Na tela CNC .TAP, permitir selecionar uma peça pequena e acompanhar separadamente a primeira passada (deixa película) e a segunda (corte total), antes de exportar.
- Mostrar no visor a trajetória da passada em andamento, o número da passada e seu Z em milímetros; usar cores/legenda distintas para trajetórias concluídas e pendentes, mesmo quando percorrem o mesmo contorno.
- Manter reprodução, pausa, avanço, barra de tempo e enquadramento existentes, com acesso rápido ao começo de cada passada da peça selecionada. Outras operações e peças continuam visíveis na simulação geral.

## Detalhes técnicos
- Usar as operações ordenadas e os movimentos já produzidos pelo gerador .TAP; associar a cada movimento somente metadados de visualização (operação/peça/passada), sem escrever esses metadados no G-code e sem mudar percurso, profundidades, ordem ou validação.
- Na simulação, identificar duas passadas apenas quando `OUTER_CUT` tem dois níveis explícitos válidos; distinguir peças repetidas por instância/operação, não apenas pelo código.
- Destacar o contorno e a passada ativa, exibir a profundidade de cada etapa e oferecer seleção/atalho para ir ao início da 1ª ou da 2ª passada. Tratar rampa e movimentos rápidos conforme os movimentos reais, sem inferir a etapa só pelo Z.
- Cobrir com testes a correspondência entre movimentos, operação e passada, a navegação entre as etapas e o caso sem peças pequenas. Conferir que o texto .TAP gerado permanece idêntico e que a prévia funciona em larguras de computador e celular.
