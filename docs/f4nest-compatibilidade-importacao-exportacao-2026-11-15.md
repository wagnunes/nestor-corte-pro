# Auditoria de compatibilidade — F4Nest ↔ Nestor Corte Pro (F4G/Excel)

**Data:** 2026-11-15. **Fontes inspecionadas:** `F4Nest.rar` fornecido pelo usuário e `F4INTEGRATE_FORMAT4_H100_PILOTO (4).zip` disponível na conversa, além do código do exportador `format4-f4g.ts` do repositório. Auditoria **estática**: o executável Windows NÃO foi iniciado e não foi demonstrada importação no F4Nest real.

## Inventário e proveniência

- `F4Nest.rar` SHA-256 `bfcc06892195732bdb782bea63593d633f35589cfdcaa5ff6648bb9d3facba82`; 66 arquivos, executável `F4Nest.exe`, bibliotecas `FelderNest.dll`, `NPOI.dll`, `NPOI.OOXML.dll`, outras dependências e configuração.
- O arquivo de configuração `F4Nest.exe.config` contém:
  - `rbImport`: caminho absoluto local que termina na pasta `F4INTEGRATE_FORMAT4_H100_PILOTO (5)\F4G` — sinal de que a entrada é uma pasta F4G **extraída**, não o ZIP diretamente. O prefixo com usuário e diretório pessoal foi omitido intencionalmente.
  - `bTcn`: `C:\Format4\Product`
  - `OpenNestResult`: `C:\Format4\Product\Projects`
- A análise de strings da montagem `F4Nest.exe` encontrou `ReadExcelImport`, `HSSFWorkbook`, `ProgramName`, `F4GExport`, `F4GCode.Parser`, `MakeExcel`, `HoleSequence`. **São referências da montagem, não comprovação do funcionamento de determinada rotina.**
- `HSSFWorkbook` sugere tratamento de Excel legado `.xls`; a instalação também contém `NPOI.OOXML.dll`, frequentemente relacionada a formatos XML de Excel. **Não é possível decidir se .xlsx é aceito ou rejeitado apenas pelo inventário estático.** Não converter todo lote para .xls sem ensaio do programa.
- O pacote não contém um lote F4G completo de exemplo produzido pelo F4Nest nem um log de importação bem-sucedida. A dependência `F4.GCode.dll` referenciada no EXE não foi localizada no RAR; isso não significa que esteja ausente da instalação real.

## Comparação real do piloto Nestor (4)

ZIP SHA-256 `4b934cfd1380805cc8a5d84e8db832af27b92df9031d914fcb2db982172a9a46`. A integridade CRC do ZIP foi verificada.

| Indicador | Resultado |
|---|---:|
| Programas `F4G/*.f4g` | 59 |
| Linhas de dados `F4G/Lista de pecas Felder.xlsx` | 59 |
| Nomes `ProgramName` sem F4G ou F4G sem linha Excel | 0 |
| Programas com `id` / `programaa` inconsistentes | 0 |
| Campos de rótulo divergentes entre F4G e XLSX | 0 |
| Programas com contorno `G241` | 59 |
| Comandos `G81` de furação encontrados | 120 |
| Ângulo `Angle` na planilha | 2 em todas as 59 linhas |
| Programas com diferenças dimensionais F4G ↔ XLSX | **30** |
| Campos `Length` ou `Width` que perderam 0,5 mm | **39** |

Os 30 programas com perda são exatamente: 13 com divergência só na largura, 8 só no comprimento e 9 nos dois eixos. Uma das diferenças observadas é `9532.f4g`: cabeçalho `h=741.5` e planilha `Width=741`. Isso **não é um diagnóstico de falha de importação no F4Nest**, mas é uma incompatibilidade documental de dimensões que merece correção/validação.

**Estado atual do GitHub:** a implementação mais recente de `format4-dimensions.ts` usa `EXACT_MM` como padrão e `LEGACY_INTEGER` apenas quando escolhido explicitamente; `format4-validator.ts` rejeita divergência de dimensões no modo exato e relata truncamento no modo legado. O ZIP fornecido é histórico e não prova que o defeito permaneça na versão atual.

## Verificação de compatibilidade incorporada ao código

Arquivos adicionados/alterados diretamente no GitHub:
- `src/lib/cnc/format4-f4nest-compat.ts`: auditoria de estrutura, nome de programa, dimensão física vs Excel, rótulos, quantidade, Angle, unidade, G81 e G241; saída de CSV e instruções.
- `src/lib/cnc/format4-f4g.ts`: inclui **sempre** `F4NEST_COMPATIBILIDADE_F4G_EXCEL.csv` e `F4NEST_COMPATIBILIDADE_LEIA.txt` no ZIP.
- `src/lib/cnc/format4-f4nest-compat.test.ts`: testes para caso exato, legado com truncamento, identificadores divergentes, lote vazio e presença no ZIP.

O preflight classifica programas em:
- `APTO_A_TESTE_DE_IMPORTACAO`: consistência documental; **não significa que o F4Nest aceitou o arquivo**.
- `REVISAR_PRECISAO_LEGADA`: XLSX truncada no modo antigo deliberado.
- `CORRIGIR_ESTRUTURA`: divergência efetiva de cabeçalho, nome, rótulos, quantidade ou orientação.

**Não houve alteração nos comandos G81/G241, nas regras de homologação CNC, no cadastro de ferramentas ou na planilha operacional.**

## Teste pendente no Windows (necessário para confirmar compatibilidade)

1. Gerar novo ZIP do Nestor com **modo de dimensões EXATO**.
2. Extrair o ZIP em uma pasta dedicada. A pasta contendo os `.f4g` e `Lista de pecas Felder.xlsx` deve ser apontada pela entrada de importação do F4Nest; não usar o caminho `PILOTO (5)` presente no computador de origem.
3. No F4Nest, tentar importar o lote mantendo `.xlsx`. Registrar se reconhece a planilha, enumera todos os `ProgramName`, preserva material, `Angle`, quantidade e comprimento/largura com decimais.
4. Se o programa mostrar erro de formato da planilha, verificar com o operador a exigência específica de `.xls` e só então desenvolver exportação legada **opcional**, sem substituir o XLSX atual. Não renomear extensões para simular formatos.
5. Executar nesting e exportar o resultado; comparar os F4G e a listagem gerados pelo **F4Nest real** contra os de entrada (IDs, rotação, posições, origens, furação e perda de dimensão).
6. A importação bem-sucedida **não homologa** comando G81, profundidade Z0, ferramenta Ø3 ou execução CNC. Fazer simulação e validação da máquina separadamente.

## Conclusão

Há compatibilidade estrutural promissora do pacote F4G/Excel do Nestor e uma divergência dimensional **comprovada no ZIP histórico**; a aceitação da XLSX e a fidelidade do ciclo importação → nesting → exportação F4G no F4Nest **ainda não estão demonstradas**. O novo preflight automatiza comparações verificáveis sem alegar homologação nem inventar parâmetros.
