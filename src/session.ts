import type {
  ActionName,
  PlanDecision,
  QueryArguments,
  QueryResult,
  RunTurn,
  ToolDefinition,
  TurnOutcome,
} from "./contract";
import { createNeedleClient } from "./needle-client";
import { orderFileTemplate, readOrderFile } from "./orders/read-order-file";
import { createPlanner, groundOnly, type TimedDecision } from "./planner";
import type { AskReply } from "./reader/ask-sales";
import {
  baseUrl,
  hostedModel,
  loadEngine,
  loadOrderBook,
  type ChatMessage,
  type ReferenceEngine,
} from "./runtime";
import type { DatasetSummary } from "./ui/app";

const toolPrefix = "website_";
/** The planner fills in these. ask_sales is for agents that send a question. */
const plannedActions: readonly string[] = ["total_sales", "rank_sales"];

function readTools(engine: ReferenceEngine): ToolDefinition[] {
  const { base, network } = engine.top;
  return engine.actions
    .catalog({ base, network: network.name })
    .filter(({ name }) => plannedActions.includes(name))
    .map(({ name, description, inputSchema }) => ({
      name,
      description,
      parameters: inputSchema,
    }));
}

/** Reads the runtime's receipt for a site action, or undefined for other tools. */
function readReceipt(message: ChatMessage | undefined) {
  if (message?.role !== "tool" || !message.name?.startsWith(toolPrefix)) return;
  const receipt = JSON.parse(message.content) as Record<string, unknown>;
  if (receipt.status !== "succeeded" || !receipt.result)
    throw new Error("The sales query could not be completed.");
  const name = message.name.slice(toolPrefix.length);
  if (plannedActions.includes(name))
    return {
      action: name as ActionName,
      receipt,
      result: receipt.result as QueryResult,
    };
  // ask_sales reports the query it chose. It has none if it did not answer.
  const { action, query, result } = receipt.result as AskReply;
  if (action && query && result) return { action, query, receipt, result };
}
type Receipt = NonNullable<ReturnType<typeof readReceipt>>;

const answerFrom = (
  { action, receipt, result }: Receipt,
  args: QueryArguments,
) => ({
  kind: "answer" as const,
  action,
  arguments: args,
  result,
  receipt,
  returnedBytes: new TextEncoder().encode(JSON.stringify(result)).length,
});

/** Connects the planner, the Cognizant runtime and the open order book. */
export async function createSession() {
  const book = await loadOrderBook();
  const needle = createNeedleClient(baseUrl.href);
  let localEngine: Promise<ReferenceEngine> | undefined;
  let timings = { loadMs: 0, inferenceMs: 0 };
  let source: DatasetSummary["source"] = "sample";

  function summarize(): DatasetSummary {
    const { orderCount, firstDay, lastDay } = book.summarizeDataset();
    // Only the names are read here. The dataset also holds the order rows.
    const { products, categories, regions } = book.currentDataset().vocabulary;
    return {
      source,
      orders: orderCount,
      firstDay,
      lastDay,
      products,
      categories,
      regions,
    };
  }

  async function runLocal(
    question: string,
    doubleCheck: boolean,
    onStatus: (message: string) => void,
    signal?: AbortSignal,
  ): Promise<TurnOutcome> {
    const engine = await (localEngine ??= loadEngine().catch((error) => {
      localEngine = undefined;
      throw error;
    }));
    const tools = readTools(engine);
    const reading = groundOnly(question, tools);
    // The runtime allows 90 seconds a turn, so a slow first download happens before it.
    if (doubleCheck && reading.kind === "call")
      timings.loadMs = await needle.prepare(onStatus, signal);

    const checked = createPlanner({
      propose: async (text, offered, turnSignal) => {
        const reply = await needle.run(
          text,
          JSON.stringify(offered),
          onStatus,
          turnSignal,
        );
        timings.inferenceMs = reply.inferenceMs;
        return reply;
      },
    });
    let decision: TimedDecision | undefined;
    let answered: Receipt | undefined;
    engine.resetHistory();
    // Replace only the inference transport. Cognizant owns the turn and tool dispatch.
    engine.top.llm.chat = async ({ messages, signal: turnSignal }) => {
      const input = messages.at(-1);
      answered = readReceipt(input);
      if (answered) return { content: "Done.", toolCalls: [] };
      if (input?.role !== "user")
        throw new Error("The sales query could not be completed.");

      const signals = [signal, turnSignal].filter((item) => !!item);
      decision = doubleCheck
        ? await checked.plan(
            question,
            tools,
            signals.length ? AbortSignal.any(signals) : undefined,
          )
        : reading;
      if (decision.kind !== "call")
        return { content: decision.message, toolCalls: [] };
      onStatus("Working out the answer…");
      return {
        content: "",
        toolCalls: [
          {
            id: "local-sales-query",
            type: "function",
            function: {
              name: toolPrefix + decision.action,
              arguments: JSON.stringify(decision.arguments),
            },
          },
        ],
      };
    };

    await engine.runTurn(question);
    signal?.throwIfAborted();
    // TypeScript cannot see the assignments made inside the callback.
    const plan = decision as (PlanDecision & TimedDecision) | undefined;
    const receipt = answered as Receipt | undefined;
    if (!plan) throw new Error("The question could not be planned.");
    if (plan.kind !== "call") {
      const { timings: _timings, ...outcome } = plan;
      return { ...outcome, mode: "local" };
    }
    if (!receipt) throw new Error("The sales query could not be completed.");
    return {
      ...answerFrom(receipt, plan.arguments),
      ...(plan.assumedMetric ? { assumedMetric: true } : {}),
      mode: "local",
      trace: plan.trace,
    };
  }

  async function runHosted(
    question: string,
    hostedKey: string,
    signal?: AbortSignal,
  ): Promise<TurnOutcome> {
    const engine = await loadEngine(hostedKey);
    const client = engine.top.llm;
    const chat = client.chat.bind(client);
    let answer: Receipt | undefined;
    let args: QueryArguments | undefined;
    client.chat = async (request) => {
      signal?.throwIfAborted();
      answer = readReceipt(request.messages.at(-1)) ?? answer;
      const reply = await chat({
        ...request,
        signal: request.signal
          ? AbortSignal.any([request.signal, ...(signal ? [signal] : [])])
          : signal,
      });
      const call = reply.toolCalls
        .filter((item) => item.function.name.startsWith(toolPrefix))
        .at(-1);
      if (call) args = JSON.parse(call.function.arguments) as QueryArguments;
      return reply;
    };
    const { text } = await engine.runTurn(question);
    signal?.throwIfAborted();
    const receipt = answer as Receipt | undefined;
    const query = receipt?.query ?? args;
    if (receipt && query)
      return { ...answerFrom(receipt, query), mode: "hosted" };
    return { kind: "message", message: text, mode: "hosted" };
  }

  const runTurn: RunTurn = async (
    question,
    { hostedKey, doubleCheck = false, onStatus, signal },
  ) => {
    signal?.throwIfAborted();
    // An owner's product names and results must not reach a hosted model.
    if (hostedKey && source === "file")
      throw new Error("Your own file can only be used in this browser.");
    const started = performance.now();
    timings = { loadMs: 0, inferenceMs: 0 };
    if (hostedKey) onStatus(`Asking ${hostedModel} through Otari…`);
    const outcome = hostedKey
      ? await runHosted(question, hostedKey, signal)
      : await runLocal(question, doubleCheck, onStatus, signal);
    return {
      ...outcome,
      timings: { ...timings, totalMs: performance.now() - started },
    };
  };

  /** Actions keep the dataset they were registered with, so make a new engine. */
  function changed(next: DatasetSummary["source"]) {
    source = next;
    localEngine = undefined;
    return summarize();
  }

  return {
    runTurn,
    dataset: {
      sample: summarize(),
      template: orderFileTemplate,
      async open(file: File) {
        book.openDataset(await readOrderFile(file));
        return changed("file");
      },
      async useSample() {
        book.useSampleDataset();
        return changed("sample");
      },
    },
  };
}
