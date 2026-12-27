import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { printMaterialGroups, sheetsForPrint } from "@/lib/cnc/plan-print";
import type { NestedSheet } from "@/lib/cnc/types";

export function PlanPrintControls({ sheets, disabled, onPrint }: {
  sheets: NestedSheet[];
  disabled: boolean;
  onPrint: (sheets: NestedSheet[]) => void;
}) {
  const [selectedKeys, setSelectedKeys] = useState<string[] | null>(null);
  const groups = printMaterialGroups(sheets);
  const keys = selectedKeys ?? groups.map(group => group.key);
  const selectedSheets = sheetsForPrint(sheets, keys);
  const allSelected = groups.every(group => keys.includes(group.key));
  return <section className="space-y-3 border-b border-border pb-3" aria-label="Impressão por material">
    <h2 className="tech-label">Imprimir por material</h2>
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={allSelected} onChange={e => setSelectedKeys(e.target.checked ? groups.map(group => group.key) : [])} />
      Todos os materiais
    </label>
    <div className="max-h-60 space-y-2 overflow-y-auto">
      {groups.map(group => <label key={group.key} className="flex items-start gap-2 text-sm">
        <input className="mt-1 shrink-0" type="checkbox" checked={keys.includes(group.key)}
          onChange={e => setSelectedKeys(e.target.checked ? [...keys, group.key] : keys.filter(key => key !== group.key))} />
        <span className="min-w-0 break-words">{group.label}<span className="block text-xs text-muted-foreground">{group.count} {group.count === 1 ? "página" : "páginas"}</span></span>
      </label>)}
    </div>
    <p className="text-xs text-muted-foreground" role="status">{selectedSheets.length} de {sheets.length} páginas selecionadas</p>
    <Button className="w-full" disabled={disabled || selectedSheets.length === 0} onClick={() => onPrint(selectedSheets)}>
      <Printer className="size-4" /> Imprimir selecionados
    </Button>
    <p className="text-xs text-muted-foreground">Uma página por chapa. Na impressão, você também pode salvar como PDF.</p>
  </section>;
}