import { useEffect, useRef, useState } from "react";
import type { ExecutiveSource } from "@/lib/promob/entities";
import { readExecutivePromob } from "@/lib/promob/reader";
import { PageHeader } from "./AppShell";
import { TechnicalDetailingPanel } from "./TechnicalDetailingPanel";

export default function TechnicalDetailingWorkspace({ file, active, importing, moduleId, showWalls }: {
  file: File | undefined;
  active: boolean;
  importing: boolean;
  moduleId: string | undefined;
  showWalls: boolean;
}) {
  const cached = useRef(new WeakMap<File, ExecutiveSource>());
  const revision = useRef(0);
  const [loaded, setLoaded] = useState<{ file: File; source: ExecutiveSource; revision: number } | { file: File; error: string }>();

  useEffect(() => {
    if (!active || !file || importing) return;
    const ready = cached.current.get(file);
    if (ready) {
      setLoaded((previous) => previous?.file === file ? previous : { file, source: ready, revision: ++revision.current });
      return;
    }
    const controller = new AbortController();
    let current = true;
    void readExecutivePromob(file, controller.signal).then(
      (source) => {
        if (!current) return;
        cached.current.set(file, source);
        setLoaded({ file, source, revision: ++revision.current });
      },
      (error: unknown) => {
        if (current) setLoaded({ file, error: error instanceof Error ? error.message : "Não foi possível gerar as pranchas." });
      },
    );
    return () => { current = false; controller.abort(); };
  }, [active, file, importing]);

  if (!file || importing || loaded?.file !== file) {
    return <PageHeader title="Detalhamento Técnico"
      description={file || importing ? "Preparando as pranchas a partir do arquivo original…" : "Importe um projeto .promob para gerar as pranchas."} />;
  }
  if ("error" in loaded) return <p role="alert" className="rounded border border-destructive/50 p-3 text-sm">{loaded.error}</p>;
  return <TechnicalDetailingPanel key={loaded.revision}
    source={loaded.source} moduleId={moduleId} initialShowRoom={showWalls} />;
}
