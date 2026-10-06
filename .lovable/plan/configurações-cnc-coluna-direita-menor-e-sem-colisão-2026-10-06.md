# Configurações CNC: coluna direita menor e sem colisão

## Objetivo
Na guia "Configurações CNC / Pós-processador", o bloco da direita (Parâmetros: máquina, pós, ponto zero, Z, rampa, peças pequenas) ocupa metade da largura da tela e pode encostar/colidir com o bloco da esquerda (Perfis de máquina e Ferramentas). Deixar a coluna da direita mais estreita e garantir que os dois blocos nunca se sobreponham.

## Mudanças

1. **`src/routes/_authenticated/cnc.tsx` — guia Configurações**
   - Trocar o `xl:grid-cols-2` do quadro de configurações por colunas explícitas: a coluna da esquerda fica flexível (`minmax(0,1fr)`) e a da direita fica limitada a ~420 px (`xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]`).
   - Adicionar `min-w-0` nos dois blocos internos e no cartão "Ferramentas": a tabela larga de ferramentas (mínimo 620 px) passa a rolar horizontalmente dentro da própria coluna, em vez de empurrar e espremer a coluna da direita (mecanismo da colisão).
   - Campos da direita (nome da máquina, pós, ponto zero, autor, Z, rampa, peças pequenas) seguem empilhados, só mais estreitos.

2. **Fora de escopo:** nenhuma mudança de dados, .TAP, pós-processador, simulação ou nas outras telas.

## Verificação
- `bunx tsgo --noEmit` e build.
- Conferência visual pelo usuário no preview (rota autenticada de Supabase externo — sem login automatizado disponível aqui).
