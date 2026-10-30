import { FORMAT4_H100_PROFILE } from "./format4-machine-profile";

/** Registro documental local; nunca determina G-code ou seleção automática de ferramenta. */
export interface Format4ToolSlot {
  slot: string;
  diameterMm: number | null;
  description: string;
  confirmedInToolbox: boolean;
}
export interface Format4ToolRegistry {
  profileId: string;
  tools: Format4ToolSlot[];
}

export const FORMAT4_TOOL_SLOTS: string[] = [
  ...FORMAT4_H100_PROFILE.drillingSlots,
  ...FORMAT4_H100_PROFILE.additionalSlots,
];
export function defaultFormat4ToolRegistry(): Format4ToolRegistry {
  return {profileId:FORMAT4_H100_PROFILE.id,
    tools:FORMAT4_TOOL_SLOTS.map(slot=>({
      slot,diameterMm:null,description:"",confirmedInToolbox:false,
    })),
  };
}
export function normalizeFormat4ToolRegistry(input: unknown): Format4ToolRegistry {
  const base=defaultFormat4ToolRegistry();
  if (!input || typeof input !== "object") return base;
  const value=input as Partial<Format4ToolRegistry>;
  if (value.profileId!==FORMAT4_H100_PROFILE.id || !Array.isArray(value.tools)) return base;
  const bySlot=new Map(value.tools.filter(Boolean).map(t=>[t.slot,t]));
  base.tools=base.tools.map(tool=>{
    const found=bySlot.get(tool.slot);
    if (!found) return tool;
    const d=typeof found.diameterMm==="number" && Number.isFinite(found.diameterMm)
      && found.diameterMm>0 && found.diameterMm<=100 ? found.diameterMm : null;
    const description=typeof found.description==="string" ? found.description.trim().slice(0,100) : "";
    return {
      slot:tool.slot,
      diameterMm:d,
      description,
      // Auxiliary positions may not be round drilling tools.
      confirmedInToolbox:found.confirmedInToolbox===true && !!description &&
        (!tool.slot.startsWith("V") || d !== null),
    };
  });
  return base;
}
export function countConfirmedFormat4Tools(registry: Format4ToolRegistry): number {
  return normalizeFormat4ToolRegistry(registry).tools.filter(x=>x.confirmedInToolbox).length;
}
