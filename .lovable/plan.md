# Textura do miolo do MDF no Nesting 3D

## O que muda
- Aplicar a imagem anexada ao miolo exposto no **3D Realista**: bordas cortadas, paredes e fundos de furos, rasgos e rebaixos.
- Preservar as texturas das faces revestidas e o fundo neutro da chapa.
- Usar a textura no estilo **Texturizado**; no estilo **Sólido**, usar o tom médio da imagem (**#CDA884**). Manter o estilo Aramado.
- Se a imagem não carregar, mostrar automaticamente essa mesma cor sólida, sem interromper o visor.

## Detalhes técnicos
- Registrar a imagem anexada como recurso do aplicativo pelo Lovable Assets, sem depender do catálogo privado de materiais.
- Aplicar ao material de miolo já separado na geometria do Nesting 3D, substituindo o marrom escuro atual.
- Ajustar as coordenadas da textura nas paredes e nos fundos para manter o padrão proporcional em milímetros, sem esticar a imagem conforme a espessura ou a rotação da peça.
- Usar textura de cor em sRGB, acabamento fosco e liberar os recursos ao fechar o visor.
- Não alterar dimensões, profundidades, encaixe, etiquetas, DXF ou .TAP. O Ambiente 3D e o link público permanecem fora desta alteração.

## Conferência
- Conferir bordas, furos cegos, passantes e rasgos em uma peça de teste ampliada.
- Verificar os três estilos e simular falha no carregamento para conferir a cor alternativa.
- Executar os testes da geometria para garantir que a alteração seja apenas visual.