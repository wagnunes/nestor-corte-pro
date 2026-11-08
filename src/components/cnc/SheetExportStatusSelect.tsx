import {
  Select,SelectTrigger,SelectValue,SelectContent,SelectItem,
} from "@/components/ui/select";
import {cn} from "@/lib/utils";
import {
  sheetExportStatus,SHEET_EXPORT_STATUS_LABELS,
} from "@/lib/cnc/cnc/sheet-export-status";

/** Seletor TAP com linhas de status (verde/vermelho suaves) renderizadas
 * consistentemente em navegadores, sem depender de <option> nativo.
 */
export function SheetExportStatusSelect({
  results,selectedIndex,onSelectedIndexChange,projectCanExport,
}:{
  results:readonly {filename:string;text:string|null}[];
  selectedIndex:number;
  onSelectedIndexChange:(value:number)=>void;
  projectCanExport:boolean;
}){
  if(!results.length)return null;
  const current=Math.max(0,Math.min(selectedIndex,results.length-1));
  const activeStatus=sheetExportStatus(results[current]!,projectCanExport);
  const releasedCount=results.filter(r=>sheetExportStatus(r,projectCanExport)==="released").length;
  return (
    <Select value={String(current)} onValueChange={value=>onSelectedIndexChange(Number(value))}>
      <SelectTrigger aria-label="Selecionar chapa"
        title={`${SHEET_EXPORT_STATUS_LABELS[activeStatus]} · ${releasedCount} de ${results.length} chapas liberadas`}
        className={cn(
          "h-8 w-[min(76vw,17rem)] min-w-0 rounded-md px-2 text-xs font-semibold shadow-none sm:text-sm",
          "focus:ring-1 focus:ring-ring",
          activeStatus==="released"
            ? "border-success/45 bg-success/10 text-success hover:bg-success/15"
            : "border-critical/45 bg-critical/10 text-critical hover:bg-critical/15",
        )}>
        <SelectValue placeholder="Selecionar chapa"/>
      </SelectTrigger>
      <SelectContent position="item-aligned"
        className="max-h-[min(67vh,30rem)] min-w-[min(92vw,19rem)] max-w-[min(92vw,27rem)] rounded-md border-border p-1 shadow-xl">
        {results.map((item,i)=>{
          const status=sheetExportStatus(item,projectCanExport);
          const released=status==="released";
          const filename=item.filename.replace(/\.tap$/i,"");
          return (
            <SelectItem key={i} value={String(i)}
              textValue={`${filename} ${SHEET_EXPORT_STATUS_LABELS[status]}`}
              title={SHEET_EXPORT_STATUS_LABELS[status]}
              className={cn(
                "my-0.5 min-h-8 border-l-[3px] py-2 pl-2 pr-7 text-xs font-medium sm:text-sm",
                "transition-colors focus:outline-none",
                released
                  ? "border-success/60 bg-success/10 text-success focus:bg-success/20 focus:text-success data-[highlighted]:bg-success/20 data-[highlighted]:text-success"
                  : "border-critical/60 bg-critical/10 text-critical focus:bg-critical/20 focus:text-critical data-[highlighted]:bg-critical/20 data-[highlighted]:text-critical",
              )}>
              <span className="inline-flex max-w-full items-center gap-2">
                <span className="truncate">{filename}</span>
                <span aria-hidden="true" className="shrink-0 font-semibold">{released?"✓":"✕"}</span>
              </span>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
