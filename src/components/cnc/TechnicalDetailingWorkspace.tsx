import { useEffect, useRef, useState } from "react";
import { readTechnicalPromob, type TechnicalPromobSource } from "@/lib/cnc/promob-print";
import { PageHeader } from "./AppShell";
import { TechnicalDetailingPanel } from "./TechnicalDetailingPanel";

export default function TechnicalDetailingWorkspace({ file, active, importing, moduleId, showWalls }: {
  file: File | undefined;
  active: boolean;
  importing: boolean;
  moduleId: string | undefined;
  showWalls: boolean;
}) {
  const request = useRef<{ file: File; result: Promise<TechnicalPromobSource> } | undefined>(undefined);
  const [loaded, setLoaded] = useState<{ file: File; source: TechnicalPromobSource } | { file: File; error: string }>();

  useEffect(() => {
    if (!active || !file || importing) return;
    if (request.current?.file !== file) request.current = { file, result: readTechnicalPromob(file) };
    let current = true;
    void request.current.result.then(
      (source) => { if (current) setLoaded({ file, source }); },
      (error: unknown) => {
        if (current) setLoaded({ file, error: error instanceof Error ? error.message : "Não foi possível gerar as pranchas." });
      },
    );
    return () => { current = false; };
  }, [active, file, importing]);

  if (!file || importing || loaded?.file !== file) {
    return <PageHeader title="Detalhamento Técnico"
      description={file || importing ? "Preparando as pranchas a partir do arquivo original…" : "Importe um projeto .promob para gerar as pranchas."} />;
  }
  if ("error" in loaded) return <p role="alert" className="rounded border border-destructive/50 p-3 text-sm">{loaded.error}</p>;
  return <TechnicalDetailingPanel key={JSON.stringify([moduleId, showWalls, file.name, file.lastModified, file.size])}
    source={loaded.source} moduleId={moduleId} initialShowRoom={showWalls} />;
}
