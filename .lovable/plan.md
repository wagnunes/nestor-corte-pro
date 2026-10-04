# Escolha da ferramenta para furo Ø35 (broca ou interpolado com fresa)

## Causa do erro
O furo Ø35 está no modo "Interpolado com fresa" (padrão). Nesse modo o sistema usa a ferramenta padrão de "Furo interpolado", que vem pré-definida como nº 8. Como a lista embutida de ferramentas foi removida, a ferramenta nº 8 não existe no banco atual (ex.: MACH_DUO tem só a T23), e o .TAP é bloqueado.

## O que muda
Na aba Configurações CNC / Pós-processador, junto do "Furo Ø35", um bloco claro com:
- **Modo**: "Furo com broca Ø35" ou "Furo interpolado com fresa".
- **Ferramenta**: lista com as ferramentas cadastradas filtradas pelo modo:
  - Broca: brocas com Ø35 (sugere automaticamente a de menor número).
  - Interpolado: fresas com diâmetro menor que 35 mm (sugere a fresa de corte Ø6, se existir).
- Aviso visível quando não há ferramenta compatível ("Cadastre ou importe uma broca Ø35" / "uma fresa menor que Ø35").
- O padrão fixo nº 8 deixa de ser usado às cegas: se a ferramenta escolhida não existir, o sistema tenta a sugestão automática antes de acusar erro.
- Mensagem de erro mais útil: indica o modo atual e onde escolher a ferramenta.

## Detalhes técnicos
- `types.ts`: novo `hole35Tool?: number | null` em `CncSettings` (salvo no projeto e nos perfis).
- `tool-manager.ts`: `resolveHole35Tool(s)` — escolha manual válida → auto (broca Ø35 em DRILL; fresa Ø<35, preferindo "CORTE", em BORE) → null.
- `operation-mapper.ts`: ramo Ø35 usa `resolveHole35Tool`; mensagem de erro com modo e orientação.
- `cnc.tsx`: seletor de ferramenta abaixo do modo Ø35, com AUTO/MANUAL e aviso.
- Teste em `tap.test.ts`: Ø35 interpolado sem T8 usa fresa Ø6 cadastrada; modo broca usa broca Ø35; sem ferramenta gera erro descritivo. Raizen inalterado.
