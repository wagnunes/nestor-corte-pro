/** Resolve a marca de um perfil sem depender do nome exato usado ao salvá-lo. */
export function profileBrand(name: string, machineName?: string): "raizen" | "mach" | "etools" | null {
  const brandOf = (value: string) => {
    const normalized = value.trim().replace(/\s+/g, " ").toUpperCase();
    if (/^RAIZEN(?:\b|$)/.test(normalized)) return "raizen";
    if (/^MACH DUO(?:\b|$)/.test(normalized)) return "mach";
    if (/^ETOOLS(?:\b|$)/.test(normalized)) return "etools";
    return null;
  };

  return brandOf(name) ?? brandOf(machineName ?? "");
}