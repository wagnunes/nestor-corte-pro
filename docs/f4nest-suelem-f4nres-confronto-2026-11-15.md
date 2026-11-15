# Auditoria F4Nest real — SUELEM.F4Nres × Nestor Corte Pro

**Data:** 15/11/2026. **Evidências fornecidas:** `SUELEM.F4Nres` (resultado XML do F4Nest) e `F4INTEGRATE_FORMAT4_H100_PILOTO (4).zip` (lote original). Os caminhos absolutos internos do resultado foram omitidos para não divulgar detalhes locais do computador.

## Integridade e origem

- `SUELEM.F4Nres` SHA-256 `1d973182f29168c62b5d6b4db7a24527e124ac25a4367d358872109e6429e55c`. XML 1.0, UTF-8 com BOM, raiz `ResultProject`.
- `F4INTEGRATE_FORMAT4_H100_PILOTO (4).zip` SHA-256 `4b934cfd1380805cc8a5d84e8db832af27b92df9031d914fcb2db982172a9a46`.
- Projeto/grupo no resultado: `NameNoExt=AREIA_18MM`; material do bin: `MDF`.
- Painéis registrados em `PrjParameters`: `2740 × 1840 × 18 mm`.
- `NesterSettings`: `Spacing=3.5`, `SearchHoles=true`, `ToolRadius=1`, `Gravity=BorderLeft`, `PopulationSize=1`, `GenerationsCount=1`, `MutationRate=35`, `PanelsNestingStrategy=NormalNesting`.
- `PrjParameters`: `DistanceFromEdges=15` e `DistanceBetweenToolpath=7`. A margem geométrica mínima observada na primeira peça é 7 mm; não equiparar diretamente ao percurso de ferramenta antes de interpretar o sistema de referência do software.

## Resultado observado

| Chapa | Peças | Área dos retângulos / área total | Aproveitamento geométrico |
|---|---:|---:|---:|
| 1 | 9 | 4.618.537 / 5.041.600 mm² | 91,61% |
| 2 | 11 | 4.004.116 / 5.041.600 mm² | 79,42% |
| 3 | 9 | 2.580.375 / 5.041.600 mm² | 51,18% |
| **Total** | **29** | **11.203.028 / 15.124.800 mm²** | **74,07%** |

- 29 peças posicionadas; campo `NotPlaced` vazio.
- 14 instâncias com `Rotation=0`; 15 com `Rotation=π/2` radianos (= 90°).
- Não foi identificada sobreposição de retângulos nem peça fora das chapas quando `Vector/X/Y` é tratado como centro e `L/H` como dimensões pré-rotação (hipótese que corresponde perfeitamente às posições observadas).
- `FileConfigured/Rotation=2` em todas as 29 instâncias. **Este código não equivale à rotação geométrica de 90°**: ambas as propriedades possuem funções diferentes.
- `FileConfigured/ToolId=1004`, `ToolDia=6`, `Outfit=Default`, `Quantity=1`, `Mirror=false` em todas as posições.

## Confronto com os 59 F4G e com a planilha do Nestor

Todos os **29 nomes** de `FileConfigured/ShortName` constam dos 59 arquivos F4G do ZIP histórico, e correspondem **exatamente** às 29 linhas cujo `Material=AREIA_18MM` na planilha Excel original.

| Comparação | Resultado |
|---|---:|
| Programa `FileConfigured/ShortName` ↔ `F4G/*.f4g` | 29/29 |
| Índice `GridRow` ↔ ordem dentro do grupo `AREIA_18MM` no XLSX | 29/29 |
| `L/H` do F4Nest ↔ `l/h` do F4G | 29/29 |
| `FileConfigured/Rotation` ↔ `Angle` do XLSX | 29/29 (valor 2) |
| **Espessura `T` F4Nest ↔ `t` do F4G** | **0/29** |
| Dimensões `L/H` F4Nest ↔ `Length/Width` XLSX histórico | 15/29 idênticas; 14/29 com truncamento de 0,5 mm na planilha antiga |
| Comando `G81` nos 29 F4G originais | **0** |

**Diferença de espessura, em todas as 29 peças:**
- `t=18.5` nos F4G originais e `dimensao=...x18.5` no campo `LabelInfo5`.
- `T=18` em cada `ResultProjectPlacement`, `Sm=18` em `FileConfigured` e `PanelZDimension=18` no F4Nest.
- Portanto, **o resultado do nesting registra espessura nominal de 18 mm enquanto o arquivo de peça declara 18,5 mm**. Isso não comprova que o F4Nest tenha regravado os F4G ou ajustado fisicamente o Z; são necessárias comparação do programa reexportado e validação da chapa/ferramenta.

**Precisão em planta:**
- Os 29 `L/H` do F4Nest **correspondem integralmente** aos cabeçalhos dos F4G originais.
- A planilha histórica truncava 0,5 mm em 4 comprimentos e em 10 larguras (14 peças), mas o F4Nest reteve as medidas exatas ao posicioná-las. Isso sugere que a geometria dos programas F4G foi utilizada, mas não prova qual arquivo foi prioridade na importação.
- O Nestor atual usa `EXACT_MM` por padrão; o ZIP comparado é antigo.

## Interpretação de importação/exportação

Este resultado **é evidência concreta de que o F4Nest conseguiu produzir um nesting cujas 29 referências de programa, dimensões em planta e orientações de planilha correspondem ao lote exportado pelo Nestor**. Não substitui log de importação, programa F4G reexportado nem teste físico.

O arquivo `.F4Nres` não contém as linhas ativas de furação `G81`. Os 29 programas de origem também não têm `G81`, portanto esta amostra **não pode confirmar preservação de furação cega ou passante** no ciclo importação → nesting.

## Evolução implementada no GitHub

- `src/lib/cnc/format4-f4nest-result.ts`: importação documental de XML `ResultProject`, leitura de chapas e posições, confronto de `L/H/T`, `Angle`, ToolId e detecção de possíveis sobreposições/peças fora da chapa.
- `src/lib/cnc/format4-f4g.ts`: suporte opcional ao resultado `.F4Nres` no ZIP, gerando `F4NEST_RETORNO_COMPARACAO_F4G.csv` e `F4NEST_RETORNO_RESUMO.txt`.
- `src/routes/_authenticated/cnc.tsx`: campo opcional de importação `.F4Nres` na tela de revisão F4Integrate.
- `src/lib/cnc/format4-f4nest-result.test.ts`: testes específicos das discrepâncias, rotação, ausência de correspondência e estrutura de ZIP.

**Sem alteração de G81/G241, ferramenta, coordenadas, espessura de origem ou aprovação CNC.** A divergência de 0,5 mm será relatada, não corrigida silenciosamente.

## Próxima prova que falta

Exportar do F4Nest um arquivo F4G resultante destas chapas e compará-lo aos `9618.f4g`, `9620.f4g` e demais programas originais. Verificar se o cabeçalho `t`, profundidades Z, contornos e eventuais furações foram preservados. Para homologação Ø3 passante ainda é necessário um exemplo com G81 ativo e referência de ferramenta/Outfit conhecidos.
