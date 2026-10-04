# Perfis de máquina permanentes

## Resultado

- Os perfis de máquina (Raizen e Mach Duo) passam a ser permanentes: aparecem sempre na aba Configurações CNC / Pós-processador, mesmo sem nenhuma configuração salva, e nunca podem ser excluídos.
- O que pode ser excluído é apenas a **configuração** salva dentro do perfil. Ao excluir, o perfil permanece no lugar, vazio, pronto para receber uma nova configuração.
- Cada marca pode ter **mais de um perfil/configuração** (ex.: "Raizen MDF 15mm" e "Raizen MDF 18mm" convivem como cartões separados sob a mesma marca).
- Perfis vazios mostram o logo da marca e um aviso "Sem configuração salva", com atalho para salvar a configuração atual nele.

## Implementação

1. **Perfis fixos por marca**: criar os dois perfis de marca (Raizen, Mach Duo) como entradas permanentes, criados automaticamente na primeira vez que a tela abre e recriados se ausentes. Eles não têm botão de excluir.
2. **Excluir = limpar configuração**: nos perfis permanentes, o botão de excluir passa a se chamar "Limpar configuração" e esvazia as ferramentas/parâmetros salvos, mantendo o perfil. Perfis extras criados pelo usuário (fora das marcas fixas) continuam podendo ser excluídos por inteiro.
3. **Múltiplos perfis por marca**: ao salvar a configuração atual, o usuário escolhe em qual perfil gravar (ou cria um novo nome sob a marca). O logo continua sendo resolvido pela marca do nome, como hoje.
4. **Estado vazio**: perfil sem configuração mostra o logo, o nome e "Sem configuração salva — ajuste as ferramentas e salve"; o botão Aplicar fica desabilitado.

## Detalhes técnicos

- `src/lib/cnc/cnc/profiles.ts`: marcar perfis de marca com `brand: "raizen" | "mach"` e `builtin: true`; `loadProfiles()` garante a presença dos dois perfis fixos (sem sobrescrever configurações existentes); nova função `clearProfileSettings()` que esvazia a configuração mantendo o perfil.
- `src/routes/_authenticated/cnc.tsx`: ocultar o botão de excluir nos perfis fixos (mostrar "Limpar configuração" quando houver configuração); desabilitar Aplicar em perfil vazio; manter destaque "Em uso", ponto zero padrão e logos.
- Migração suave: perfis já salvos no navegador continuam válidos; os fixos são apenas acrescentados se faltarem.
- Testes: cobrir garantia dos perfis fixos no carregamento, limpeza de configuração sem remover o perfil e coexistência de vários perfis da mesma marca.
