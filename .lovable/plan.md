# Remover as duas opções de salvamento da guia CNC

## Resultado

- A guia "Configurações CNC / Pós-processador" deixa de ter dois botões de salvamento:
  - **"Salvar tudo"** no painel "Configuração completa da produção" (com o campo "Nome do novo perfil" que aparece quando não há perfil ativo).
  - **"Salvar configuração atual como perfil"** no cartão "Perfis de máquina".
- Nada do resto muda: o resumo visual (Máquina → Ferramentas → Parâmetros) continua no topo, os perfis continuam listados com Aplicar/Editar/Renomear, e os campos continuam gravando automaticamente no projeto e no perfil ativo a cada alteração (comportamento já existente em `save()`).
- A criação e a edição de perfis seguem disponíveis pela tela Máquinas e pelo botão "Editar" de cada perfil, que grava a configuração atual no perfil selecionado.

## Detalhes técnicos

Arquivo único: `src/routes/_authenticated/cnc.tsx`.

- Painel unificado: remover a coluna com o input "Nome do novo perfil" + botão "Salvar tudo"; os três cartões passam a ocupar a grade (ajustar `md:grid-cols-[1fr_auto_1fr_auto_1fr_auto]` para `md:grid-cols-3`).
- No cartão "Perfis de máquina": remover o bloco input + botão "Salvar configuração atual como perfil" (linhas ~427–436).
- Remover código que fica sem uso: `saveAll`, `saveGeneralSettings`, `saveCurrentAsProfile`, o estado `profileName`/`setProfileName` e o texto "Salvará como novo perfil" do cartão 1 (trocar por "Nenhum perfil selecionado").
- Sem novas dependências e sem mudança de comportamento de cálculo, simulação ou exportação.

## Verificação

- `bunx tsgo --noEmit -p .` (sem erros de tipo; nenhum identificador órfão).
- `bunx vitest run` para os testes existentes.
- Conferência visual na guia: os dois botões e o campo de nome não aparecem mais.
