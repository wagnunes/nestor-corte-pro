# Revisão: restauração do perfil MACH DUO

## O que aconteceu

O perfil permanente MACH DUO sumiu da aba Configurações CNC / Pós-processador depois de uma exclusão.

## Causa confirmada

- Em `src/lib/cnc/cnc/profiles.ts`, a função `ensureBuiltinProfiles` considerava o perfil fixo como "presente" quando existia **qualquer** perfil da mesma marca (ex.: "Mach Duo - MDF 18mm" marcado como permanente), mesmo com o cartão fixo `builtin-mach` excluído.
- Resultado: ao excluir o cartão fixo havendo outro perfil da marca, ele não era recriado no carregamento seguinte.

## Correção aplicada

- `ensureBuiltinProfiles` agora reconhece o perfil fixo **somente pelo id** (`builtin-raizen`, `builtin-mach`, `builtin-etools`). Outro perfil da mesma marca não impede mais a recriação do cartão fixo.
- `loadProfiles()` e `saveProfiles()` já chamam essa garantia, então o MACH DUO reaparece automaticamente ao abrir a aba Configurações CNC — vazio, com o logo, pronto para nova configuração.
- A exclusão de marca na tela Máquinas continua apenas removendo o vínculo de permanência dos perfis daquela marca, sem afetar os fixos de código.

## Testes

- Novo teste: "recria o perfil fixo excluído mesmo havendo outro perfil da mesma marca" — salva um perfil extra da marca Mach, exclui o fixo e confirma que ambos voltam na lista.
- Resultado: 6/6 testes de perfis passando; verificação de tipos (tsgo) limpa.

## Verificação pendente

- Sem sessão autenticada na prévia, a conferência visual fica com você: abrir a aba Configurações CNC / Pós-processador e confirmar que o cartão MACH DUO aparece com o logo e "Sem configuração salva".
