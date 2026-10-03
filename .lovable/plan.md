# Nova guia de Configurações CNC / Pós-processador na tela CNC

## Objetivo
Reorganizar a tela "Exportar para CNC" em guias (abas), separando a simulação/exportação das configurações de CNC e pós-processador, que hoje ocupam a coluna direita.

## Estrutura proposta
Duas guias no topo da tela CNC:

1. **Simulação e exportação** (guia inicial)
   - Console de simulação em largura total (sem coluna lateral): seleção de chapa, resumo de operações, ferramentas, movimentos, validação, prévia animada e botões EXPORTAR TAP / Exportar todas (ZIP).
   - Aviso visível quando o nesting estiver desatualizado.

2. **Configurações CNC / Pós-processador**
   - Todo o conteúdo atual da coluna direita, organizado em seções:
     - Perfis de máquina (salvar, aplicar, excluir, ponto zero padrão por perfil)
     - Parâmetros gerais (nome da máquina, pós, unidade, ponto zero da chapa, autor, Z seguro, Z de troca, sobrecorte, compensação de recorte interno)
     - Rampa suave e peças pequenas (duas passagens)
     - Banco de ferramentas (tabela editável, adicionar, importar .vtdb)
     - Ferramenta por camada da chapa + furo Ø35
     - Padrão por tipo de operação (fallback)
   - Layout em grade de duas colunas em telas largas, aproveitando a largura total liberada.

## Regras preservadas
- Nenhuma alteração na geração do .TAP, no pós-processador, na simulação ou nas exportações — apenas reorganização visual.
- As configurações continuam salvas no projeto e nos perfis de máquina exatamente como hoje; trocar de guia não perde edições.
- A seleção de chapa e o estado da simulação permanecem ao alternar entre as guias.
- Tema escuro e tokens atuais mantidos; console claro da simulação preservado.

## Detalhes técnicos
- Apenas `src/routes/_authenticated/cnc.tsx`: estado `tab: "simulacao" | "configuracoes"` com botões de guia estilizados pelos tokens existentes; o conteúdo do `<aside>` atual move para a guia de configurações (em grade responsiva), e o `<section>` do console ocupa a largura total na guia de simulação.
- Sem novas rotas, sem mudanças em `cnc-exporter`, `tap-generator` ou tipos.
- Verificação: `bunx tsgo --noEmit -p .`, testes existentes e build.
