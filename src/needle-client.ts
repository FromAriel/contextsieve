import type { NeedleReply, NeedleRequest } from "./needle-protocol";

type OnStatus = (message: string) => void;

const bytesPerMegabyte = 1_000_000;
const megabytes = (bytes: number) => Math.round(bytes / bytesPerMegabyte);

/** Runs Needle 3 in one worker, which keeps the model between questions. */
export function createNeedleClient(baseUrl: string) {
  let worker: Worker | undefined;
  let loaded = false;

  function stop() {
    worker?.terminate();
    worker = undefined;
    loaded = false;
  }

  function send<Type extends "loaded" | "result">(
    request: NeedleRequest,
    expected: Type,
    onStatus: OnStatus,
    signal?: AbortSignal,
  ): Promise<Extract<NeedleReply, { type: Type }>> {
    signal?.throwIfAborted();
    const current = (worker ??= new Worker(
      new URL("./needle.worker.ts", import.meta.url),
      { type: "module" },
    ));

    return new Promise((resolve, reject) => {
      function cleanup() {
        current.onmessage = null;
        current.onerror = null;
        signal?.removeEventListener("abort", abort);
      }
      // The model cannot be interrupted, so cancelling ends its worker.
      function abort() {
        cleanup();
        stop();
        reject(signal?.reason);
      }
      signal?.addEventListener("abort", abort, { once: true });
      current.onerror = (error) => {
        cleanup();
        stop();
        reject(
          new Error(error.message || "The browser worker could not start."),
        );
      };
      current.onmessage = ({ data }: MessageEvent<NeedleReply>) => {
        if (data.type === "downloading") {
          const total = data.totalBytes
            ? ` of ${megabytes(data.totalBytes)}`
            : "";
          onStatus(
            `Loading Needle 3: ${megabytes(data.receivedBytes)}${total} MB…`,
          );
        } else if (data.type === "starting") onStatus("Starting Needle 3…");
        else {
          cleanup();
          if (data.type === expected)
            resolve(data as Extract<NeedleReply, { type: Type }>);
          else
            reject(
              new Error(
                data.type === "error"
                  ? data.message
                  : "The local model sent an unexpected reply.",
              ),
            );
        }
      };
      current.postMessage(request);
    });
  }

  /** Loads the model if needed. Returns 0 when it was already loaded. */
  async function prepare(onStatus: OnStatus, signal?: AbortSignal) {
    if (loaded) return 0;
    const { loadMs } = await send(
      { type: "load", baseUrl },
      "loaded",
      onStatus,
      signal,
    );
    loaded = true;
    return loadMs;
  }

  async function run(
    question: string,
    toolsJson: string,
    onStatus: OnStatus,
    signal?: AbortSignal,
  ) {
    const loadMs = await prepare(onStatus, signal);
    onStatus("Needle 3 is reading the question…");
    const { response, inferenceMs } = await send(
      { type: "complete", question, toolsJson },
      "result",
      onStatus,
      signal,
    );
    return { response, loadMs, inferenceMs };
  }

  return { prepare, run };
}
