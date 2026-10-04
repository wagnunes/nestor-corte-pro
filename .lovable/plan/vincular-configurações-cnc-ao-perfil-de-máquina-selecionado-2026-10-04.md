# Vincular configurações CNC ao perfil de máquina selecionado

## Resultado
- Ao selecionar um perfil na coluna esquerda, as configurações da coluna direita passam a mostrar os dados **daquele perfil**: máquina, pós-processador, ponto zero, parâmetros, rampas e ferramentas por camada/operação. A lista de ferramentas da coluna esquerda pertence ao mesmo perfil selecionado.
- Cada alteração nessas configurações é salva automaticamente no perfil escolhido e aplicada ao projeto aberto. Trocar de perfil carrega seus valores próprios sem misturar dados do perfil anterior; a simulação e a exportação usam o perfil aplicado.
- Perfis vazios podem ser selecionados e configurados: começam com os padrões do sistema, sem copiar silenciosamente os dados de outra máquina; a primeira alteração os preenche. O autor do projeto permanece específico do projeto, não do perfil.
- A interface indica claramente qual perfil está selecionado e se há um perfil em edição. Sem perfil selecionado, mantém-se a configuração atual do projeto, mas as alterações não são atribuídas a nenhum perfil até que um seja escolhido.
- Renomear, duplicar, excluir e criar perfis continuam disponíveis. Excluir o perfil selecionado deixa a configuração já aplicada no projeto, mas desativa a associação automática.

## Detalhes técnicos
- Centralizar as mudanças de CNC da tela (campos, importação de .pp/.vtdb, conjuntos de ferramentas e ponto zero) em uma rotina que atualiza o projeto e, se houver perfil selecionado, grava a mesma configuração no perfil por ID; evitar gravação na mera troca de perfil.
- Reutilizar `applyProfile`/`fillProfile`, com inicialização isolada para perfis vazios e compatibilidade com perfis salvos anteriormente. Manter o vínculo por ID enquanto a tela estiver aberta; não inferir apenas pelo nome da máquina.
- Simplificar o modo manual `Editar`/`Salvar alterações`/`Cancelar` para que não haja duas regras concorrentes de gravação; atualizar os campos numéricos ao trocar de perfil, inclusive os que hoje usam valor inicial não controlado.
- Preservar a geração do .TAP, validações, a persistência de projeto e os conjuntos de ferramentas independentes; só alterar a associação das configurações aos perfis.
- Testar alternância entre dois perfis, gravação automática de campos e ferramentas, perfil vazio, e isolamento entre perfis; conferir também ponto zero e pós na simulação/exportação.
