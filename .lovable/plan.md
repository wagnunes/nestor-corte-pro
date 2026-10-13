# Cores e texturas mais fiéis no Ambiente 3D

## O que foi confirmado
- A importação atual usa uma pequena paleta fixa e aproximações pelo nome do material; não lê cores ou imagens originais do projeto.
- O visualizador desenha as peças com cores lisas, sem imagens de textura. A iluminação atual também escurece as faces.
- O catálogo de Texturas possui cor e imagem por material, mas não é utilizado pelo Ambiente 3D.

## Ajustes propostos
1. **Priorizar o material original:** verificar os recursos presentes no `.promob` e aproveitar cores e imagens quando estiverem realmente disponíveis e vinculadas ao material. Não inventar tons pelo nome.
2. **Usar o catálogo cadastrado:** quando o arquivo não fornecer a aparência, buscar a textura correspondente pelo nome normalizado do material, ignorando apenas acentos, maiúsculas, espaços extras e espessura final. Correspondências ambíguas não serão escolhidas automaticamente.
3. **Aplicar texturas nas peças:** preservar proporção e orientação dos veios, sem esticar uma imagem sobre todas as faces. Utilizar a cor cadastrada quando não houver imagem; materiais sem referência terão aparência neutra e indicação de ausência.
4. **Corrigir a apresentação das cores:** ajustar a iluminação e o tratamento de cor para manter volume sem escurecer excessivamente os brancos ou alterar os tons dos materiais. O destaque azul, o raio-X e a cor por peça continuam funcionando.
5. **Manter a aparência no link público:** os novos links devem levar a aparência resolvida do projeto, sem expor o catálogo privado nem depender de endereços temporários de imagens. Links antigos continuarão compatíveis; para receber as novas texturas, será necessário gerar outro link.

## Conferência
- Comparar materiais claros, escuros e madeirados com as respectivas referências disponíveis no arquivo ou catálogo.
- Verificar importação, seleção, raio-X, vista explodida e compartilhamento no Ambiente 3D e no celular.
- Conferir falhas de imagem e materiais sem correspondência, sem impedir a visualização do projeto.

## Detalhes técnicos
- Centralizar a resolução da aparência por material, preservando a geometria, os identificadores e as medidas importadas.
- Ampliar os dados opcionais da cena e o renderizador existente para suportar texturas com coordenadas próprias das faces, carregamento limitado e liberação dos recursos gráficos.
- Aproveitar `materialKey()` para correspondências exatas com o catálogo. Validar formato e tamanho dos recursos transportados pela cena compartilhada; não publicar URLs assinadas do catálogo.
- Não alterar Nesting, DXF, CNC, etiquetas ou os registros originais das texturas.

**Limite:** fidelidade depende da referência disponível e da tela utilizada; sem imagem ou cor original/cadastrada, não é possível garantir o tom real do material.