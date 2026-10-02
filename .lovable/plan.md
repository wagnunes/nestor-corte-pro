# Fazer as texturas aparecerem no Nesting

## Causa confirmada
As texturas só aparecem quando o nome cadastrado é exatamente igual ao material da peça. Hoje os nomes não batem:
- Texturas cadastradas: "arauco_acacia_carmel_trend", "carvalho_mel_bold" (nomes de arquivo).
- Materiais das peças: "Madeiras Bold Carvalho Mel 15mm", "Carvalho Americano Trend 18mm", "Branco TX 15mm"...

Além do nome diferente, os materiais incluem a espessura ("15mm"), que nunca faz parte do nome da textura.

## O que muda
1. Comparação de nomes mais tolerante, sem adivinhar:
   - ignorar a espessura no fim do material ("15mm", "18 mm", "15,4mm");
   - tratar "_" e "-" como espaço;
   - aceitar as mesmas palavras em outra ordem ("carvalho mel bold" = "Madeiras Bold Carvalho Mel" só se todas as palavras da textura estiverem no material).
   - Se mais de uma textura servir para o mesmo material, vence a que tiver mais palavras em comum; empate continua sem textura (nunca escolher ao acaso).
2. Na tela Texturas, mostrar abaixo de cada cartão quais materiais do projeto aberto usam aquela textura, e listar os materiais do projeto que ainda estão sem textura — assim você sabe o que cadastrar ou renomear.
3. No Nesting, um aviso discreto "N materiais sem textura" ao lado do botão Texturas.

Observação: "arauco_acacia_carmel_trend" não corresponde a nenhum material atual (o mais próximo é "Carvalho Americano Trend", que é outro padrão), então continuará sem aparecer até existir um material com esse nome.

## Detalhes técnicos
- `material-textures.ts`: nova `materialTokens()` (normaliza acentos, separadores, remove sufixo de espessura) e `matchTexture(material, textures)` por subconjunto de tokens com desempate por quantidade.
- `NestingCanvas.tsx`: trocar `texturesByName.get(materialKey(...))` por `matchTexture` memorizado por material.
- `texturas.tsx`: lê os materiais das peças do projeto atual (store) para o painel de correspondência.
- Exportações e fundo da chapa sem alteração.
