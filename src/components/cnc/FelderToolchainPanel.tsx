import { useState } from "react";
import { toast } from "sonner";

import { useCnc } from "@/lib/cnc/store";
import { auditF4NestResult, type F4NestAudit } from "@/lib/cnc/format4-f4nest-audit";
import {
  parseFormat4ToolboxJson,
  format4ToolboxAuditCsv,
  type Format4ToolboxAudit,
} from "@/lib/cnc/format4-toolbox";
import {
  proposeFormat4ThreeMmFromFourMm,
  format4ThreeMmProposalCsv,
  type Format4ThreeMmProposal,
} from "@/lib/cnc/format4-3mm-profile";
import { parseFormat4OutfitAuditJson, type Format4OutfitSnapshot } from "@/lib/cnc/format4-toolchain";
import { Button } from "@/components/ui/button";
import { DropZone } from "@/components/cnc/import-dropzone";

/**
 * Ferramentas e auditoria Felder (F4Toolbox, Outfit e resultado F4Nest).
 *
 * Ficam na aba Configurações porque são cadastros e referências documentais da
 * máquina — não importam peças. Nada aqui libera execução física: o Outfit é
 * referência documental, a proposta Ø3 é rascunho e o F4Nest é só leitura.
 */
export function FelderToolchainPanel() {
  const { project, setProject, registerFile } = useCnc();
  const [f4NestAudit, setF4NestAudit] = useState<{ filename: string; result: F4NestAudit } | null>(null);
  const [toolboxAudit, setToolboxAudit] = useState<{ filename: string; result: Format4ToolboxAudit } | null>(null);
  const [threeMmProposal, setThreeMmProposal] = useState<Format4ThreeMmProposal | null>(null);
  const [outfitAudit, setOutfitAudit] = useState<{ filename: string; result: Format4OutfitSnapshot } | null>(null);

  // Relatório F4Nest: leitura somente, sem sobrepor peças ou planos CNC.
  const handleF4NestResultFile = async (file: File) => {
    try {
      const result = auditF4NestResult(await file.text());
      setF4NestAudit({ filename: file.name, result });
      toast.success(`Resultado F4Nest: ${result.placementCount} peças, ${result.sheetCount} chapas e ${result.restCount} sobras analisadas.`);
      registerFile({ name: file.name, kind: "JSON", size: file.size });
    } catch (e) {
      setF4NestAudit(null);
      toast.error(`${file.name}: ${(e as Error).message}`);
    }
  };

  // O toolbox.json é um cadastro documental. Não substitui o Outfit da máquina.
  const handleFormat4ToolboxFile = async (file: File) => {
    try {
      const source = await file.text();
      const result = parseFormat4ToolboxJson(source);
      setToolboxAudit({ filename: file.name, result });
      // Perfil derivado de TD_4/BD_4: documentação sem alterar catálogo ativo.
      try { setThreeMmProposal(proposeFormat4ThreeMmFromFourMm(source, file.name)); }
      catch { setThreeMmProposal(null); }
      setProject({ ...project, felderToolchain: { ...project.felderToolchain,
        toolbox: result, toolboxFilename: file.name } });
      registerFile({ name: file.name, kind: "JSON", size: file.size });
      toast.success(`F4Toolbox: ${result.toolCount} ferramenta(s) analisada(s). ${result.v104.candidateToolIds.length} candidata(s) Ø3 mm.`);
      if (result.v104.status === "NO_3MM_DRILL_IN_TOOLBOX")
        toast.warning("O arquivo não contém cadastro Ø3 mm validável para V104. Não libera furação passante.");
    } catch (e) {
      setToolboxAudit(null);
      setThreeMmProposal(null);
      toast.error(`${file.name}: ${(e as Error).message}`);
    }
  };

  const handleFormat4OutfitFile = async (file: File) => {
    try {
      const result = parseFormat4OutfitAuditJson(await file.text());
      setOutfitAudit({ filename: file.name, result });
      setProject({ ...project, felderToolchain: { ...project.felderToolchain,
        outfit: result, outfitFilename: file.name } });
      registerFile({ name: file.name, kind: "JSON", size: file.size });
      toast.success("Outfit documental: " + result.drillSlots.length + " posições verificadas. Não comprova instalação física.");
      if (!result.v104Replacement3mmRegisteredInSnapshot)
        toast.warning("A broca Ø3 mm ainda NÃO consta na V104 deste Outfit. Troca física pendente de atualização do cadastro.");
    } catch (e) {
      setOutfitAudit(null);
      toast.error(file.name + ": " + (e as Error).message);
    }
  };

  const downloadToolboxAudit = () => {
    if (!toolboxAudit) return;
    const blob = new Blob([format4ToolboxAuditCsv(toolboxAudit.result)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "F4G_AUDITORIA_TOOLBOX.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadThreeMmProposal = (format: "json" | "csv") => {
    if (!threeMmProposal) return;
    const content = format === "json" ? JSON.stringify(threeMmProposal, null, 2) :
      format4ThreeMmProposalCsv(threeMmProposal);
    const blob = new Blob([content], { type: format === "json" ? "application/json" : "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "F4TOOLBOX_BROCAS_3MM_RASCUNHO_NAO_IMPORTAR_MAQUINA." + format;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="panel p-4" data-testid="felder-toolchain-panel">
      <h2 className="tech-label mb-1">Ferramentas e auditoria Felder</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        Cadastros e referências documentais da máquina: não importam peças e não liberam execução física.
      </p>

      <div className="grid gap-2 xl:grid-cols-3">
        <DropZone
          title="Ferramentas Felder (toolbox.json / catálogo Tools.sqlite convertido)"
          accent="amber"
          accept=".json"
          hint="Cadastro de brocas, fresas e serras; confere RPM/avanço e habilita quarentena documental de divergências F4G"
          onFile={handleFormat4ToolboxFile}
        />
        <DropZone
          title="Outfit Felder (auditoria JSON)"
          accent="amber"
          accept=".json"
          hint="Importe F4Toolbox_Tools_Outfit_auditoria.json · compara posições reais do arquivo com a biblioteca, sem afirmar montagem na máquina"
          onFile={handleFormat4OutfitFile}
        />
        <DropZone
          title="Resultado F4Nest (.F4NPres)"
          accent="amber"
          accept=".f4npres"
          hint="Somente auditoria: orientações, chapas, sobras e referências F4G · não importa usinagens"
          onFile={handleF4NestResultFile}
        />
      </div>

      {(outfitAudit || project.felderToolchain?.outfit) && (
        <div className="panel mt-4 p-4" data-testid="felder-outfit-audit">
          <h3 className="tech-label mb-3">
            Outfit Felder — {outfitAudit?.filename ?? project.felderToolchain?.outfitFilename ?? "catálogo do projeto"}
          </h3>
          <p className="text-sm text-muted-foreground">
            Referência documental: não libera ferramenta fisicamente na H100.
            {((outfitAudit?.result ?? project.felderToolchain?.outfit)?.v104Replacement3mmRegisteredInSnapshot)
              ? " V104 registra Ø3, mas montagem e Z0 seguem não comprovados."
              : " V104 não comprova a substituição da Ø4 por Ø3."}
          </p>
          <div className="mt-3 max-h-56 overflow-auto">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead><tr className="border-b border-border">
                <th className="p-2">Posição</th><th className="p-2">Ferramenta</th>
                <th className="p-2">Ø mm</th><th className="p-2">Tipo</th>
              </tr></thead>
              <tbody>
                {(outfitAudit?.result ?? project.felderToolchain?.outfit)?.drillSlots.map((slot) => (
                  <tr key={slot.slot} className="border-b border-border/60">
                    <td className="p-2">{slot.slot}</td>
                    <td className="p-2">{slot.outfitEquipped} / {slot.toolId}</td>
                    <td className="p-2">{slot.diameterMm ?? "—"}</td>
                    <td className="p-2">{slot.type || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {toolboxAudit && (
        <div className="panel mt-4 p-4" data-testid="felder-toolbox-audit">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="tech-label">Auditoria F4Toolbox — {toolboxAudit.filename}</h3>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={downloadToolboxAudit}>
                Baixar auditoria CSV
              </Button>
              {threeMmProposal && <Button size="sm" variant="outline"
                data-testid="baixar-perfil-broca-3mm"
                onClick={() => downloadThreeMmProposal("json")}>
                Criar perfil Ø3 a partir da Ø4 (JSON)
              </Button>}
              {threeMmProposal && <Button size="sm" variant="outline"
                onClick={() => downloadThreeMmProposal("csv")}>
                Comparar Ø4 → Ø3 (CSV)
              </Button>}
            </div>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Cadastro analisado e vinculado ao projeto para pré-validação da exportação F4G.
            Divergências passam à quarentena, sem modificar S/F nem qualquer ferramenta.
            A imagem interna da ferramenta não é importada. Posição V104: substituição informada de
            Ø4 para Ø3, pendente de confirmação no Outfit/F4Toolbox.
          </p>
          {threeMmProposal && <div className="mt-3 rounded border border-amber-500/30 p-3 text-xs"
            data-testid="proposta-broca-3mm">
            <p className="font-semibold">Proposta documental de brocas Ø3 — NÃO importar diretamente na máquina</p>
            <p className="mt-1 text-muted-foreground">
              {threeMmProposal.draftTools.map((t) => t.proposedToolId + " ← " + t.sourceToolId).join(" · ")}.
              Diâmetro/segmentos de corte ajustados para 3 mm; UL, LL, haste, RPM e avanços
              permanecem valores copiados da Ø4, a confirmar na ferramenta física.
              A V104 é referência histórica, não novo Outfit ativo.
            </p>
            <p className="mt-1 text-warning">
              Os perfis baixados estão bloqueados para seleção automática F4G;
              furação passante Ø3 ainda exige ciclo G81 e Z0 comprovados.
            </p>
          </div>}
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <Info label="Ferramentas cadastradas" value={String(toolboxAudit.result.toolCount)} />
            <Info label="Candidatas Ø3" value={String(toolboxAudit.result.v104.candidateToolIds.length)} />
            <Info label="Cegas Ø3" value={String(toolboxAudit.result.v104.blindCandidateIds.length)} />
            <Info label="Passantes Ø3" value={String(toolboxAudit.result.v104.throughCandidateIds.length)} />
          </div>
          <p className="mt-3 text-sm font-medium text-warning">
            {toolboxAudit.result.v104.status === "NO_3MM_DRILL_IN_TOOLBOX"
              ? "Nenhuma broca Ø3 mm reconhecida neste arquivo. V104, UL/LL, Z0 e comandos passantes seguem não homologados."
              : "Há cadastro Ø3 mm compatível com o diâmetro, mas o arquivo não comprova montagem V104, Z0 ou sintaxe passante."}
          </p>
          <div className="mt-3 max-h-60 overflow-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead><tr className="border-b border-border">
                <th className="p-2">Ferramenta</th><th className="p-2">Tipo</th>
                <th className="p-2">Ø (mm)</th><th className="p-2">UL / LL (mm)</th>
                <th className="p-2">RPM trabalho</th><th className="p-2">Avanço</th>
                <th className="p-2">Situação</th>
              </tr></thead>
              <tbody>
                {toolboxAudit.result.tools.map((tool, i) => (
                  <tr key={`${tool.id}-${i}`} className="border-b border-border/60">
                    <td className="p-2">{tool.id}</td>
                    <td className="p-2">{tool.rawType || "Não identificado"}</td>
                    <td className="p-2">{tool.diameterMm ?? "—"}</td>
                    <td className="p-2">{tool.usableLengthMm ?? "—"} / {tool.lanceLengthMm ?? "—"}</td>
                    <td className="p-2">{tool.workingRpm ?? "—"}</td>
                    <td className="p-2">{tool.workingFeed ?? "—"}</td>
                    <td className="p-2">{tool.findings.length
                      ? tool.findings.map((f) => f.code).join(", ") : "Cadastro legível; máquina não homologada"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {toolboxAudit.result.findings.length > 0 && (
            <ul className="mt-3 max-h-40 overflow-y-auto text-xs text-warning">
              {toolboxAudit.result.findings.map((f, i) =>
                <li key={i}>{f.severity}: {f.code} — {f.message}</li>)}
            </ul>
          )}
        </div>
      )}

      {f4NestAudit && (
        <div className="panel mt-4 p-4" data-testid="f4nest-audit">
          <h3 className="tech-label mb-3">Auditoria F4Nest — {f4NestAudit.filename}</h3>
          <p className="text-sm text-muted-foreground">
            Apenas leitura de resultados: não altera as peças, a orientação do nesting ou os arquivos CNC.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <Info label="Materiais" value={String(f4NestAudit.result.projectCount)} />
            <Info label="Chapas" value={String(f4NestAudit.result.sheetCount)} />
            <Info label="Peças posicionadas" value={String(f4NestAudit.result.placementCount)} />
            <Info label="Sobras" value={String(f4NestAudit.result.restCount)} />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Programas F4G referenciados: {f4NestAudit.result.referencedPrograms.length}.
            Diâmetros de nesting: {f4NestAudit.result.toolDiametersMm.join(", ") || "não informados"} mm
            (não correspondem ao cadastro de brocas).
            Outfit: {f4NestAudit.result.outfits.join(", ") || "não informado"}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {f4NestAudit.result.rotationPairs.map((pair) => (
              <span key={`${pair.fileConfiguredRotation}-${pair.pieceRotation}`} className="rounded border border-border px-2 py-1">
                Rotation {pair.fileConfiguredRotation} / {pair.pieceRotation}: {pair.count}
              </span>
            ))}
          </div>
          {f4NestAudit.result.warnings.length > 0 && (
            <ul className="mt-3 max-h-40 overflow-y-auto text-xs text-warning">
              {f4NestAudit.result.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border bg-card px-3 py-2">
      <p className="tech-label">{label}</p>
      <p className="num text-sm">{value}</p>
    </div>
  );
}
