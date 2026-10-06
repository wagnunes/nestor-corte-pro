# Rampa suave para várias ferramentas

## Objetivo
Na tela CNC, aba Configurações, o campo "Rampa suave na entrada" hoje aceita uma única ferramenta (padrão T3). Permitir escolher várias ferramentas do banco cadastrado para aplicar a rampa.

## Mudanças

1. **Configuração (`src/lib/cnc/cnc/types.ts`)**
   - Novo campo `rampTools?: number[]` em `CncSettings` (lista de números de ferramenta com rampa).
   - Manter `rampTool` por compatibilidade: projetos salvos com o campo antigo continuam funcionando (o antigo vira o primeiro item da lista quando a lista não existir).

2. **Tela CNC (`src/routes/_authenticated/cnc.tsx`)**
   - Substituir o campo numérico "Ferramenta com rampa (T)" por uma lista de caixas de seleção com as ferramentas cadastradas (ex.: `T1 BROCA 5MM`, `T3 FRESA CORTE`), permitindo marcar/desmarcar várias.
   - O texto do interruptor "Adicionar rampas" passa a mostrar as ferramentas marcadas (ex.: "T3, T8") ou "nenhuma" quando a lista estiver vazia.
   - Sem ferramentas cadastradas, mostra aviso para importar o .vtdb/cadastrar ferramentas.

3. **Geração do .TAP (`src/lib/cnc/cnc/tap-generator.ts`)**
   - `useRamp` passa a verificar se a ferramenta da operação está na lista `rampTools` (com fallback para `rampTool` antigo).
   - Regra atual preservada: CANAL e RECORTE INTERNO continuam com rampa independente da ferramenta; demais operações só usam rampa se a ferramenta estiver marcada.

4. **Testes**
   - Ajustar/acrescentar teste em `tap.test.ts` confirmando que duas ferramentas marcadas geram rampa e uma não marcada não gera.

## Fora de escopo
Nenhuma mudança no formato do .TAP, no pós-processador, na simulação ou em projetos já salvos (que seguem com a rampa na ferramenta antiga).
