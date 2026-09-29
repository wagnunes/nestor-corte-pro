# Corrigir movimentação de peças e "Mover para outra chapa" no Nesting

## Problemas encontrados

1. **Mover para outra chapa mostra erro mesmo quando funciona.** A resposta (sucesso ou motivo do erro) é lida antes da atualização do plano acontecer, então a tela recebe "Peça não encontrada no plano de corte." e não troca para a chapa de destino, embora a peça possa ter sido movida.
2. **Arrastar peça marca "Posição inválida" indevidamente.** O mesmo problema de leitura faz o primeiro movimento parecer rejeitado; a partir daí o aviso vermelho fica preso até soltar a peça.
3. **Desfazer fica inutilizável após arrastar.** Cada pequeno movimento do mouse grava um passo de desfazer; um arraste vira dezenas de passos.
4. **Arraste para bruscamente.** Se o mouse passa por uma posição com colisão, a peça congela em vez de parar encostada na última posição válida; sair do visualizador também cancela o arraste.
5. **Limites usam a chapa padrão das configurações**, e não as medidas reais da chapa em que a peça está (relevante em planos migrados/importados com outra orientação ou tamanho).

## Correções

- Validar a movimentação (dentro/colisão/espessura/material/espaço livre) **antes** de atualizar o plano, retornando o resultado real; só então aplicar a mudança.
- Mover para outra chapa: mensagem correta de sucesso/erro, troca automática para a chapa de destino, estatísticas das duas chapas atualizadas; busca de espaço livre usando as medidas reais da chapa de destino.
- Arraste: um único passo de desfazer por arraste (gravado ao iniciar), peça fica na última posição válida quando encontra colisão, aviso vermelho só enquanto a posição apontada for inválida, captura do ponteiro mantida ao sair da área.
- Com colisão desligada, manter o comportamento atual (movimento livre dentro da chapa, sobreposições em vermelho).

## Validação

- Testes automáticos: mover dentro da chapa, bloqueio por colisão, mover para outra chapa (sucesso, material/espessura incompatível, sem espaço), desfazer após arraste.
- Conferência na tela com o arquivo TANIA: arrastar peças, desfazer, mover para outra chapa do mesmo material.

## Detalhes técnicos

- `src/lib/cnc/store.tsx`: `movePlaced`/`movePlacedToSheet` passam a calcular o resultado sobre um snapshot do estado atual (ref) e depois chamam `setState`; nova ação `beginDrag()` para `pushUndo` único; `movePlaced` recebe opção `recordUndo=false` durante o arraste; `canPlaceAt`/`findFreeSpot` recebem `{...settings.sheet, width: sh.width, height: sh.height}`.
- `src/components/cnc/NestingCanvas.tsx`: chama `onDragStart` no pointerdown da peça, atualiza `ok` a cada movimento (não só para falso), remove cancelamento em `onPointerLeave` quando a peça está capturada.
- `src/routes/nesting.tsx`: liga `onDragStart` e usa o retorno real de `movePlacedToSheet`.
