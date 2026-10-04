# Perfis fixos de máquina totalmente liberados

## Resultado

Os perfis fixos (Raizen, Mach Duo, Etools) passam a se comportar como qualquer perfil comum:

- **Excluir de verdade**: a lixeira apaga o perfil inteiro (não apenas limpa a configuração). O perfil excluído **não volta sozinho** — hoje ele é recriado automaticamente ao reabrir a tela; isso deixa de acontecer para os perfis que o usuário excluiu. Se quiser o perfil de volta, basta salvar uma configuração com o mesmo nome.
- **Renomear**: novo botão no cartão abre um campo para trocar o nome do perfil (ex.: "RAIZEN MACHINE" → "Raizen Router 01"), mantendo a configuração e o histórico. O logo continua sendo encontrado pela marca no início do novo nome.
- **Aplicar mesmo vazio**: o botão Aplicar fica disponível em perfil sem configuração — nesse caso ele apenas marca o perfil como "Em uso", sem apagar as ferramentas e parâmetros que estão na tela.
- Editar e duplicar continuam como estão (já liberados na última alteração).

## Detalhes técnicos

- `src/lib/cnc/cnc/profiles.ts`: `ensureBuiltinProfiles` passa a respeitar uma lista de perfis fixos excluídos (tombstones em localStorage, chave própria): perfil fixo excluído pelo usuário não é recriado; perfil nunca excluído continua aparecendo sempre. Nova função `renameProfile`.
- `src/lib/cnc/machine-brands.ts` (`ensureBrandProfiles`): perfis vindos de marcas cadastradas na tela Máquinas continuam sendo recriados enquanto a marca os listar — excluí-los de vez é feito na tela Máquinas (removendo o nome do perfil da marca). A lixeira nesses perfis limpa a configuração, como hoje.
- `src/routes/_authenticated/cnc.tsx`: lixeira dos perfis fixos de código passa a excluir (com confirmação); botão de renomear com campo inline; Aplicar habilitado em perfil vazio (aplica sem sobrescrever a configuração da tela).
- `applyProfile` em perfil vazio: retorna a configuração atual inalterada (só muda o perfil ativo).
- Testes em `profiles.test.ts`: exclusão de fixo não recria, renomear preserva id/configuração, aplicar vazio não apaga ferramentas.
- Memória do projeto: a regra "perfis permanentes nunca excluídos" é substituída pela nova regra de liberação total.
