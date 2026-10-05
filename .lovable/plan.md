# Máquina sincronizada com a conta + zoom e formato real no editor de peças

## 1. Máquina selecionada salva na conta
Hoje a escolha fica só neste navegador. Passará a ficar na conta do usuário:
- Ao escolher uma máquina, a escolha é gravada na conta (substitui a anterior); limpar a seleção apaga o registro.
- Ao abrir a tela CNC em qualquer dispositivo, a máquina da conta é restaurada (cartão destacado, configurações, selo da simulação).
- O navegador continua guardando uma cópia para abrir rápido e funcionar sem conexão; a conta prevalece quando disponível.
- Se o perfil não existir no outro dispositivo, procura pelo mesmo nome; se ainda não achar, mostra aviso discreto e não seleciona nada.

Observação: perfis Raizen/Mach Duo/Etools e os cadastrados em Máquinas existem em todos os dispositivos. Perfis criados só localmente (duplicados/salvos no navegador) só serão restaurados onde existirem.

## 2. Editor de peças: zoom e formato real
- Desenhar o contorno real da peça (o mesmo usado no DXF/Nesting), incluindo recortes internos passantes; retângulo apenas quando não houver contorno válido.
- Zoom com roda do mouse (centrado no cursor), arrastar para mover, botões +/−/Ajustar e duplo clique para reenquadrar.
- Furos, canais, cotas e destaque continuam como hoje.

## Detalhes técnicos
- Migração: tabela `user_preferences` (user_id PK, active_machine_profile_id text, active_machine_profile_name text, timestamps) com GRANT a authenticated/service_role, RLS `auth.uid() = user_id`, trigger updated_at.
- `src/lib/user-preferences.functions.ts`: server fns `getUserPreferences` / `setActiveMachineProfile` com `requireSupabaseAuth` (upsert).
- `cnc.tsx`: `setActiveProfile` grava localStorage + server fn; efeito de restauração busca a preferência da conta e aplica após perfis/marcas carregados, com fallback por nome.
- `PieceEditor.tsx` `PieceViewer`: usar `outerContour`/`throughCutouts` de `nesting-shapes.ts` em posição local (rotação 0) como paths SVG; estado de viewBox para zoom/pan.
- Registrar regra no AGENTS.md (preferência da máquina por usuário no Supabase, localStorage como cache).
