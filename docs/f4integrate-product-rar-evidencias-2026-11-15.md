# F4Integrate / Format4 H100 — evidências do arquivo Product.rar

Análise em 15/11/2026. Fonte: `Product.rar` enviado pelo operador. **Evidência de sintaxe não equivale a homologação física ou aprovação de programas CNC.**

## Inventário e integridade

- RAR v5 com 188 entradas (156 arquivos e 32 diretórios).
- 87 programas `.f4g`, 32 modelos `.iges`, 11 desenhos `.dxf`, 4 PDFs, 4 planilhas `.xls` e outros arquivos.
- SHA-256: `a54858fe3662742cb07748e5e303a316fc301b9baaf18ab39d198b3fa0b42297`.
- **564 linhas de ciclos** catalogadas: 557 `G81` e 7 `G81.2`.
- Nas 557 `G81`: **461** usam `D[diâmetro];[modificador]` (255 `;0`, 206 `;1`); **96** selecionam ferramenta por `T"..." `.
- Nos `G81` com `;1`: **184 D4;1** e **22 D5;1**. Não existe `D3;1` neste pacote.
- Nos `G81` com `;0`: D3=16, D4=17, D5=106, D8=50, D15=56, D35=10; há mais sete `G81.2D8;0`.
- Contagens sintáticas de programas fornecidos; **não** são registros de fabricação ou ensaio na máquina do operador.

## Evidências técnicas

| Fonte (caminho relativo a Product/) | Exemplo ou constatação | Limite |
|---|---|---|
| `BRANCO18/BRANCO181.F4g`, outros `BRANCO18` | `G90G81D4;1X188Y55Z-18.5+2F2000U0S6000` com cabeçalho `t=18` | Não comprova que `;1` seja sempre passante |
| `BRANCO18/BRANCO183.F4g`, outros `BRANCO18` | Também há `D4;1` com `Z-2`, e `D5;1` com `Z-2` | A mesma variante ocorre com valores Z rasos; semântica depende do ciclo |
| `RestLabel/BRANCO15/BRANCO151.F4g` | `D4;1` com `Z+5` e com `Z-15.5+5.5` | Não usar expressão Z como prova de ultrapassagem física |
| `Adjustment/Programs/13_Drill_Lenght_Test.f4g` e duas variantes | `G91G81X30T"V104"U1` (três registros) | Comprova sintaxe por posição Outfit e modo relativo; não confirma V104 atual ou broca Ø3 |
| `Adjustment/Programs/08_HorizontalDrilling_DH16.f4g` | Seções `FRONT`, `BACK`, `RIGHT`, `LEFT`; `T"H1Y1B"`, `T"H1Y1F"`, `T"H1X1L"`, `T"H1X1R"` | Sintaxe de exemplo por face; coordenadas e orientação da H100 real precisam validação |
| `Programm H100 Brasilien Nesting/Top.f4g` e `Bottom.f4g` | `G121.1D15;0`; contorno `M21G241T5800Z(-t-0,2);(-t-0,2)` | O offset -0,2 é de **G241**, não uma prova de G81 passante |
| `testing/ficktive field.f4g` | Sete `G81.2D8;0` | Ciclo distinto, requer mapeamento específico |
| `Programm H100 Brasilien Nesting/aerotech DIa.json` | Uma ferramenta `CylindricCut`, `ToolId=1800`, `IsDrill=false` | Não é catálogo das brocas Ø3 nem o Outfit atualizado |
| `Adjustment/Adjustment_en-en/F4Integrate_TPA_Parameter_Comparison_WoodFlash_V2_08-21_en.pdf` | Páginas 17–20: corretores de brocas horizontais e sistema de medição de comprimento da ferramenta | Documento comparativo datado de 2020; valores da figura não representam calibração atual |

## Limitações comprovadas

1. **Não foi encontrado G81D3;1**, portanto não há aqui exemplo direto de furação passante Ø3 por esse modificador.
2. Os 206 `D…;1` não justificam equiparar automaticamente `;1` a furo passante: a família ocorre com expressões Z muito variadas.
3. A posição `V104` aparece em programas de **ajuste de comprimento**, não em um registro atual de montagem Ø3.
4. Os comandos `G90/G91`, `U0/U1`, `T"V..."` e o ciclo `G81.2` não podem ser transpostos automaticamente para a fabricação.
5. O `-0,2` em `G241` NÃO garante que a ponta de uma broca atravesse completamente o MDF.

## O que obter para homologação real dos passantes Ø3

- **F4Toolbox atual**: ferramenta Ø3, `ToolId`, tipo `ThroughDrill`/equivalente, `UsableLength` (UL), `LanceLength` (LL), rotação, avanço, geometria.
- **Outfit atual**: `V104`, nome do Outfit, vínculo com `ToolId`, diâmetro/tipo, penetração configurada, montagem.
- **Referência física**: Z0/face da chapa, ferramenta medida, suporte/mesa, folgas e proteção contra colisões.
- **Fonte OEM de ciclo**: significado de `;0`/`;1`, `U0`/`U1`, `G81.2` e seleção `T"V..."` na versão instalada.
- **Programa F4G original e ensaio supervisionado** com furo efetivamente passante de Ø3, espessura conhecida e resultado medido.
- **Mapa de faces**: origem e eixo de FRONT/BACK/LEFT/RIGHT e face B.

## Decisão para o Nestor Corte Pro

- **Pode usar para auditoria:** registrar e classificar todas as variantes e preservar as linhas originais, com status `SINTAXE_OBSERVADA_SEM_HOMOLOGACAO`.
- **Pode usar para estudo:** manter a geração dos arquivos de edição para todos os furos passantes, sem restrições documentais.
- **Não usar como autorização automática de execução:** geração de novos `G81D3;1` ou alteração de `Z`/Outfit/UL/LL sem evidências atuais. Os passantes não devem ser disfarçados de furos cegos.

A planilha independente `F4INTEGRATE_PRODUCT_G81_EVIDENCIAS.csv` contém as 564 linhas auditadas com arquivo, número da linha, classe, diâmetro, modificador, Outfit, Z original e texto original do comando. Não inclui medição física nem aprovação CNC.
