# QR code nas etiquetas + cabeçalho só com o número da chapa

## Objetivo
1. Cada etiqueta ganha um QR code que o operador escaneia para ver os dados da peça e da chapa.
2. O cabeçalho da etiqueta passa a mostrar apenas o número sequencial da chapa em negrito (ex.: "01"), sem a descrição do material.

## QR code

- **Conteúdo:** texto estruturado com os dados da etiqueta — cliente, projeto, chapa (nome completo), código da instância (ex.: 2.S), peça (código/nome), medidas (C x L x E) e material. Funciona em qualquer leitor de QR, sem internet e sem depender do app publicado.
- **Geração offline:** novo módulo `src/lib/cnc/qr.ts` com gerador de QR em SVG próprio (modo byte, correção de erro nível M, determinístico), seguindo o mesmo padrão do código de barras Code 128 já embutido em `labels.ts`. Nenhum serviço externo e nenhuma dependência nova.
- **Posição:** canto inferior direito da etiqueta, ao lado do código de barras, com tamanho proporcional à etiqueta física. Respeita os deslocamentos X/Y configuráveis (novo elemento "qrcode" em `LabelElement`).
- **Controle de visibilidade:** novo campo "qrcode" em `LABEL_FIELDS` / `visibleFields`, ligado por padrão, com opção de desligar na tela de Etiquetas (mesmo padrão dos demais campos).
- Prévia e impressão (bobina e A4) usam o mesmo SVG — sem divergência.

## Cabeçalho da chapa

- `sheetLabelParts` em `labels.ts` passa a renderizar apenas o número sequencial extraído do nome da chapa (ex.: "MDF Branco 01" → "01"), em negrito.
- Sem número reconhecível, mostra o nome completo como fallback.
- O campo lateral "Chapa: material" permanece como está.

## Detalhes técnicos

- `src/lib/cnc/qr.ts` (novo): codificador QR byte-mode, EC nível M, seleção automática de versão (1–10 conforme tamanho do texto), máscara fixa, saída em `<rect>` SVG com quiet zone.
- `src/lib/cnc/labels.ts`: `LabelData` ganha `qrPayload` montado em `buildLabels`; `labelSvg` desenha o QR via novo elemento/campo "qrcode"; cabeçalho usa só o número.
- `src/routes/_authenticated/etiquetas.tsx`: toggle "QR code" nas opções de campos visíveis e suporte a offset X/Y do QR (mesmo padrão dos outros elementos).
- Testes: `qr.test.ts` (capacidade, determinismo, módulos válidos) e ajuste em `labels.test.ts` (cabeçalho só com número; QR presente/ausente conforme visibilidade).

## Validação

- `bunx vitest run src/lib/cnc` e `bunx tsgo --noEmit -p .` limpos.
- Conferência visual na tela Etiquetas: QR legível no zoom e cabeçalho só com o número.
