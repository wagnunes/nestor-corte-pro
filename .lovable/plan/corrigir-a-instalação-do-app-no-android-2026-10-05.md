# Corrigir a instalação do app no Android

## O que foi encontrado
No site publicado, o arquivo de instalação, os ícones e o service worker carregam normalmente. O problema está na lista de arquivos que o service worker tenta guardar: todos os 76 endereços começam com `client/` (ex.: `client/icons/icon-192.png`) e retornam 404 no site publicado.

Quando um desses arquivos falha, o service worker não termina de instalar. O app fica sem service worker ativo, e o Chrome no Android não oferece "Instalar app", ou só cria um atalho comum.

## Correção
- Remover o prefixo `client/` dos endereços gerados, para que apontem para os arquivos reais (`/icons/...`, `/assets/...`).
- Não mudar telas, login, dados nem layout.

## Verificação
- Depois de publicar, conferir que todos os endereços do service worker retornam 200.
- No Playwright, emulando um celular Android no site publicado, confirmar que o service worker fica ativo e que o manifest é aceito.
- Depois, você instala pelo menu do Chrome no celular (Instalar app).

## Detalhes técnicos
- `vite.config.ts`, em `VitePWA.workbox`: adicionar `modifyURLPrefix: { "client/": "" }`. O build do Nitro gera os arquivos estáticos em `.output/public/client` mas os serve na raiz. Também conferir se `workbox-*.js` é servido na raiz.
- Se o prefixo variar, usar `manifestTransforms` para remover qualquer segmento inicial `client/`.
