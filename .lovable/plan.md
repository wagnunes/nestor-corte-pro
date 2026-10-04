# Edição da configuração salva nos perfis de máquina

## Resultado

- Cada perfil com configuração salva ganha um botão **Editar** no cartão (aba Configurações CNC / Pós-processador).
- Ao clicar em Editar, a configuração do perfil é carregada na tela (ferramentas, avanços, ponto zero etc.) e o cartão entra em modo de edição, com destaque visual e os botões **Salvar alterações** e **Cancelar**.
- **Salvar alterações** grava a configuração atual de volta no mesmo perfil (mesmo nome, mesmo id), sem criar perfil novo e sem exigir redigitar o nome.
- **Cancelar** sai do modo de edição sem gravar; a configuração da tela permanece como está.
- Perfis vazios não mostram Editar (continuam com o aviso "Sem configuração salva").
- Enquanto um perfil está em edição, o campo "Salvar configuração atual como perfil" continua disponível para criar outro perfil, sem conflito.

## Detalhes técnicos

- `src/routes/_authenticated/cnc.tsx`: novo estado `editingProfileId`; botão Editar chama `applyProfileById` (reutiliza o carregamento existente) e marca o cartão; "Salvar alterações" usa `fillProfile(profile, cnc)` + `saveProfiles`; Cancelar limpa o estado.
- `src/lib/cnc/cnc/profiles.ts`: nenhuma mudança necessária — `fillProfile` já grava mantendo id/nome.
- Indicador no cartão em edição: selo "Editando" ao lado do nome, no mesmo estilo do selo "Em uso".
- Testes: cobrir o fluxo de gravar alterações no perfil existente (id e nome preservados, configuração atualizada) em `profiles.test.ts`.

## Fora de escopo

- Renomear perfis e editar perfis permanentes seguem as regras atuais (permanentes podem ser editados da mesma forma, pois a edição só grava configuração — nunca exclui o perfil).
