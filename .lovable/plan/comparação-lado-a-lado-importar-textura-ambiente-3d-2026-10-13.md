# Comparação lado a lado + importar textura (Ambiente 3D)

## O que você verá
1. **Comparar antes de salvar**
   - No painel "Calibrar material", os ajustes viram um rascunho: nada é salvo enquanto você mexe.
   - Prévia lado a lado com duas amostras do material: **Original** (sem ajustes) e **Calibrado** (com os ajustes), usando a mesma textura e o mesmo veio.
   - O 3D principal mostra o rascunho ao vivo, com a opção "Ver original" para alternar.
   - Botões **Salvar calibração** (grava no projeto) e **Descartar** (volta ao que estava salvo). Ao trocar de material com alterações pendentes, aparece um aviso.

2. **Importar textura**
   - Botão "Importar textura" no mesmo painel: escolha uma imagem JPG, PNG ou WEBP (até 8 MB) para o material selecionado, com direção do veio e cor média.
   - A imagem vai para o catálogo de texturas que já existe (o mesmo da tela Texturas), com o nome exato do material, e passa a valer também no Nesting.
   - Se o material já tiver textura no catálogo, você confirma antes de substituir.
   - A cena aplica a nova textura na hora, sem precisar reimportar o .promob. Os links para o montador gerados depois já levam a nova textura.

## Regras
- Só a aparência muda. Peças, nesting, DXF, .TAP e etiquetas ficam iguais.
- Não há cor inventada: a cor média vem da própria imagem, e você pode editá-la.

## Detalhes técnicos
- Estado `draft` local em `ambiente-3d.tsx`. O visualizador recebe `{...salvas, [chave]: draft}` (ou as salvas no modo "Ver original"). `saveCalibration` só é chamado em Salvar.
- Componente `CalibrationSwatch`: desenha a amostra num canvas 2D com a mesma fórmula do shader (`applyCalibration` por pixel, mais a escala e a rotação do UV), em duas colunas.
- Importação: reaproveita o fluxo de upload de `texturas.tsx` (bucket privado `textures` + linha em `material_textures` com o nome exato do material), extraído para um helper compartilhado `uploadMaterialTexture` em `material-textures.ts`. Depois, `resolveSceneAppearance` roda de novo na cena atual com o catálogo atualizado.
- Testes: média de cor e que o rascunho não seja salvo antes de Salvar.
