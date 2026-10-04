import { describe, expect, it } from "vitest";
import { profileBrand } from "./profile-brand";

describe("logo dos perfis de máquina", () => {
  it("reconhece nomes padrão e perfis com descrição adicional", () => {
    expect(profileBrand("RAIZEN MACHINE")).toBe("raizen");
    expect(profileBrand("Raizen MDF 15mm")).toBe("raizen");
    expect(profileBrand("  mach   duo  ")).toBe("mach");
    expect(profileBrand("Mach Duo - MDF 18mm")).toBe("mach");
    expect(profileBrand("ETOOLS")).toBe("etools");
    expect(profileBrand("Etools Router 25mm")).toBe("etools");
  });

  it("usa o nome da máquina configurada em perfis personalizados", () => {
    expect(profileBrand("MDF 15mm", "RAIZEN MACHINE")).toBe("raizen");
    expect(profileBrand("MDF 18mm", "MACH DUO")).toBe("mach");
    expect(profileBrand("Mach Duo - MDF", "RAIZEN MACHINE")).toBe("mach");
  });

  it("não atribui logos a nomes de outras máquinas ou coincidências parciais", () => {
    expect(profileBrand("Máquina genérica")).toBeNull();
    expect(profileBrand("Super Raizen")).toBeNull();
    expect(profileBrand("MACH THREE")).toBeNull();
  });
});