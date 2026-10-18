# Proteção: broca nunca usina como fresa

## Regra
Uma broca (ferramenta com "BROCA" na descrição) só pode fazer furação vertical: descer, furar no ponto e subir. Ela nunca pode andar de lado na chapa, ou seja, não pode cortar, fazer recortes, pockets, canais, rasgos, sobras nem furos interpolados.

## O que muda
- Se uma broca for escolhida para uma camada de corte, recorte, pocket, canal, sobra ou furo interpolado (de forma manual, pelo perfil, pela chapa grossa ou pelo Ø35 interpolado), a operação é **bloqueada** com um erro claro, por exemplo: "Peça X: T5 BROCA 8MM é broca e não pode fazer CORTE (01_CORTE). Escolha uma fresa."
- Quando a escolha veio do automático, o sistema troca por uma fresa compatível, se houver uma. Ele não usa a broca.
- O furo feito com broca só é aceito se o diâmetro da broca for igual ao do furo (tolerância de 0,05 mm). Caso contrário, aparece um erro.
- Na tela Exportar para CNC, os seletores "Ferramenta por camada", "Chapa grossa", "Padrão por tipo" e "Ø35 interpolado" não oferecem brocas para operações de fresagem. Se uma configuração salva já estiver usando uma broca, aparece um aviso.
- Antes de liberar o .TAP, uma última verificação confere todo o percurso gerado. Se uma ferramenta de broca tiver qualquer movimento em X/Y enquanto está dentro do material, o arquivo é bloqueado.

## Detalhes técnicos
- `tool-manager.ts`: `isDrillTool(t)` e `canMill(t)`.
- `operation-mapper.ts`, `push()`: se o kind não for DRILL e a ferramenta resolvida for broca, gera um issue ERROR e não emite a operação. No DRILL, valida o diâmetro igual ao do furo. Os fallbacks automáticos (`autoMillForLayer`, BORE, `hole35Candidates`) já excluem brocas, e passam a ser conferidos.
- `tap-generator.ts`: guarda final sobre os moves. Se houver G1/G2/G3 com deslocamento XY abaixo de Z da superfície usando ferramenta broca, gera um erro que bloqueia.
- `cnc.tsx`: filtra brocas nos seletores de fresagem e mostra aviso quando a configuração existente é inválida.
- Testes em `tap.test.ts`: broca atribuída manualmente a 01_CORTE gera erro e não gera .TAP; broca em BORE é rejeitada; broca Ø8 em furo Ø8 continua funcionando; a guarda final detecta broca com movimento lateral.
- Uma regra no `src/lib/cnc/AGENTS.md`.
