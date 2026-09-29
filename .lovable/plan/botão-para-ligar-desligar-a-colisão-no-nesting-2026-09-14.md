# Botão para ligar/desligar a colisão no Nesting

## O que muda

Na aba **Nesting**, ao lado dos botões de desfazer/refazer, entra um botão de alternância:

- **Colisão ativa** (padrão): comportamento atual — uma peça não pode ser solta sobre outra nem fora da chapa.
- **Colisão desligada**: a peça pode ser arrastada livremente e encostada/sobreposta a outras, permitindo reencaixe manual fino.

Detalhes de uso:

- O estado do botão aparece com destaque visual (ativo/desligado) e um aviso curto na tela enquanto a colisão estiver desligada, lembrando que sobreposições são permitidas.
- Mesmo com a colisão desligada, a peça continua limitada à área da chapa, para não sair do plano de corte.
- Peças sobrepostas ficam marcadas visualmente no visualizador (contorno de alerta), para não passar despercebido antes de exportar.

## Detalhes técnicos

- `src/lib/cnc/store.tsx`: `movePlaced(instanceId, x, y, ignoreCollision?)` — quando `ignoreCollision` é verdadeiro, pula `canPlaceAt` e aplica apenas o clamp aos limites da chapa. Mantém `pushUndo` e `nestingStale`.
- `src/routes/nesting.tsx`: estado local `collisionOn` (padrão `true`), botão de toggle no `PageHeader`, faixa de aviso quando desligado, e `onMove` passando `!collisionOn`.
- `src/components/cnc/NestingCanvas.tsx`: detecção de sobreposição entre itens da chapa para desenhar contorno de alerta nas peças afetadas.
