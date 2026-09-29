# Padronizar coordenadas das chapas

## Objetivo
Aplicar em todo o sistema a orientação da imagem de referência:

- origem `X0 Y0` no canto inferior esquerdo da chapa;
- `X+` para a direita e `X−` para a esquerda;
- `Y+` para cima e `Y−` para baixo;
- `Z+` acima da mesa/saindo da chapa e `Z−` em direção à usinagem.

A mesma convenção será usada nas telas, medições, DXF e arquivos CNC `.TAP`.

## Implementação

1. **Centralizar a convenção de coordenadas**
   - Criar funções compartilhadas para converter coordenadas reais da chapa em coordenadas de tela, sem alterar os valores físicos em milímetros.
   - Manter o modelo interno com origem inferior esquerda; a inversão de Y ocorrerá somente ao desenhar em SVG/canvas.
   - Registrar a convenção como regra técnica do projeto.

2. **Padronizar visualizadores de chapa**
   - Aplicar a conversão compartilhada ao nesting, plano de corte, visualizador DXF e simulador CNC.
   - Adicionar um indicador compacto dos eixos no canto inferior esquerdo, seguindo a referência: X horizontal, Y vertical e Z em perspectiva.
   - Exibir coordenadas do cursor, peças, medições e ferramenta conforme X/Y reais, sem usar coordenadas invertidas da tela.

3. **Garantir a mesma orientação nas exportações**
   - Confirmar e consolidar o DXF R12 com origem inferior esquerda, X para a direita e Y para cima.
   - Garantir que o `.TAP` receba exatamente as mesmas coordenadas X/Y produzidas pelo nesting.
   - Preservar no `.TAP` o padrão já adotado de Z zero na mesa: topo da chapa em Z igual à espessura e avanço de corte em direção a Z menor.
   - Não espelhar nem rotacionar silenciosamente a geometria durante a exportação.

4. **Cobrir rotações e edição manual**
   - Validar posições e operações de peças em 0°, 90°, 180° e 270° a partir da origem inferior esquerda.
   - Garantir que arrastar, medir e mover peças entre chapas continue salvando coordenadas físicas corretas.

5. **Validação técnica e visual**
   - Adicionar testes com pontos conhecidos nos quatro cantos e em peças rotacionadas.
   - Comparar coordenadas equivalentes entre nesting, DXF e `.TAP`.
   - Verificar no navegador nesting, plano de corte, DXF e simulador CNC em tela ampla e móvel, incluindo o indicador de eixos e as leituras X/Y/Z.

## Detalhes técnicos

O sistema já armazena posições da chapa em milímetros com origem inferior esquerda em pontos centrais do fluxo. A implementação não fará uma conversão destrutiva dos dados existentes; ela consolidará essa convenção em uma única camada de transformação visual e testará a equivalência das saídas. Isso evita espelhamento de peças, furos, rasgos e recortes e mantém compatibilidade com o pós-processador RAIZEN.
