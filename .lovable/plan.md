# Logos de fundo nos banners de importação

## Resultado

- No painel principal, o banner **Arquivo CSV (peças)** exibirá o ícone CSV enviado ao fundo; o banner **Arquivo PDF (lista de corte)** exibirá o ícone PDF enviado ao fundo.
- Os banners JSON e RHEX permanecem como estão. Títulos, instruções, botão de seleção e importação por arrastar continuam funcionando.
- Os logos aparecerão discretamente atrás do conteúdo, com tamanho e contraste ajustados para manter os textos legíveis em desktop e celular.

## Prévia esquemática

```text
IMPORTAR ARQUIVOS
┌──────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐
│ Arquivo CSV (peças)  │ │ Arquivo JSON (...)   │ │ Arquivos RHEX (...)  │ │ Arquivo PDF (...)    │
│ Arraste ou selecione │ │ Como está hoje       │ │ Como está hoje       │ │ Tabela # / ...       │
│ [Selecionar]     CSV │ │ [Selecionar]         │ │ [Selecionar]         │ │ [Selecionar]     PDF │
└──────────────────────┘ └──────────────────────┘ └──────────────────────┘ └──────────────────────┘
```

CSV e PDF representam os logos enviados, grandes e discretos ao fundo, sem cobrir o texto. Sua captura é a referência para cores, proporções e conteúdo; a prévia acima apenas indica a posição proposta e não altera o aplicativo antes da aprovação.

## Detalhes técnicos

- Armazenar os dois arquivos enviados como assets do projeto e associá-los às duas instâncias correspondentes de `DropZone` em `ImportPanel.tsx`.
- Renderizar a imagem como camada visual não interativa atrás do conteúdo, sem interferir nos eventos de arrastar/soltar nem no seletor de arquivos; usar os estilos existentes de `.import-dropzone` como base.
- Conferir visualmente os dois banners em larguras desktop e celular, e verificar a escolha de arquivo e o arraste/soltura.
