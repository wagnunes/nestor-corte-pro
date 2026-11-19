# Jequitibá Trend 15 mm importado sem veio

## Causa encontrada
No arquivo `1_THAY_1_VARANDA_SMART.rhex`, o material **JEQUITIBA_TREND_15MM (código 3153)** aparece **duas vezes**: uma com `Texture: false` e outra com `Texture: true`.

O importador .rhex ainda usa a regra antiga: quando o mesmo código vem duplicado com indicações contraditórias e o nome não está na lista "Materiais com veio" (padrão: só Savana), ele importa **sem veio**. Essa regra foi revogada em 21/10/2026: a regra salva diz que, se qualquer registro do código declara `Texture=true`, o material entra **com veio**. O código nunca foi atualizado para isso.

## O que será corrigido
1. No importador .rhex: material duplicado com qualquer `Texture=true` passa a ser importado **COM veio**, mesmo fora da lista.
2. **Branco TX** continua sempre sem veio, mesmo com `Texture=true`.
3. A lista "Materiais com veio" continua forçando veio para os nomes cadastrados.
4. O aviso de importação passa a dizer: "aparece duplicado com e sem veio — importado COM veio (um dos registros declara veio)".

## Testes
- Duplicado false/true (caso Jequitibá) → peças com veio e rotação travada.
- Duplicado false/true de Branco TX → sem veio.
- Material único `Texture=false` fora da lista → sem veio (sem mudança).
- Importar o arquivo enviado e conferir que as 8 ocorrências de Jequitibá saem com veio e Gianduia continua sem veio.

## Observação
Projetos já importados não mudam sozinhos: é preciso importar o arquivo de novo.

## Detalhes técnicos
`src/lib/cnc/rhex.ts` (~linhas 568-583): trocar `texture = listed ? true : conflict ? false : base.Texture === true` por `texture = !isBrancoTx && (listed || list.some(m => m.Texture === true))`. Novo teste em `src/lib/cnc/rhex-grain.test.ts`.
