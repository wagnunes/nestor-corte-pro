# Aumentar a caixa de medida do "Medir na chapa" (CNC.TAP)

## Situação atual
Na simulação do CNC.TAP (`src/components/cnc/ToolpathSimulation.tsx`), a caixinha que mostra a distância medida é desenhada com texto de ~14 px e borda de ~6 px de folga, tamanho fixo em tela (não cresce com o zoom). O usuário relata que ficou pequena demais para enxergar.

## O que mudar
Somente a caixa flutuante da medida sobre a chapa (o painel lateral com o valor completo em 3 casas decimais continua como está):

1. **Texto maior:** fonte da caixa sobe de 14 px para 20 px (fixa na tela, legível em qualquer zoom).
2. **Caixa maior:** folga interna da caixa proporcional ao novo texto (borda e cantos arredondados acompanham), com fundo opaco para cobrir as linhas de trás.
3. **Distância da linha:** a caixa se afasta um pouco mais da linha de medida (de 22 px para ~28 px) para não sobrepor as setas com o texto maior.

## O que não muda
- Comportamento de medição, encaixe nos cantos/linhas, travamento H/V, arrastar pontos A/B.
- Painel lateral, timeline, exportações e qualquer lógica de corte.
- Apenas o componente da simulação CNC.TAP é tocado (um arquivo).

## Verificação
- Testes existentes da tela continuam passando.
- Conferência visual com Playwright: medir entre duas peças com zoom e confirmar que a caixa está legível.
