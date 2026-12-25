// Loads the vendored Cognizant runtime and the site's own published modules.
// Both are served unbundled, so they are imported by URL.
import type { ToolDefinition } from "./contract";
import type { Order } from "./orders/read-order-file";

export interface ChatMessage {
  role: string;
  content: string;
  name?: string;
}

interface ChatRequest {
  messages: ChatMessage[];
  tools: unknown[];
  signal?: AbortSignal;
}

interface ChatCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ReferenceEngine {
  loadTop(): Promise<unknown>;
  resetHistory(): void;
  runTurn(question: string): Promise<{ text: string }>;
  actions: {
    catalog(scope: { base: string; network: string }): {
      name: string;
      description: string;
      inputSchema: ToolDefinition["parameters"];
    }[];
  };
  top: {
    base: string;
    network: { name: string };
    llm: {
      chat(
        request: ChatRequest,
      ): Promise<{ content: string; toolCalls: ChatCall[] }>;
    };
  };
}

interface ReferenceRuntime {
  Engine: new (options: {
    originUrl: string;
    byokKey?: string;
    modelOverride?: string;
    routerOverride?: string;
  }) => ReferenceEngine;
}

interface OrderBook {
  currentDataset(): {
    vocabulary: { products: string[]; categories: string[]; regions: string[] };
  };
  summarizeDataset(): {
    orderCount: number;
    firstDay: string;
    lastDay: string;
  };
  openDataset(orders: Order[]): unknown;
  useSampleDataset(): unknown;
}

// Hosted Otari's documented tool-calling model and endpoint for EU-issued keys.
export const hostedModel = "alibaba/qwen3.8-flash";
const otariEuRouter = "https://eu.api.otari.ai/api/v1";
const euKeyPrefix = "otk_v1_eu_";
export const baseUrl = new URL(import.meta.env.BASE_URL, location.href);

const importPublished = (path: string): Promise<unknown> =>
  import(/* @vite-ignore */ new URL(path, baseUrl).href);

/** Shares one module, and so one open order book, with the registered actions. */
export const loadOrderBook = () =>
  importPublished("retail/dataset.js") as Promise<OrderBook>;

export async function loadEngine(byokKey?: string) {
  const { Engine } = (await importPublished(
    "runtime/engine.js",
  )) as ReferenceRuntime;
  const engine = new Engine({
    originUrl: baseUrl.href,
    byokKey,
    modelOverride: byokKey ? hostedModel : undefined,
    routerOverride: byokKey?.startsWith(euKeyPrefix)
      ? otariEuRouter
      : undefined,
  });
  await engine.loadTop();
  return engine;
}
