import { findTechnicalFloor } from "./technical-room-context";
import { installationName, nearbyInstallationPoints, type InstallationPoint } from "./technical-installation";
import type { TechnicalSurface } from "./promob-technical-surfaces";
import { openPromobArchive, readPromobSceneXml } from "./promob-archive";
import { parsePromobXml, type Promob3DScene } from "./promob-3d";
import type { PreviewVector } from "./promob-preview-features";
import { buildTechnicalBook } from "./technical-detailing";
import { buildAssemblyRuns, type AssemblyRun, type ModuleOrientation } from "./technical-assembly";
import { parseOriginalPrint, type OriginalPrint } from "./promob-original-print";

export type PrintPoint = [number, number];
export type PrintBox = { x: number; y: number; width: number; height: number };
export type PrintCamera = {
  target: PreviewVector; eye: PreviewVector; up: PreviewVector;
  centerX: number; centerY: number; scale: number;
};
export type PrintDimension = {
  start: PrintPoint; end: PrintPoint; level?: boolean; witnesses?: [PrintPoint, PrintPoint]; crossing?: number; description?: string; label: string; angle: number;
  textAngle: number | null; offset: number; tick: number; extensions: boolean;
};
export type PrintLabel = { text: string; position: PreviewVector; height: number };
export type PrintView = { box: PrintBox; camera: PrintCamera };

export function technicalEnvironment(sceneName: string, fileName: string): string {
  const known = /^(cozinha(?: gourmet)?|lavanderia|banheiro|lavabo|closet|dormitório|quarto|sala|escritório)(?=$|[\s_\d.-])/iu;
  const scene = sceneName.trim();
  if (known.test(scene)) return scene;
  const fileEnvironment = known.exec(fileName.trim().replace(/\.promob$/i, ""))?.[1];
  return fileEnvironment?.toLocaleUpperCase("pt-BR") ?? scene;
}

function readClientFields(xml: string) {
  if (/<!DOCTYPE/i.test(xml)) throw new Error("Declarações externas não são suportadas.");
  const root = new DOMParser().parseFromString(xml, "application/xml").documentElement;
  if (root.localName !== "DATACLIENT") throw new Error("Dados do cliente inválidos.");
  const known = new Map(Array.from(root.getElementsByTagName("FIELD"), (field) =>
    [field.getAttribute("NAME"), field.getAttribute("VALUE")?.trim() ?? ""] as const));
  return {
    client: known.get("nomecliente") ?? "",
    notes: known.get("observacoes") ?? "",
    responsible: known.get("rep_contatoempresa") ?? "",
  };
}

export async function readTechnicalPromob(file: File, onScene?: (xml: string, scene: Promob3DScene) => void) {
  if (!/\.promob$/i.test(file.name)) throw new Error("Selecione um arquivo no formato .promob.");
  if (file.size > 150 * 1024 * 1024) throw new Error("O limite de importação é 150 MB.");
  const archive = openPromobArchive(await file.arrayBuffer());
  const features: Parameters<typeof buildTechnicalBook>[2][number][] = [];
  const orientations = new Map<string, ModuleOrientation>();
  const labels: PrintLabel[] = [];
  const installations: InstallationPoint[] = [];
  const floorOutlines = new Map<number, PrintPoint[][]>();
  const surfaces: TechnicalSurface[] = [];
  const xml = await readPromobSceneXml(archive);
  const scene = parsePromobXml(xml, {
    readTechnicalFaces: true,
    onTechnicalModule: ({ id, ...orientation }) => orientations.set(id, orientation),
    onPreviewFeature: (feature, panelIndex) => features.push({ feature, panelIndex }),
    onTechnicalInstallation: (id, position, wallId) => {
      const name = installationName(id);
      if (name) installations.push({ name, position, ...(wallId && { wallId }) });
    },
    onTechnicalSurface: (surface) => surfaces.push(surface),
    onTechnicalLabel: (label) => labels.push(label),
    onTechnicalFloor: (height, outline) => {
      if (!Number.isFinite(height)) return;
      if (outline) floorOutlines.set(height, [...floorOutlines.get(height) ?? [], outline]);
    },
  });
  onScene?.(xml, scene);
  const book = buildTechnicalBook(scene, file.name, features);
  const originalPrints: OriginalPrint[] = [];
  const printWarnings: string[] = [];
  for (const path of archive.names.filter((name) => /\.print$/i.test(name))) {
    try {
      const original = parseOriginalPrint(await archive.readText(path, 4 * 1024 * 1024), path);
      const imagePath = path.replace(/\.print$/i, ".jpg");
      if (archive.names.includes(imagePath)) {
        try {
          const bytes = await archive.read(imagePath, 8 * 1024 * 1024);
          let binary = "";
          for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
          original.image = `data:image/jpeg;base64,${btoa(binary)}`;
        } catch { original.warnings.push("A prévia original da prancha não pôde ser lida. As cotas foram preservadas."); }
      }
      originalPrints.push(original);
      printWarnings.push(...original.warnings.map((notice) => `${original.name}: ${notice}`));
    } catch {
      printWarnings.push(`A prancha ${path} não pôde ser lida. Nenhuma cota original foi inferida.`);
    }
  }
  const runs = buildAssemblyRuns(book.modules, orientations, labels, []);
  for (const run of runs) {
    run.originalDimensions = originalPrints.flatMap((original) => original.dimensions);
    const ids = new Set(run.modules.map(({ id }) => id));
    run.surfaces = surfaces.filter(({ moduleId }) => ids.has(moduleId));
    const walls = new Set(run.modules.map(({ id }) => orientations.get(id)?.wallId));
    run.walls = scene.parts.filter((part) => part.kind === "parede" && part.prism && walls.has(part.id));
    run.installations = nearbyInstallationPoints(run, installations);
    const floor = findTechnicalFloor(run, floorOutlines);
    if (floor !== undefined) run.floor = floor;
    const footprints = floor === undefined ? undefined : floorOutlines.get(floor);
    if (footprints) run.floorOutlines = footprints;
    run.structuralParts = run.parts.filter((part) => !orientations.get(part.moduleId)?.cabinet);
  }
  const clientPath = archive.names.find((name) => /\.dataclient$/i.test(name));
  let clientFields;
  let warning = [...new Set(printWarnings)].join(" ");
  if (clientPath) {
    try { clientFields = readClientFields(await archive.readText(clientPath, 256 * 1024)); }
    catch { warning = [warning, "Os dados do cliente gravados no Promob não puderam ser lidos."].filter(Boolean).join(" "); }
  }
  const approximate = scene.parts.filter((part) => part.shapeIssue || part.technicalMeasurementIssue).length;
  if (approximate) {
    const notice = `${approximate} peça(s) têm geometria aproximada. Confira as pendências das pranchas executivas no Promob.`;
    warning = [warning, notice].filter(Boolean).join(" ");
  }
  return { book, runs, scene, clientFields, warning, orientations, floorOutlines, originalPrints };
}

export type TechnicalPromobSource = Awaited<ReturnType<typeof readTechnicalPromob>>;

export function scopeTechnicalPromobModule(source: TechnicalPromobSource, moduleId: string | undefined): AssemblyRun | undefined {
  if (moduleId === undefined) return;
  const original = source.runs.find((run) => run.modules.some(({ id }) => id === moduleId));
  const module = original?.modules.find(({ id }) => id === moduleId);
  if (!original || !module) return;
  const orientations = new Map(source.orientations);
  if (!orientations.has(moduleId)) orientations.set(moduleId, { front: original.facing, cabinet: false });
  const [run] = buildAssemblyRuns([module], orientations, [], []);
  if (!run) return;
  run.name = `${module.code} · ${module.label}`;
  run.labels = [];
  run.originalDimensions = original.originalDimensions ?? [];
  run.surfaces = original.surfaces?.filter((surface) => surface.moduleId === moduleId) ?? [];
  run.walls = original.walls ?? [];
  run.structuralParts = orientations.get(moduleId)?.cabinet ? [] : run.parts;
  const floor = findTechnicalFloor(run, source.floorOutlines);
  if (floor !== undefined) {
    run.floor = floor;
    run.floorOutlines = source.floorOutlines.get(floor) ?? [];
  }
  run.installations = nearbyInstallationPoints(run, original.installations ?? []);
  return run;
}
