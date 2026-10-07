# Redesenho da guia Configurações CNC / Pós-processador

## Objetivo
Tornar a guia "Configurações CNC / Pós-processador" (tela CNC) mais responsiva e com blocos de identidade própria, sem rolagem lateral interna. Escolhas do usuário: **blocos com identidade** (ícone + título + destaque por seção), **colunas fluidas** (sem coluna fixa estreita) e tabela de ferramentas como **linhas compactas**.

## Mudanças — apenas `src/routes/_authenticated/cnc.tsx` (+ classes compartilhadas em `src/styles.css` se necessário)

1. **Estrutura em colunas fluidas**
   - Substituir o quadro atual `xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]` por uma grade fluida: 1 coluna no celular, 2 colunas a partir de `lg`, 3 colunas em telas largas, com `min-w-0` em todos os blocos.
   - Remover o `overflow-y-auto` do painel: o conteúdo flui e a própria página rola — sem barra lateral interna.
   - Sem tabelas de largura mínima forçada; nada empurra colunas vizinhas.

2. **Blocos com identidade**
   - Cada grupo vira um cartão de seção com cabeçalho próprio: ícone (lucide) + título + barra/realce discreto com token semântico (sem cores literais):
     - Perfis de máquina (ícone de impressora/máquina)
     - Ferramentas (chave de fenda)
     - Parâmetros gerais — máquina, pós, ponto zero, autor, Z, sobrecorte (controles)
     - Rampa suave + peças pequenas (seta/rampa)
     - Ferramenta por camada + furo Ø35 (alvo)
     - Chapas grossas (régua)
     - Padrão por tipo de operação (camadas — permanece recolhido)
   - Hierarquia e espaçamento padronizados entre os cartões.

3. **Ferramentas como linhas compactas**
   - A tabela de 7 colunas (mín. 620 px) vira uma lista de linhas compactas responsivas: cada ferramenta em uma linha que reorganiza os campos conforme a largura, com rótulos curtos e botão remover à direita.
   - Botões "Adicionar ferramenta" e "Importar .vtdb" permanecem no fim da seção.

4. **Sem mudança de comportamento**
   - Nenhum campo, valor, salvamento, perfil, pós-processador, `.vtdb`, `.pp`, furo Ø35, chapas grossas ou padrão por tipo é alterado — só apresentação e organização.
   - "Salvar configurações" permanece no cabeçalho da guia; o salvamento automático por perfil continua como está.
   - A guia "Simulação e exportação" não é tocada.

## Verificação
- `bunx tsgo --noEmit -p .` e build automático.
- Conferência visual pelo usuário no preview (rota autenticada de Supabase externo — sem login automatizado disponível aqui), em larguras de celular, tablet e desktop, tema claro e escuro.
