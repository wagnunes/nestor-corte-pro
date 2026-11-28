import { calculateNestingTask, type NestingRequest, type NestingWorkerMessage } from "./nesting-task";

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<NestingRequest>) => void) | null;
  postMessage: (message: NestingWorkerMessage) => void;
};

worker.onmessage = ({ data }) => {
  try {
    calculateNestingTask(data, (message) => worker.postMessage(message));
  } catch (error) {
    worker.postMessage({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
