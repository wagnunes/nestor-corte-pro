# Renomear "Entrada / Importar" para "Indício" com ícone Home

## Mudança

No ribbon superior (AppShell), o grupo "Entrada" com o botão "Importar" passa a se chamar "Indício":

- Rótulo do grupo: "Entrada" → "Indício"
- Rótulo do botão: "Importar" → "Indício"
- Ícone do botão: Upload (seta) → Home (lucide-react `Home`)

## Escopo técnico

Arquivo único: `src/components/cnc/AppShell.tsx`

1. Substituir a importação `Upload` por `Home` (de `lucide-react`).
2. Ajustar a linha do ribbon: `<RibbonGroup label="Entrada"><RibbonLink to="/" label="Importar" icon={Upload} accent="green" /></RibbonGroup>` para usar `label="Indício"` nos dois e `icon={Home}`.

Nenhum dado, rota ou comportamento muda — o botão continua levando à página de importação (`/`).

## Verificação

- Build sem erros e conferência visual do ribbon no preview.
