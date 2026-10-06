# Envio de comprovante Pix pela empresa

## Objetivo
Na tela **Minha assinatura**, a empresa envia o comprovante do Pix (imagem ou PDF). O superadministrador vê os comprovantes pendentes no **Painel da Plataforma**, abre o arquivo e confirma (gerando o lançamento de Pix já existente) ou recusa.

## Como vai funcionar

### Minha assinatura
- Na seção "Pagamento via Pix", botão **Enviar comprovante**: escolhe arquivo (JPG, PNG ou PDF, até 5 MB), valor pago (preenchido com o valor do plano) e observação opcional.
- Nova lista **Comprovantes enviados** com data, valor e situação: Em análise / Aprovado / Recusado (com motivo).
- Qualquer membro admin/usuário pode enviar, mesmo com a assinatura vencida.

### Painel da Plataforma
- Nova seção **Comprovantes pendentes**: empresa, data, valor, botão **Ver arquivo**.
- **Aprovar**: abre o "Lançar Pix" já preenchido (valor, 30 dias, referência = comprovante); ao confirmar, o comprovante vira Aprovado e a assinatura é estendida.
- **Recusar**: pede o motivo, que aparece para a empresa.
- Contador de pendentes nos indicadores do topo.

## Detalhes técnicos
- Migração: tabela `payment_receipts` (organization_id default `user_org_id()`, uploaded_by, amount, note, file_path, status pending|approved|rejected, reject_reason, payment_id, timestamps) com GRANTs, RLS: membros leem/inserem da própria empresa (insert só status pending); superadmin lê/atualiza tudo.
- Bucket privado `payment-receipts`, caminho `{organization_id}/{uuid}.{ext}`; políticas de storage: membro envia/lê na pasta da empresa, superadmin lê tudo. Envio sem exigir assinatura ativa.
- Server fns em `saas.functions.ts`: `listMyReceipts`, `submitReceipt` (registra após upload), `platformListReceipts` (com URL assinada), `platformReviewReceipt` (rejeitar) e `platformRecordPix` ganha `receiptId` opcional para marcar aprovado e ligar `payment_id`.
- Validação de tipo/tamanho no navegador e no servidor.

## Verificação
- Typecheck/build. Teste real de envio fica com você (Supabase externo): envie um comprovante com a conta de uma empresa de teste e aprove no painel.
