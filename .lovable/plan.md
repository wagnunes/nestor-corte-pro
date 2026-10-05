# Corrigir o Nesting que fica sempre desatualizado

## Causa encontrada
- Qualquer alteração nas configurações do projeto marca o Nesting como desatualizado, mesmo quando nada que afeta o encaixe mudou (ou quando nada mudou).
- Ao abrir a tela CNC, a máquina salva é restaurada automaticamente e grava suas configurações no projeto. Isso dispara a marcação de "desatualizado" toda vez, sem o usuário mexer em nada.
- O mesmo acontece ao alterar itens que não mexem no plano: pós-processador, ferramentas, nome do autor, marcação de caneta, qualidade do nesting, relatórios.

## O que será feito
1. Marcar o Nesting como desatualizado só quando mudar algo que realmente altera o plano: chapa (medidas), margem, GAP, regras de veio/rotação ou outros parâmetros de encaixe — e o ponto zero, que já reprocessa sozinho quando o plano está em dia.
2. Configurações CNC (máquina, ferramentas, pós, coordenadas), caneta, relatórios e qualidade do nesting deixam de invalidar o plano. O .TAP continua sendo gerado na hora da exportação com as configurações atuais.
3. Se a configuração aplicada for idêntica à atual (caso da restauração da máquina), nada é alterado.
4. Mudanças em peças, exclusão de peça da chapa e importações continuam exigindo reprocessamento, como hoje.

## Detalhes técnicos
- Em `setProject` (`src/lib/cnc/store.tsx`), comparar apenas um subconjunto de `project.settings` relevante ao nesting (sheet, margin, gap, grain/rotation e demais chaves lidas por `runNesting`), excluindo `cnc`, `penMarking`, `nestingQuality` e campos de relatório; manter a lógica atual de reprocessar quando só `sheetOrigin` muda.
- Retornar o estado sem alterações quando as configurações forem iguais (evita marcar "sujo").
- Teste unitário: aplicar perfil CNC/alterar ferramenta não muda `nestingStale`; alterar GAP ou chapa muda.
