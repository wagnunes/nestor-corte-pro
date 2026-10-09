# Tema escuro para CNC .TAP

## Objetivo
Fazer a tela **CNC .TAP** acompanhar corretamente o tema escuro do sistema, mantendo a visualização técnica legível e sem alterar configurações, simulação ou arquivos exportados.

## Alterações
- Remover o bloqueio visual que hoje força `.cnc-page` a usar exclusivamente a paleta clara e `color-scheme: light`.
- Criar a variação escura específica da CNC .TAP com tokens semânticos para fundo, cartões, painéis laterais, bordas, campos e estados interativos.
- Aplicar o tema às duas guias da tela: **Simulação e exportação** e **Configurações CNC / Pós-processador**.
- Ajustar o contraste da chapa, peças, trajetórias, furos, deslocamentos, medições, avisos, validações e selo da máquina, preservando as cores funcionais existentes.
- Manter o tema claro atual sem alterações visuais relevantes e continuar usando o botão global de alternância de tema.

## Verificação
- Conferir as duas guias em tema claro e escuro, incluindo campos, cartões, colunas laterais, controles e tela de simulação.
- Validar que textos e trajetórias permaneçam legíveis e que não surjam sobreposições ou rolagem horizontal.
- Executar os testes relacionados à simulação CNC e confirmar a compilação automática.

## Detalhes técnicos
A correção ficará concentrada nos tokens de `.cnc-page` em `src/styles.css`, adicionando uma variante `.dark .cnc-page`. A geometria SVG continuará usando tokens semânticos, sem modificar cálculos, coordenadas, animação, pós-processadores ou geração de `.TAP`.
