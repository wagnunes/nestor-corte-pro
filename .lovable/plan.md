# Corrigir veio não identificado na importação SMART (.rhex)

## Causa (confirmada no arquivo "1_Ariel_Thay_1_Quarto_Otavio_SMART")
O arquivo lista alguns materiais duas vezes, uma com veio e outra sem:
- Savana 18mm (código 2019): uma entrada com veio, outra sem.
- Branco TX 15mm (código 7002): uma com veio, outra sem.
- Savana 15mm (2018): só com veio.

O sistema guarda um material por código e a última entrada substitui a anterior. Por isso as 15 peças de Savana 18mm (e as 65 de Branco TX 15mm) chegam **sem veio**.

## Correção
1. Ao montar a lista de materiais, se o mesmo código aparecer com e sem veio, manter **com veio** (a opção segura: nunca perder o veio).
2. Aviso na importação: "Material X aparece duplicado no arquivo, com e sem veio — importado com veio."
3. Teste com este arquivo: Savana 18mm e Savana 15mm importam com veio e travadas; Cru, Opera e Branco TX 6mm sem veio.
4. Peças já importadas precisam ser reimportadas.

## Ponto de atenção
Branco TX 15mm também passará a ter veio por estar duplicado da mesma forma. Se ele não deve ter veio, me avise para tratar como exceção.

## Detalhes técnicos
- `src/lib/cnc/rhex.ts` linha ~536: ao `materials.set`, preservar a entrada com `Texture === true` (mesclar duplicatas por `Code`).
- Fixture em `__fixtures__` + caso em `rhex.test.ts`.
