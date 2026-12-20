import { DOMParser as XmlParser } from "@xmldom/xmldom";

/** Browser-compatible element access for the existing pure Promob reader inside a Worker. */
export class WorkerXmlParser {
  parseFromString(xml: string, _mime: string): Document {
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Declarações externas não são suportadas.");
    const document = new XmlParser({ onError: (level, message) => {
      if (level !== "warning") throw new Error(`XML inválido: ${message}`);
      // Recovering malformed tags would silently change the imported geometry.
      if (/unclosed|mismatch|invalid|attribute/i.test(message)) throw new Error("XML inválido no arquivo Promob.");
    } }).parseFromString(xml.replace(/^\uFEFF/, ""), "application/xml");
    const nodes = Array.from(document.getElementsByTagName("*"));
    for (const node of nodes) {
      Object.defineProperty(node, "children", { get: () => Array.from(node.childNodes).filter((child) => child.nodeType === 1) });
      Object.defineProperty(node, "parentElement", { get: () => node.parentNode?.nodeType === 1 ? node.parentNode : null });
    }
    Object.defineProperty(document, "querySelector", { value: (selector: string) => {
      if (selector !== "parsererror") throw new Error("Seletor XML não suportado.");
      return document.getElementsByTagName(selector)[0] ?? null;
    } });
    return document as unknown as Document;
  }
}
