# Agrupar peças do mesmo tamanho no nesting

## O que muda para você
- Na tela Nesting, perto do botão "Gerar plano de corte", aparece a opção **"Agrupar peças do mesmo tamanho"** (desligada por padrão).
- Ao ligar, surge a lista dos materiais do lote (ex.: BRANCO_TX_15MM, SAVANA_18MM) com caixas de marcar — você escolhe em quais materiais o agrupamento vale.
- Nos materiais marcados, peças com a mesma largura × altura (e mesma regra de veio) ficam lado a lado na chapa, em fileiras/blocos, em vez de espalhadas. Nos demais, o nesting continua igual.
- A escolha é salva no projeto e é usada ao reprocessar.

## Regras
- "Mesmo tamanho" = largura e altura iguais (tolerância 0,1 mm), mesma espessura e mesmo veio; peças giradas 90° só contam como iguais se o veio permitir girar.
- O GAP normal continua valendo entre as peças agrupadas (não é corte por linha única; se ele estiver ligado, continua funcionando por cima).
- Se um bloco não couber inteiro na chapa, ele é dividido entre chapas — nenhuma peça fica de fora por causa do agrupamento.
- O plano passa pela mesma validação de folgas e gate de fabricação de hoje.

## Detalhes técnicos
- `NestingOptions` ganha `groupSameSize?: { materials: string[] }`; persistido nas configurações do projeto (jsonb existente).
- Em `runNestingGroup` (nesting.ts), quando o grupo (material+espessura) estiver na lista: após `expandInstances`, as instâncias com mesma chave de tamanho são ordenadas juntas e posicionadas como um bloco (fileira/coluna com GAP) tentando o encaixe do bloco inteiro primeiro no MaxRects; se não couber, quebra em blocos menores até a peça individual.
- UI em `nesting.tsx` (coluna direita, sem reintroduzir os painéis excluídos): toggle + checkboxes por material do lote.
- Testes em `nesting-group-size.test.ts`: peças iguais ficam adjacentes (distância = GAP) no material marcado; material não marcado mantém o resultado atual; nenhuma peça perdida quando o bloco excede a chapa; veio impede rotação no agrupamento.
