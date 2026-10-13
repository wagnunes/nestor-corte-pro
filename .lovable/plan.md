# Calibração de texturas por material (Ambiente 3D)

## O que o usuário verá
- Novo painel "Calibrar material" no Ambiente 3D, aberto ao selecionar uma peça (ou escolhendo o material numa lista).
- Controles por material: brilho, contraste, saturação, tonalidade (cor de ajuste), escala da textura, rotação do veio (0°/90°) e intensidade da textura vs. cor base.
- Prévia ao vivo no visualizador; botões "Restaurar padrão" (por material) e "Aplicar a todos com mesmo nome".
- As calibrações ficam salvas no projeto e reaparecem ao reabrir, e são levadas para o link público de montagem gerado depois.

## Regras
- Ajustes alteram só a aparência 3D: nada muda em peças, nesting, DXF, .TAP ou etiquetas.
- Sem calibração = aparência atual (valores neutros), nunca valores inventados.
- Calibração é chaveada pelo nome normalizado do material.

## Detalhes técnicos
- `SceneMaterialCalibration { brightness, contrast, saturation, tint?, scale, rotation, textureMix }` com limites validados; `Promob3DScene.calibrations?: Record<materialKey, ...>`.
- `scene-appearance.ts`: função pura `applyCalibration` + sanitização; testes para valores neutros/limites.
- `Ambiente3DViewer`: uniforms no shader (cor/escala/rotação UV/mix) — sem recriar texturas.
- Persistência: salvar junto à cena do projeto (jsonb existente, via server fn autenticada já usada), com autosave debounced; `shared_scenes` passa a incluir `calibrations` sanitizadas; página pública aplica os mesmos uniforms.
- Atualizar AGENTS.md com a regra.
