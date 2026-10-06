# Pós TURBO_DUO_DNA_ASPIRE embutido para as máquinas Mach Duo

O arquivo enviado é igual ao pós que já usamos nos testes. Ele passa a vir pronto no sistema, como o Raizen, sem precisar importar.

## O que o usuário verá
- Na lista de pós-processadores da tela CNC aparecem dois pós embutidos: **Raizen Solid TAF** e **TURBO_DUO_DNA_ASPIRE (Mach Duo)**. Os dois ficam marcados como "embutido" e não podem ser excluídos.
- Ao escolher um perfil Mach Duo (o perfil fixo "MACH DUO" ou qualquer perfil cujo nome comece com "Mach Duo"), o pós TURBO_DUO é ativado sozinho.
- Os arquivos saem em `.tap`, com numeração N0, N10, N20…, coordenadas negativas a partir do canto escolhido como ponto zero, M6/M3 na troca de ferramenta e rodapé com M5, G53 Z0, M702, M704 e M30, exatamente como no arquivo.
- Projetos que já importaram esse `.pp` continuam funcionando. A cópia importada fica na lista e o pós embutido passa a ser o recomendado.
- Raizen e os outros perfis não mudam.

## Detalhes técnicos
- Novo `src/lib/cnc/cnc/builtin-posts.ts`: texto do `.pp` embutido (cópia do fixture) e o id fixo `builtin-turbo-duo`, com `negativeCoords: true`.
- `resolvePost` (cnc-exporter.ts): reconhece o id `builtin-turbo-duo` antes de procurar em `customPosts`.
- `cnc.tsx`: o seletor lista os pós embutidos e depois os importados; o botão de excluir fica escondido para os embutidos.
- Ao aplicar um perfil em que `profileBrand(...) === "mach"` e sem pós próprio da marca, `activePostId = "builtin-turbo-duo"`. Um pós cadastrado para a marca na tela Máquinas continua tendo prioridade.
- Testes: um `.tap` gerado com o pós embutido tem o mesmo texto que o gerado com o `.pp` importado; o perfil Mach Duo ativa o pós embutido; a regressão do Raizen é feita byte a byte.
- Registrar a regra em `src/lib/cnc/AGENTS.md`.
