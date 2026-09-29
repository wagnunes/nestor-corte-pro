# Corrigir troca indevida de X/Y em peças com veio

Regra confirmada: girar a peça (trocar X e Y) **somente** quando o arquivo informa veio horizontal. Veio vertical, sem veio ou desconhecido: medidas ficam como vieram.

## Causa provável (a confirmar no passo 1)
O giro em si já é condicional; o erro deve estar em **como o sentido do veio é lido**:
- CSV/JSON: o texto "largura"/"width" é tratado como vertical e "comprimento"/"length" como horizontal. Se no seu arquivo "veio no comprimento" significa ao longo da altura, as peças giram sem motivo.
- Promob: o código VEIO 1 é tratado como horizontal e 2 como vertical — essa correspondência nunca foi conferida com um arquivo real.
- Planos salvos: a correção automática de planos antigos pode girar de novo peças que já estavam certas.

## Passos
1. Importar o arquivo de exemplo do cliente (Promob/CSV/JSON) e listar, peça a peça: veio no arquivo, medidas originais e medidas após importação — identificar exatamente quais giram indevidamente.
2. Ajustar a leitura do veio conforme o resultado (mapa de textos do CSV/JSON e códigos 1/2 do Promob).
3. Garantir que a correção de planos salvos só gire peças marcadas como horizontais e nunca gire duas vezes a mesma peça.
4. Testes: veio vertical não gira; horizontal gira uma única vez; reimportar/recarregar não gira de novo.
5. Conferir no navegador nas abas Peças e Nesting.

## Detalhes técnicos
- `parser.ts` `parseGrain`, `promob.ts` `grainFromVeio`, migração em `store.tsx`; marcar peças já normalizadas (ex.: flag `grainNormalized`) para evitar giro duplo.
