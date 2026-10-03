# Exportar .TAP com outros pós-processadores (arquivos .pp do Vectric)

## Objetivo
Aceitar qualquer pós-processador no formato Vectric/Aspire (.pp), como o TURBO_DUO_DNA_ASPIRE.pp, e gerar o arquivo da máquina seguindo exatamente os blocos desse pós. O Raizen Solid TAF continua disponível como padrão.

## O que muda para o usuário
1. **Importar .pp** (guia Configurações CNC / Pós-processador) passa a aceitar qualquer pós do Vectric. O sistema lê o arquivo, mostra o nome, a extensão de saída (.tap, .nc, .cnc...) e quais blocos foram reconhecidos.
2. **Lista de pós-processadores**: Raizen Solid TAF (embutido) + os pós importados, salvos no projeto. O escolhido é usado na exportação; cada perfil de máquina pode guardar o seu.
3. Se o pós não tiver um bloco obrigatório (por exemplo, arco ou troca de ferramenta) ou usar uma variável que o sistema não sabe preencher, a importação avisa claramente e a exportação fica bloqueada — nada de arquivo perigoso.
4. A prévia animada, a validação e o "Exportar todas" funcionam com o pós escolhido; o nome do arquivo usa a extensão do pós.

## Regras preservadas
- Geometria, ordem de usinagem, ponto zero, rampas, duas passagens e compensações não mudam: só a escrita das linhas muda.
- O .TAP continua vindo do nesting, nunca do DXF.
- Projetos sem pós importado continuam saindo com Raizen idêntico ao atual (teste de regressão com CHAPA_001.tap).

## Detalhes técnicos
- Novo `src/lib/cnc/cnc/vectric-pp.ts`: parser do formato .pp (`POST_NAME`, `FILE_EXTENSION`, `LINE_ENDING`, `LINE_NUMBER_START/INCREMENT/MAXIMUM`, `VAR` com formato/escala como `[X|A|X|1.3]`, blocos `begin HEADER / FOOTER / RAPID_MOVE / FIRST_FEED_MOVE / FEED_MOVE / FIRST_CW_ARC_MOVE / CW_ARC_MOVE / CCW_ARC_MOVE / TOOLCHANGE / NEW_SEGMENT / PLUNGE_RATE_CHANGE / FEED_RATE_CHANGE`, modos `A`/`C` (sempre/só quando muda), `ARC_CENTRE_MODE INCREMENTAL|ABSOLUTE`). Gera um objeto que implementa a interface `PostProcessor` existente.
- Variáveis suportadas: N, X, Y, Z, I, J, F/FC/FP, S, T, TOOLNAME, TOOL_DIA, SAFEZ, XH/YH/ZH, XMIN/XMAX/YMIN/YMAX/ZMIN/ZMAX, FILENAME, DATE/TIME, comentários. Desconhecidas → erro na importação.
- `PostProcessor` ganha os pontos que hoje são fixos do Raizen (rampa/mergulho, extensão, numeração); `RaizenPostProcessor` adapta-se sem mudar a saída.
- `CncSettings.postProcessor` vira string; novo `CncSettings.customPosts: { id, name, source }[]` (texto original do .pp, salvo no projeto no Supabase) e `activePostId`. Perfis de máquina guardam `postId`.
- `cnc-exporter.ts` resolve o pós ativo; `sheetTapName` usa a extensão do pós; `tap-validator.ts` valida estrutura genérica (cabeçalho/rodapé presentes, sem NaN, arcos com I/J) e as regras específicas do Raizen só quando ele está ativo.
- `cnc.tsx`: importação com relatório, seletor de pós, excluir pós importado.
- Testes: parser com um .pp de exemplo (Mach3-like e o TURBO_DUO_DNA enviado, se o usuário anexar), regressão Raizen byte a byte, variáveis desconhecidas bloqueiam.

## Pendente do usuário
- Anexar o arquivo TURBO_DUO_DNA_ASPIRE.pp para servir de teste real.
