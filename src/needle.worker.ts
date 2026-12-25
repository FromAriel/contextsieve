import type { NeedleReply, NeedleRequest } from "./needle-protocol";

interface CactusRuntime {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _cactus_load(pointer: number, size: bigint): number;
  _cactus_reset(): void;
  _cactus_last_error(): number;
  UTF8ToString(pointer: number): string;
  ccall(
    name: string,
    resultType: string,
    types: string[],
    args: (string | number)[],
  ): number;
}

interface CactusModule {
  default(options: { wasmBinary: ArrayBuffer }): Promise<CactusRuntime>;
}

const worker = self as unknown as DedicatedWorkerGlobalScope;

const responseBufferBytes = 64 * 1024;
const maxOutputTokens = 192;
const progressStepBytes = 2_000_000;
let runtime: CactusRuntime | undefined;

function send(reply: NeedleReply) {
  worker.postMessage(reply);
}

/** Reads the model in chunks, so a slow download can show its progress. */
async function fetchModel(url: URL) {
  const response = await openAsset(url);
  // A compressed response reports its compressed size, which would mislead.
  const length = response.headers.has("Content-Encoding")
    ? 0
    : Number(response.headers.get("Content-Length"));
  const totalBytes = length > 0 ? length : undefined;
  if (!response.body) return new Uint8Array(await response.arrayBuffer());

  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  let reported = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    receivedBytes += value.length;
    if (receivedBytes - reported >= progressStepBytes) {
      reported = receivedBytes;
      send({ type: "downloading", receivedBytes, totalBytes });
    }
  }
  const model = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    model.set(chunk, offset);
    offset += chunk.length;
  }
  return model;
}

async function openAsset(url: URL) {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(
      `Could not load ${url.pathname} (HTTP ${response.status}).`,
    );
  return response;
}

async function loadRuntime(baseUrl: string) {
  const base = new URL("needle/", baseUrl);
  const moduleUrl = new URL("cactus-browser.mjs", base).href;
  const [wasm, model, loader] = await Promise.all([
    openAsset(new URL("cactus.wasm", base)).then((response) =>
      response.arrayBuffer(),
    ),
    fetchModel(new URL("needle3.cact", base)),
    import(/* @vite-ignore */ moduleUrl) as Promise<CactusModule>,
  ]);
  send({ type: "starting" });
  const engine = await loader.default({ wasmBinary: wasm });
  const pointer = engine._malloc(model.byteLength);
  if (!pointer)
    throw new Error("Browser memory could not hold the Needle 3 model.");

  engine.HEAPU8.set(model, pointer);
  if (engine._cactus_load(pointer, BigInt(model.byteLength)) < 0) {
    engine._free(pointer);
    throw new Error(
      engine.UTF8ToString(engine._cactus_last_error()) ||
        "Needle 3 could not load.",
    );
  }
  // The loaded model keeps references into this allocation for the worker's lifetime.
  return engine;
}

function complete(
  engine: CactusRuntime,
  { question, toolsJson }: Extract<NeedleRequest, { type: "complete" }>,
): unknown {
  engine._cactus_reset();
  const initialized = engine.ccall(
    "cactus_init",
    "number",
    ["string", "string", "number"],
    ["", toolsJson, 0],
  );
  if (initialized < 0)
    throw new Error("The retail tool schema could not initialize.");

  const output = engine._malloc(responseBufferBytes);
  if (!output) throw new Error("Could not allocate a model response buffer.");

  try {
    const status = engine.ccall(
      "cactus_complete",
      "number",
      ["string", "number", "number", "number", "number", "number"],
      [question, 0, 0, maxOutputTokens, output, responseBufferBytes],
    );
    if (status < 0) {
      throw new Error(
        engine.UTF8ToString(engine._cactus_last_error()) ||
          "Needle 3 inference failed.",
      );
    }
    return JSON.parse(engine.UTF8ToString(output));
  } finally {
    engine._free(output);
  }
}

worker.onmessage = async ({ data }: MessageEvent<NeedleRequest>) => {
  try {
    const started = performance.now();
    if (data.type === "load") {
      runtime ??= await loadRuntime(data.baseUrl);
      send({ type: "loaded", loadMs: performance.now() - started });
      return;
    }
    if (!runtime) throw new Error("Needle 3 is not loaded.");
    const response = complete(runtime, data);
    send({
      type: "result",
      response,
      inferenceMs: performance.now() - started,
    });
  } catch (error) {
    send({
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
