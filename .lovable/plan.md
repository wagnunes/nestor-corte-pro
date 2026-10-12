# Corrigir o salvamento automático das sobras no "Exportar todas (ZIP)"

## Causa encontrada
A rotina que salva as sobras foi criada, mas o botão "Exportar todas (ZIP)" nunca chegou a chamá-la: a ligação entre o botão e a rotina não foi aplicada. Por isso o ZIP baixava e nada ia para o estoque.

Além disso, a rotina ficava em silêncio quando não havia nada a salvar, então não dava para saber o que aconteceu.

## O que será feito
- Ligar de fato o botão: depois de baixar o ZIP, salvar no estoque todas as sobras detectadas no nesting.
- Mostrar sempre um aviso claro:
  - "N sobra(s) salva(s) no estoque";
  - "Nenhuma sobra detectada neste nesting";
  - "Sobras deste nesting já foram salvas" (ao clicar de novo);
  - quantas foram ignoradas por falta de material ou espessura;
  - mensagem de erro se o salvamento falhar.
- Permitir salvar de novo se a tentativa anterior falhou.

## Detalhes técnicos
- Em `src/routes/_authenticated/cnc.tsx`, o `onClick` do botão passa a fazer `downloadBlob(z, "CHAPAS_TAP.zip"); await autoSaveOffcuts();`.
- `autoSaveOffcuts` ganha os toasts de "nenhuma", "já salvas" e "ignoradas"; `savedOffcutsFor` só é marcado após sucesso.
- Conferir via typecheck e verificar no código que o `onClick` chama a rotina.
