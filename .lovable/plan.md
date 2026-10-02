# Fazer as texturas aparecerem no Nesting (renomeando as texturas)

## O que muda
1. **Ignorar a espessura no nome do material:** "Madeiras Bold Carvalho Mel 15mm" e "Madeiras Bold Carvalho Mel 18mm" passam a usar a mesma textura, chamada "Madeiras Bold Carvalho Mel". Isso vale para "15mm", "18 mm", "15,4mm" e outras escritas parecidas no fim do nome. Fora isso, o nome continua tendo que ser exato (só acentos, maiúsculas e espaços extras são ignorados).
2. **Renomear texturas:** hoje a tela Texturas não deixa editar. Cada cartão ganha um botão "Editar", que preenche o formulário com nome, fabricante, categoria, veio e cor, e deixa trocar a foto se você quiser.
3. **Ajuda para acertar o nome:** na tela Texturas aparece a lista dos materiais do projeto aberto, já sem a espessura, marcando quais têm textura e quais ainda não têm. Um clique copia o nome certo para o campo Nome.

Você vai precisar renomear as duas texturas já cadastradas. "carvalho_mel_bold" passa a se chamar "Madeiras Bold Carvalho Mel". Para "arauco_acacia_carmel_trend" não achei nenhum material com esse nome no projeto; o mais parecido é "Carvalho Americano Trend", mas pode ser outro padrão.

## Detalhes técnicos
- `material-textures.ts`: `materialKey()` remove o sufixo de espessura (`/\s*\d+([.,]\d+)?\s*mm$/i`); Nesting e cadastro usam a mesma função.
- `texturas.tsx`: modo de edição com mutation de update (troca de imagem opcional, apaga a imagem antiga do Storage depois de enviar a nova), lista de materiais do projeto atual pela store e checagem de nomes repetidos.
- Fundo da chapa e exportações não mudam.
