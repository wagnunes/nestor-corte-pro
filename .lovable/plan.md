# Restaurar os logos dos perfis de máquina

## Resultado
- Os perfis Raizen e Mach Duo voltam a mostrar seus respectivos logos no topo do cartão, inclusive quando o nome salvo inclui uma descrição adicional (por exemplo, “Raizen MDF 15mm”).
- Outros perfis permanecem sem logo, evitando associar uma imagem à máquina errada. O destaque “Em uso” e os controles existentes continuam intactos.

## Diagnóstico confirmado
- As duas imagens continuam disponíveis na prévia (resposta 200).
- Hoje o logo só é exibido quando o nome do perfil corresponde **exatamente** a “RAIZEN MACHINE” ou “MACH DUO”. Perfis salvos com nomes diferentes não recebem imagem. Como os perfis ficam no navegador do usuário, o nome exato dos perfis afetados ainda precisa ser conferido na tela; essa é a causa provável, não confirmada para os dados específicos do usuário.

## Implementação e conferência
1. Conferir os nomes exibidos nos cartões afetados e o carregamento das imagens na tela, quando houver sessão disponível.
2. Tornar a associação tolerante a descrições adicionais, mantendo correspondência explícita com as marcas Raizen e Mach Duo, sem mudar dados salvos nem os arquivos CNC.
3. Conferir cartões com nome padrão, nome descritivo e nome sem marca; verificar também que os botões e o destaque de seleção permanecem funcionais.

## Detalhes técnicos
- Ajustar somente a lógica de associação e, se necessário, a apresentação dos cartões em `src/routes/_authenticated/cnc.tsx`.
- Adicionar cobertura para nomes comuns de perfis e nomes sem correspondência. Validar a compilação e, se possível, o resultado visual na prévia autenticada.
