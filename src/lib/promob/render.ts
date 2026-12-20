/** PDF dependencies are evaluated only on an explicit browser export. */
export async function executivePdf(sheets: readonly SVGSVGElement[]): Promise<Blob> {
  if (!sheets.length) throw new Error("Não há pranchas executivas para exportar.");
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import("jspdf"), import("svg2pdf.js")]);
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  pdf.setProperties({ title: "Detalhamento Técnico — DIVINIZE", subject: "Pranchas executivas do Promob" });
  for (const [index, sheet] of sheets.entries()) {
    if (index) pdf.addPage("a4", "landscape");
    await svg2pdf(sheet, pdf, { x: 0, y: 0, width: 297, height: 210 });
  }
  return pdf.output("blob");
}
export function deliverExecutivePdf(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = filename; document.body.appendChild(anchor);
  anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
