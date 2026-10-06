# QR Code Pix na tela Minha Assinatura

## Objetivo
Cada empresa vê, na tela **Minha assinatura**, um QR Code Pix com o valor do plano dela, pronto para o cliente pagar com o celular. O superadministrador define a chave Pix de recebimento no Painel da Plataforma. Sem integração com banco nesta etapa — o pagamento continua sendo confirmado manualmente pelo botão "Registrar Pix" já existente.

## Como vai funcionar

### 1. Dados Pix por empresa (banco de dados)
- Nova migração: coluna `pix jsonb` na tabela `organizations`, guardando `key` (chave Pix), `name` (nome do recebedor) e `city` (cidade) — campos exigidos pelo padrão Pix do Banco Central.
- Somente o superadministrador consegue gravar esses dados (a tabela já restringe escrita a ele); a empresa apenas lê.

### 2. Painel da Plataforma (`/plataforma`)
- No modal "Personalizar" de cada empresa, nova seção **Pagamento Pix** com os campos: chave Pix, nome do recebedor e cidade.
- Salvar grava os dados junto com as demais personalizações da empresa (server function `platformUpdateOrg` ampliada).

### 3. Tela Minha assinatura (`/assinatura`)
- Nova seção **Pagamento via Pix** exibida quando a empresa tem chave Pix configurada:
  - QR Code gerado no navegador a partir do payload Pix "copia e cola" (padrão BR Code/EMV do Banco Central), com o **valor mensal do plano** da empresa preenchido.
  - Código "copia e cola" em texto com botão **Copiar**.
  - Texto de orientação: após pagar, informar o comprovante para liberação.
- Se a empresa não tem chave Pix configurada, a seção não aparece (nada quebra).

### 4. Geração do QR Code
- Nova biblioteca `qrcode` (renderiza o QR em canvas/SVG no navegador, sem serviço externo).
- Novo módulo `src/lib/pix.ts` com a montagem do payload BR Code (EMV): chave, valor, nome e cidade, com CRC16 — função pura e testável.
- Teste unitário validando o payload gerado (formato, valor, CRC).

## Fora de escopo (etapas futuras)
- QR Code dinâmico com txid/conciliação automática (exigiria gateway Pix API).
- Confirmação automática do pagamento — continua manual pelo Painel da Plataforma.

## Verificação
- Typecheck + testes do novo módulo Pix.
- Como o projeto usa Supabase externo, a validação visual final (QR escaneável) fica para você: configure uma chave Pix em uma empresa de teste no Painel da Plataforma e abra Minha assinatura com a conta dela.
