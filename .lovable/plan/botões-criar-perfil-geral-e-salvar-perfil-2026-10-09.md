# Botões "Criar perfil geral" e "Salvar perfil"

## Resultado

No painel "Configuração completa da produção" (topo da guia Configurações CNC / Pós-processador), ao lado do resumo Máquina → Ferramentas → Parâmetros, entram dois botões:

- **Criar perfil geral**: abre um pequeno campo para digitar o nome. Ao confirmar, cria um novo perfil com tudo o que está na tela (máquina, ferramentas e parâmetros gerais), coloca-o na lista "Perfis de máquina" e já o deixa como perfil em uso. Nome vazio ou repetido mostra aviso.
- **Salvar perfil**: grava a configuração atual da tela no perfil em uso (mesmo nome, sem criar outro) e mostra a confirmação "Perfil X salvo". Fica desativado quando nenhum perfil está em uso, com a dica "Crie ou selecione um perfil".

O salvamento automático no projeto continua como está; os cartões de perfil (Aplicar, Editar, Renomear) não mudam.

## Detalhes técnicos

Arquivo: `src/routes/_authenticated/cnc.tsx`.
- Estado local `newProfileName` + `creating`; criar usa `profileFromSettings(nome, cnc)`, `saveProfiles([...profiles, novo])`, `setActiveProfile(novo.id)`.
- Salvar usa `fillProfile(activeProfile, cnc)` + `saveProfiles` + `toast.success`.
- Botões na linha do título do painel, com ícones `Plus` e `Save` (lucide), estilo dos botões existentes e tokens do tema (claro e escuro).

## Verificação
- `bunx tsgo --noEmit -p .` e `bunx vitest run`.
