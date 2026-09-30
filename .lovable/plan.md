# Excluir a lista padrão de ferramentas VTDB embutida no sistema

## Objetivo
Remover do sistema a lista padrão de ferramentas que veio do FERRAMENTAS.vtdb (grupo RYZEN). Os projetos já salvos no banco continuam com as ferramentas que têm, e a importação de arquivo .vtdb do computador continua funcionando.

## Mudanças
- `src/lib/cnc/cnc/types.ts`: esvaziar `DEFAULT_CNC_SETTINGS.tools` (lista vazia) e remover o comentário que cita o FERRAMENTAS.vtdb. Os demais padrões (avanços, Z seguro, `toolFor`, modo Ø35 etc.) permanecem.
- `src/routes/_authenticated/cnc.tsx`: remover o botão "Carregar ferramentas do FERRAMENTAS.vtdb" (ele só recarregava a lista padrão, que deixará de existir). Manter o botão "Carregar .vtdb do computador", a tabela de ferramentas editável e os seletores por camada.
- `src/lib/cnc/cnc/tap.test.ts`: os testes de associação automática de broca por camada usam a lista padrão; passar a declarar as ferramentas necessárias dentro do próprio teste, sem depender da lista embutida.

## Efeito para o operador
- Projeto novo sem ferramentas salvas: a tabela começa vazia e os seletores avisam "Sem broca Ø X no banco" até o operador importar um .vtdb ou cadastrar ferramentas manualmente.
- Projetos já salvos: nada muda — as ferramentas gravadas neles continuam carregando normalmente.

## Validação
- `bunx vitest run src/lib/cnc` e `bunx tsgo --noEmit -p .` devem passar.
