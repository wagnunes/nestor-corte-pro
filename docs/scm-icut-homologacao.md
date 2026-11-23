# SCM iCut — evidências e protocolo de homologação

> **Estado:** integração piloto NÃO HOMOLOGADA. Este documento não autoriza copiar um arquivo para a pasta `Projects` do equipamento nem executar cortes.

## Evidência estática local

Inspeção dos **9 arquivos `.cutplanning`** extraídos do arquivo de referência fornecido pelo usuário (`iCut.rar`). Arquivos brutos, nomes de clientes, dados de etiqueta e binários do software **não são armazenados neste repositório**.

| Referência anonimizada | Seções de material | Programas | Registros de corte |
|---|---:|---:|---:|
| A | 5 | 19 | 814 |
| B | 1 | 1 | 26 |
| C | 1 | 11 | 558 |
| D | 1 | 4 | 61 |
| E | 1 | 8 | 286 |
| F | 5 | 14 | 513 |
| G | 6 | 16 | 441 |
| H | 6 | 14 | 397 |
| I | 1 | 2 | 199 |
| **Total** | **27** | **89** | **3.295** |

Os nove documentos passam por análise de estrutura XML de raiz/material/programa/corte, incluindo `<...cut.data>` aninhado quando presente. Um documento contém **86 registros `cut.data`**.

**Marcadores identificados no conjunto:** `RY`, `RX`, `RP`, `RU`, `RV`, `RS`, `X`, `Y`, `P`, `U`, `V`, `S`, `X*`, `Y*`, `P*`, `U*`, `V*`, `S*`. São nomes presentes no XML, não comandos de máquina cuja semântica esteja comprovada.

**Parâmetros observados** em `conf/parameters.properties`: `com.configuration.espessura.serra=4.2` (mm); `com.configuration.stacking_max=60`. Não assumir que esses parâmetros são universais, idênticos entre instalações ou equivalentes a todo marcador do XML.

O campo `lenght` aparece intencionalmente com essa grafia na estrutura original; não renomeá-lo para `length` na exportação.

## Estado das implementações

- `src/lib/cnc/scm-icut-catalog.ts`: leitura **somente para auditoria** de materiais, programas, tipos e dados internos (sem gerar instruções).
- `src/lib/cnc/scm-icut-audit.ts`: relatórios CSV por material e alertas de incompatibilidade, sem alterar os dados do projeto.
- `src/lib/cnc/scm-icut.ts`: gerador *experimental* restrito ao plano guilhotinado de duas etapas, com bloqueio explícito de comandos complexos na referência.
- `src/routes/_authenticated/seccionadora.tsx`: seleção de referência, parâmetros X/Y, visualização dos dados, aceite explícito do caráter experimental e bloqueio de saída incompleta.
- `.github/workflows/scm-icut-validation.yml`: testes automatizados no repositório; a existência do workflow não substitui validação no controlador.

## Projetos multimatéria — seleção de uma seção por vez

O Nestor agora oferece seleção explícita de material para um `.cutplanning` que contém
mais de uma seção (por exemplo, Branco TX 15 mm, Branco TX 6 mm e material decorativo).
O arquivo experimental emitido **não contém todos os materiais do projeto de referência**:
ele é um estudo parcial com somente as chapas e peças que coincidirem com o material e
a espessura selecionados. Cada seção deve ser tratada separadamente, com seus próprios
parâmetros de chapa, refilo e serra.

O filtro aceita diferenças inofensivas de escrita, como `BRANCO_TX_15MM` e
`Branco TX 15mm`, mas **não** aproxima dimensões ou espessuras.
Se o plano contiver material de **15,5 mm** e a referência exigir **15 mm**,
a exportação é bloqueada. O operador precisa conferir/corrigir a espessura na
origem das peças e reotimizar, nunca alterar automaticamente para coincidir.

O plano global precisa estar completo antes de separar uma seção; os demais materiais
do plano não são descartados nem modificados. A compatibilidade de comandos avançados
continua não homologada e seu conteúdo não é reproduzido no arquivo de estudo.

### Estudo nominal supervisionado — exemplo 15,5 mm no plano / 15 mm no iCut

A comparação de espessura continua **exata por padrão**. Quando **todas** as chapas
do material selecionado têm uma única espessura registrada no Nestor e a diferença
para o material nominal do iCut é de até **0,5 mm**, a interface oferece uma
confirmação **somente para estudo**. O operador deve verificar a espessura física
e confirmar conscientemente o cadastro nominal. O limite de 0,5 mm é somente um
limite de disponibilidade do recurso documental, **não** uma tolerância de máquina.

Com aceite explícito, o XML experimental mantém a espessura **nominal da
referência iCut**, e sua descrição fica marcada
`ESTUDO_NAO_HOMOLOGADO_SEM_CORTE_ESPESSURA_NOMINAL_DIVERGENTE`.
Peças, plano original, operações CNC, etiquetas, DXF, TAP e F4G não são alterados.

O aceite é invalidado ao carregar outra referência, mudar o material, editar
configurações ou executar nova otimização. Os testes de regressão recusam
tanto diferenças superiores a 0,5 mm quanto materiais que misturam chapas de
15 mm e 15,5 mm no mesmo grupo. Não utilizar o XML experimental para
fabricação ou operação da máquina.

## O que ainda NÃO está comprovado

1. Significado físico e a hierarquia de `P/RP`, `U/V/S` e das variantes `*`.
2. Orientação do referencial da máquina; posições relativas vs. absolutas, reversões e ciclos de refilo.
3. Compensação de serra para o primeiro/último corte de cada faixa e tratamento do descarte.
4. Quantidades/empilhamento de chapas por programa e semântica de `quantity`, `stacking`, `cutted` e `done`.
5. Correspondência exata entre códigos de peças, ordem física, dados `cut.data` e etiqueta.
6. Critérios de aceitação do parser do iCut para novos arquivos; um XML estruturalmente válido não é necessariamente um programa aceito.

## Protocolo para futura liberação

1. Manter uma instalação iCut de testes isolada, com a seccionadora desligada/desconectada e sem possibilidade de acionar movimento.
2. Importar o `.cutplanning` gerado no **iCut em modo de inspeção**, nunca diretamente na máquina.
3. Registrar aceite/rejeição do arquivo, mensagens e versão do iCut.
4. Confrontar **cada** chapa e sequência: dimensão, material, espessura, veio, refilos, espessura de serra, número de peças, perdas, sobras e posição de etiquetas.
5. Comparar com um programa de referência gerado pelo próprio iCut para exatamente as mesmas peças e configurações.
6. Bloquear emissão de programa operacional diante de qualquer divergência, comando desconhecido ou contagem de peças incompleta.
7. Somente após teste documental e revisão por profissional habilitado, elaborar procedimento separado de homologação de máquina, seguindo fabricante e segurança da operação.

**Não executar binários Java do arquivo enviado nem armazenar arquivos dos clientes no GitHub.**
