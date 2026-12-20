import { describe, expect, it } from "vitest";
import { WorkerXmlParser } from "./xml";
describe("XML isolado do worker Promob", () => {
  it("preserva BOM, atributos, descendentes e referências de pai do leitor existente", () => {
    const doc = new WorkerXmlParser().parseFromString('\uFEFF<AMBIENT3D><INFORMACOES ID="A"><ATTRIBUTES><ATTRIBUTE ID="DESCRIPTION" VALUE="Módulo"/></ATTRIBUTES></INFORMACOES></AMBIENT3D>', "application/xml");
    const root = doc.documentElement;
    expect(root.children[0]?.getAttribute("ID")).toBe("A");
    expect(root.children[0]?.children[0]?.parentElement?.parentElement).toBe(root);
    expect(doc.getElementsByTagName("ATTRIBUTE")[0]?.getAttribute("VALUE")).toBe("Módulo");
    expect(doc.querySelector("parsererror")).toBeNull();
  });
  it("recusa entidades externas e XML malformado sem reparar a geometria", () => {
    expect(() => new WorkerXmlParser().parseFromString('<!DOCTYPE a [<!ENTITY x SYSTEM "https://invalid">]><a/>', "application/xml")).toThrow();
    expect(() => new WorkerXmlParser().parseFromString('<AMBIENT3D><INFORMACOES></AMBIENT3D>', "application/xml")).toThrow();
  });
});
