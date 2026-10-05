# Peça 210758.f4g — operações e correção

Peça 2694 × 501 × 18 mm.

## Operações ativas no arquivo
| Operação | Detalhe |
|---|---|
| Contorno externo (G241) | Gerado pelo Nestor (ignorado) |
| 5 furos Ø35 | Y=22, prof. 13 mm (X 100, 723,5, 1347, 1970,5, 2594) |
| 10 furos Ø4 | Y=28, prof. 5 mm, ao lado de cada Ø35 |

## Operações desativadas (linhas com `//`)
- "Rebaixo Vidro": abertura 1998 × 305 mm com arco, passante.
- `G210` (macro de rebaixo, ferramenta 4480).

Na Felder, `//` significa comentário: essas operações **não são usinadas**.

## Problema encontrado
O importador atual não reconhece `//` e leria o "Rebaixo Vidro" como um **corte interno passante**. Isso cortaria uma abertura que não deveria existir.

## Correção
1. Ignorar toda linha iniciada por `//` (e o trecho após `//` no meio da linha) em todas as leituras do .f4g.
2. Mostrar um aviso informativo: "N linha(s) comentada(s) ignorada(s)".
3. Teste com esta peça: 15 furos, nenhum corte interno ou rebaixo. Os testes atuais (219567 e 210834) continuam passando.

## Detalhes técnicos
- `src/lib/cnc/f4g-import.ts`: remover comentários `//` antes do laço principal e de `parseG100Paths`.
- Fixture `__fixtures__/210758.f4g` + teste em `f4g-import.test.ts`.
