# Operações do arquivo 210834.f4g e o que falta importar

Peça 2694 × 589 × 18 mm (sem material/cliente no arquivo).

## Operações encontradas

| Operação | Detalhe | Hoje |
|---|---|---|
| Contorno externo (G241) | Corte da peça | Ignorado (o Nestor gera) |
| 5 furos Ø35 | Y=22, prof. 13 mm (X 100, 723,5, 1347, 1970,5, 2594) | Lido, mas X com vírgula (723,5) pode sair errado |
| 10 furos Ø4 | Y=28, ao lado de cada Ø35 (Z5 = 5 mm) | Lido |
| Corte interno passante (#corte interno) | Abertura 1998 × 392 mm com lado direito em arco (R196) | NÃO lido |
| Rebaixo palha (2 passadas) | Prof. 13 mm, alarga a abertura 5→10 mm | NÃO lido |
| Rebaixo vidro (2 passadas) | Prof. 11 mm, alarga até 20 mm | NÃO lido |
| Rebaixo marco (4 passadas) | Prof. 6 mm, alarga até 40 mm | NÃO lido |

Os percursos G100…G1/G2 dentro de TRANSLATE/ENDTRANSLATE (ferramenta T1004) hoje são descartados, então a abertura e os rebaixos não chegam ao .TAP.

## O que implementar

1. Aceitar vírgula decimal em todas as coordenadas (723,5 → 723.5).
2. Ler blocos `G100` como percursos fechados (retas G1 e arcos G2/G3 com R ou I/J), usando o comentário `#…` como nome.
3. Classificar:
   - profundidade ≥ espessura (Z = -T-0,2) → corte interno passante (05_RECORTES, compensação interna, antes do externo);
   - menor → rebaixo (RECESS) com a profundidade do Z.
   - Passadas do mesmo rebaixo com mesma profundidade viram uma única área (a maior/externa), evitando duplicar usinagem.
4. Contorno com arco preservado como geometria real (aparece no Nesting, DXF, PDF e .TAP como arco circular).
5. `TRANSLATE E1 C0 R0` sem deslocamento: tratado como neutro; valores diferentes geram aviso.
6. Teste com este arquivo: 15 furos, 1 corte interno, 3 rebaixos (13, 11, 6 mm).

## Detalhes técnicos
- `src/lib/cnc/f4g-import.ts`: normalizar `,`→`.` nos números (sem quebrar `;` dos I/J), parser de blocos G100 até o próximo G100/ENDTRANSLATE, Z com expressões `(-T-0,2)`.
- Saída como operações INNER_CUT/RECESS com `path` (contorno nominal) usando o mesmo formato já consumido pelo pipeline nesting → .TAP.
- Fixture `__fixtures__/210834.f4g` + testes em `f4g-import.test.ts`.
