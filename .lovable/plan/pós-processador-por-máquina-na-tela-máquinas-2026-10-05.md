# Pós-processador por máquina na tela Máquinas

## Resultado

- Na tela **Máquinas**, o formulário de cadastro/edição de marca ganha um campo para enviar o arquivo de pós-processador (`.pp`) daquela máquina.
- O cartão da marca exibe o nome do pós salvo (ou "Sem pós-processador") e permite trocar ou remover o arquivo.
- Ao **aplicar um perfil** dessa marca na aba Configurações CNC / Pós-processador, o pós da marca é registrado no projeto e ativado automaticamente — sem precisar importar o `.pp` de novo.
- Perfis sem pós associado continuam funcionando como hoje (Raizen padrão ou pós já ativo no projeto).

## Detalhes técnicos

- **Banco (Supabase)**: migração adiciona colunas `post_name` (texto, nulo) e `post_source` (texto, nulo) à tabela `machine_brands`; RLS por `user_id` já existente cobre as novas colunas.
- **`machine-brands.ts`**: `MachineBrand` passa a carregar `post_name`/`post_source`; `fetchMachineBrands` seleciona as novas colunas.
- **`maquinas.tsx`**: campo de upload de `.pp` no formulário (leitura como texto, limite de tamanho, validação com `parseVectricPp` antes de salvar — arquivo inválido é rejeitado com mensagem clara); exibição do nome do pós no cartão; botão para remover o pós.
- **Aplicação no CNC (`cnc.tsx`)**: ao aplicar um perfil com `brandId` cuja marca tem `post_source`, o sistema cria/atualiza a entrada em `customPosts` do projeto (nome = `post_name`) e define `activePostId`; se o pós já existir no projeto com o mesmo conteúdo, apenas reativa. Perfis fixos de código (Raizen, Mach Duo, Etools) não recebem pós por essa tela.
- **Validações**: projeto salvo mantém o pós em `customPosts` (regra já existente); exportação continua usando a extensão do pós ativo (`FILE_EXTENSION`).
- Testes: parsing/validação do `.pp` no cadastro e aplicação do pós ao perfil; suíte existente deve continuar passando.
