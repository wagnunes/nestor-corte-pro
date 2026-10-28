# Duplicar operação no editor de peças

## O que muda
- Cada operação da lista ganha um botão **"duplicar"**, ao lado de "excluir".
- Ao clicar, abre um pequeno quadro com **deslocamento X e Y (mm)** (padrão 0 / 0) e **quantidade de cópias** (padrão 1).
- Confirmando, as cópias são criadas na mesma peça, com o mesmo tipo, face, diâmetro, profundidade, largura/altura e caminho, deslocadas pelo valor informado (cópia N = original + N × deslocamento).
- A nova cópia fica destacada no desenho; aviso "Operação duplicada".
- Se alguma cópia sair dos limites da peça, mostra aviso e não cria (nunca inventa posição).

## Detalhes técnicos
- `src/components/cnc/PieceEditor.tsx`: na lista de operações, estado `duplicating` (id da operação + dx, dy, count); clonar com novo `id` (`crypto.randomUUID()`), deslocar `x`, `y` e pontos de `path`/`points` quando existirem; marcar `metadata.duplicatedFrom`.
- Reaproveitar o callback já existente `onAddMany(ops, "piece")` para gravar só na peça atual (sem novo fluxo de persistência).
- Nova função pura `duplicateOperation(op, dx, dy, count, piece)` em `src/lib/cnc/operation-duplicate.ts`, com teste `operation-duplicate.test.ts` (ids únicos, deslocamento correto, rejeição fora da peça).
