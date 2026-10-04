# Cabeçalho da etiqueta só com o número da chapa

## Objetivo
O cabeçalho da etiqueta passa a mostrar apenas o número sequencial da chapa em negrito (ex.: "01"), sem a descrição do material. QR code fica fora deste ciclo (adiado pelo usuário).

## Mudanças

- `src/lib/cnc/labels.ts`: `sheetLabelParts` passa a renderizar apenas o número sequencial extraído do nome da chapa (ex.: "MDF Branco 01" → "01"), em negrito. Sem número reconhecível, mostra o nome completo como fallback.
- O campo lateral "Chapa: material" permanece como está.
- Prévia e impressão (bobina e A4) usam o mesmo SVG — sem divergência.
- `src/lib/cnc/labels.test.ts`: ajuste dos testes do cabeçalho (só o número em negrito; fallback sem número).

## Validação

- `bunx vitest run src/lib/cnc` e `bunx tsgo --noEmit -p .` limpos.
- Conferência visual na tela Etiquetas.
