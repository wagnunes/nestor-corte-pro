import { WorkerXmlParser } from "./xml";
import { readTechnicalPromob } from "../cnc/promob-print";
import { openPromobArchive, readPromobSceneXml } from "../cnc/promob-archive";
import { readExecutiveEntities } from "./entities";
const worker = self as unknown as { DOMParser: typeof WorkerXmlParser; onmessage: ((event: MessageEvent<File>) => void) | null; postMessage(value: unknown): void };
worker.DOMParser = WorkerXmlParser;
worker.onmessage = (event) => {
  void (async () => {
    const source = await readTechnicalPromob(event.data);
    const archive = openPromobArchive(await event.data.arrayBuffer());
    const executiveEntities = readExecutiveEntities(await readPromobSceneXml(archive), source.scene.parts.filter((part) => part.kind === "parede"));
    return { ...source, executiveEntities };
  })().then(
    (source) => worker.postMessage({ source }),
    (error: unknown) => worker.postMessage({ error: error instanceof Error ? error.message : "Não foi possível ler o projeto Promob." }),
  );
};
