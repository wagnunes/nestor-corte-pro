# Persistir a máquina selecionada

## Problema
Hoje a máquina escolhida em **Exportar para CNC → Configurações CNC / Pós-processador** fica só em memória (`activeProfileId` em `src/routes/_authenticated/cnc.tsx`). Ao recarregar a página ou sair e voltar à tela, a seleção se perde e é preciso escolher a máquina de novo.

## O que será feito

1. **Salvar a escolha no navegador**
   - Toda vez que uma máquina for aplicada/selecionada, o ID do perfil será gravado no armazenamento local do navegador (chave própria, ex.: `cnc-active-profile`).
   - Ao limpar a seleção (ex.: perfil excluído), a chave é removida.

2. **Restaurar ao abrir a tela**
   - Ao carregar a tela CNC, o ID salvo é lido e a máquina correspondente é reaplicada automaticamente: nome no cabeçalho, destaque no cartão, configurações do perfil carregadas no projeto e selo da máquina na simulação.
   - Se o perfil salvo não existir mais (foi excluído), a chave é descartada e a tela abre sem máquina selecionada — sem erro.

3. **Manter comportamento atual**
   - Trocar de máquina substitui a anterior e atualiza o armazenamento.
   - Nada muda no layout, nas regras de salvamento automático das configurações nem nas exportações.

## Detalhes técnicos
- Alteração concentrada em `src/routes/_authenticated/cnc.tsx`: inicialização do `activeProfileId` a partir do `localStorage` (com leitura em `useEffect` para não quebrar a renderização no servidor) e gravação/remoção nos pontos onde a seleção muda (aplicar perfil, excluir perfil ativo).
- A restauração aguarda a lista de perfis estar carregada (incluindo perfis de marcas do Supabase) para validar o ID antes de aplicar.
- Teste: selecionar máquina → recarregar a página → máquina continua selecionada; excluir o perfil ativo → seleção limpa.

## Verificação
- Testes existentes de perfis continuam passando; build sem erros.
- Conferência visual na tela fica com você, pois não tenho acesso autenticado ao preview.
