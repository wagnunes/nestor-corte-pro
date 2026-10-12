# Etiquetas: logo, QR Code e código de barras maiores e ajustáveis

## Resultado esperado
Na Configuração da etiqueta, o usuário define o tamanho (em mm) do logo, do QR Code e do código de barras. Os tamanhos ficam maiores que os atuais por padrão, entram na prévia, no HTML baixado e na impressão/PDF, e são salvos junto com os perfis de etiqueta e a última configuração usada.

## Tamanhos novos por padrão (etiqueta de 100 mm de largura)
- Logo: largura de ~15/22 → **22 mm** (campo de largura e altura, altura acompanha a proporção da imagem).
- QR Code: ~15 → **20 mm** de lado.
- Código de barras: ~31 x 8,8 → **36 x 10 mm** (largura x altura).

## Implementação
1. **`src/lib/cnc/labels.ts`**
   - Estender `LabelOptions` com `sizes?: { logo?: { w, h }; qrcode?: number; barcode?: { w, h } }`, sempre em milímetros, com os novos padrões quando ausente (compatível com perfis antigos).
   - Converter mm para unidades do SVG por `W / widthMm` (escala igual aos offsets existentes).
   - O bloco QR + código de barras continua ancorado à direita (borda direita em W − 70); o QR fica acima do código, alinhado à esquerda do mesmo bloco, e o código de barras cresce para cima a partir do rodapé.
   - Recalcular a largura da caixa do croqui a partir do tamanho real do bloco, para que contorno, cotas e siglas das fitas nunca sobreponham o QR/código de barras.
   - Logo: manter `preserveAspectRatio="xMidYMid meet"` dentro da largura/altura configuradas e o limite de altura disponível abaixo do croqui.
2. **`src/routes/_authenticated/etiquetas.tsx`**
   - Nova seção "Tamanhos (mm)" na Configuração da etiqueta, com controles numéricos: logo (largura/altura), QR (lado) e código de barras (largura/altura); limites mínimos/máximos coerentes com a etiqueta (ex.: nada maior que 60% da largura).
   - Incluir os valores em `LabelProfileConfig` (perfis salvos) e na última configuração usada; configurações antigas sem os campos ganham os padrões novos.
   - Passar os valores no objeto `options` usado pela prévia, pelo HTML baixado e pela impressão.
3. **Testes** (`src/lib/cnc/labels.test.ts`)
   - Padrões novos quando `sizes` não é informado.
   - Tamanhos explícitos aparecem no SVG (largura/altura em unidades convertidas) e são iguais na prévia e no HTML de impressão.
   - Croqui encolhe corretamente quando o bloco QR/código de barras aumenta.

## Validação
- `bunx vitest run src/lib/cnc` e typecheck.
- Conferir na tela Etiquetas: aumentar cada tamanho na prévia, salvar/aplicar perfil e imprimir (prévia = impressão).
