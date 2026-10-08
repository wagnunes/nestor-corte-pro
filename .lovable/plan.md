# Corrigir veio não identificado na importação SMART (.rhex)

## Causa (confirmada no arquivo "1_Ariel_Thay_1_Quarto_Otavio_SMART")
O arquivo lista alguns materiais duas vezes, uma com veio e outra sem:
- Savana 18mm (código 2019): com veio e sem veio.
- Branco TX 15mm (código 7002): com veio e sem veio.
- Savana 15mm (2018): só com veio.

O sistema guarda um material por código e a última entrada substitui a anterior. Por isso as peças de Savana 18mm chegam **sem veio**. Como o próprio arquivo é contraditório (Savana 18 e Branco TX estão marcados do mesmo jeito), o arquivo sozinho não basta para decidir.

## Correção
1. Nova lista "Materiais com veio" em Configurações (nomes de material, ex.: Savana). Começa com Savana, conforme informado.
2. Na importação, a lista decide o veio:
   - Material da lista → com veio e travado (Savana 18mm e Savana 15mm).
   - Material duplicado com e sem veio e fora da lista → sem veio (Branco TX 15mm).
   - Demais materiais seguem o que o arquivo diz.
3. Aviso na importação para cada material duplicado e contraditório, dizendo como foi resolvido.
4. Teste com este arquivo: Savana 18/15 com veio; Branco TX, Cru, Opera e Branco TX 6mm sem veio.
5. Peças já importadas precisam ser reimportadas.

## Detalhes técnicos
- `rhex.ts` (~linha 536): agrupar materiais por `Code`, detectar conflito de `Texture`; `parseRhex` recebe lista opcional de nomes com veio (comparação normalizada, por "contém").
- Lista salva em `ProjectSettings` (`grainMaterials: string[]`, padrão `["Savana"]`), campo em `configuracoes.tsx`, repassada pelo `ImportPanel`.
- Fixture + caso em `rhex.test.ts`.
