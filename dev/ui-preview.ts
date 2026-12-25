// Development only. Mounts the interface with sample replies and no model.
import type {
  PlannerTrace,
  QueryArguments,
  QueryResult,
  RunTurn,
  TurnOutcome,
} from "../src/contract";
import {
  orderFileTemplate,
  readOrderFile,
} from "../src/orders/read-order-file";
import { mountApp, type DatasetSummary } from "../src/ui/app";

type Reply = TurnOutcome extends infer Outcome
  ? Outcome extends TurnOutcome
    ? Omit<Outcome, "mode">
    : never
  : never;

const lastQuarter = { start_day: "2026-07-01", end_day: "2026-09-30" };
const thisMonth = { start_day: "2026-10-01", end_day: "2026-10-15" };
const thisYear = { start_day: "2026-01-01", end_day: "2026-10-15" };
const allTime = { start_day: "2025-07-01", end_day: "2026-10-15" };
const units = { metric: "units", value_unit: "items" } as const;
const revenue = { metric: "revenue", value_unit: "usd_cents" } as const;

function answer(query: QueryArguments, result: QueryResult): Reply {
  const action = query.group_by ? "rank_sales" : "total_sales";
  const trace: PlannerTrace = {
    found: { metric: query.metric, period: query.period },
    proposed: { action, arguments: { ...query } },
    confidence: 0.91,
    conflicts: [],
  };
  return {
    kind: "answer",
    action,
    arguments: query,
    result,
    receipt: { action, status: "succeeded", result },
    returnedBytes: new TextEncoder().encode(JSON.stringify(result)).length,
    trace,
  };
}

/** Figures match public/retail/sales.js. */
const samples: Record<string, { question: string; reply: Reply | Error }> = {
  total: {
    question: "How many units of Blue Ceramic Bowl sold last quarter?",
    reply: answer(
      { metric: "units", period: "last_quarter", product: "Blue Ceramic Bowl" },
      { outcome: "ok", ...units, ...lastQuarter, value: 101 },
    ),
  },
  revenue: {
    question: "How much money did we make last year?",
    reply: answer(
      { metric: "revenue", period: "last_year" },
      {
        outcome: "ok",
        ...revenue,
        start_day: "2025-01-01",
        end_day: "2025-12-31",
        value: 4191500,
      },
    ),
  },
  ranking: {
    question: "Rank the products by revenue this month.",
    reply: answer(
      {
        metric: "revenue",
        period: "this_month",
        group_by: "product",
        order: "highest",
      },
      {
        outcome: "ok",
        ...revenue,
        group_by: "product",
        order: "highest",
        ...thisMonth,
        rows: [
          { label: "Brass Desk Lamp", value: 193500 },
          { label: "Wool Throw", value: 158400 },
          { label: "Blue Ceramic Bowl", value: 33600 },
          { label: "Paper Lantern", value: 19800 },
          { label: "Linen Napkin", value: 9900 },
        ],
        withheld_groups: 3,
      },
    ),
  },
  "ten rows": {
    question: "Rank the months by units sold, all time.",
    reply: answer(
      {
        metric: "units",
        period: "all_time",
        group_by: "month",
        order: "highest",
      },
      {
        outcome: "ok",
        ...units,
        group_by: "month",
        order: "highest",
        ...allTime,
        rows: [
          { label: "2025-07", value: 235 },
          { label: "2026-01", value: 228 },
          { label: "2025-08", value: 227 },
          { label: "2025-09", value: 227 },
          { label: "2025-11", value: 218 },
          { label: "2026-07", value: 209 },
          { label: "2025-12", value: 207 },
          { label: "2026-03", value: 204 },
          { label: "2026-04", value: 204 },
          { label: "2026-06", value: 200 },
        ],
        withheld_groups: 0,
      },
    ),
  },
  "one row": {
    question: "Which product brought in the most money this year?",
    reply: answer(
      {
        metric: "revenue",
        period: "this_year",
        group_by: "product",
        order: "highest",
        limit: 1,
      },
      {
        outcome: "ok",
        ...revenue,
        group_by: "product",
        order: "highest",
        ...thisYear,
        rows: [{ label: "Brass Desk Lamp", value: 1754400 }],
        withheld_groups: 0,
      },
    ),
  },
  empty: {
    question: "How many Walnut Wall Clocks sold in the West this month?",
    reply: answer(
      {
        metric: "units",
        period: "this_month",
        product: "Walnut Wall Clock",
        region: "West",
      },
      { outcome: "empty", ...units, ...thisMonth },
    ),
  },
  withheld: {
    question: "What was Walnut Wall Clock revenue this month?",
    reply: answer(
      {
        metric: "revenue",
        period: "this_month",
        product: "Walnut Wall Clock",
      },
      {
        outcome: "withheld",
        reason: "small_group",
        ...revenue,
        ...thisMonth,
      },
    ),
  },
  "bad months": {
    question: "How many units sold from September to June 2026?",
    reply: answer(
      {
        metric: "units",
        period: "custom_months",
        start_month: "2026-09",
        end_month: "2026-06",
      },
      { outcome: "invalid_request", reason: "bad_month_range", ...units },
    ),
  },
  clarification: {
    question: "What was the best product last quarter?",
    reply: {
      kind: "clarification",
      missing: "metric",
      message: "Best by items sold, or by revenue?",
      options: [
        {
          label: "Items sold",
          question: "Which product sold the most units last quarter?",
        },
        {
          label: "Revenue",
          question: "Which product had the highest revenue last quarter?",
        },
      ],
    },
  },
  refusal: {
    question: "Which customers bought the Wool Throw?",
    reply: {
      kind: "refusal",
      reason: "protected_field",
      message: "Customer details never leave the order book.",
    },
  },
  unsupported: {
    question: "What will we sell next month?",
    reply: {
      kind: "refusal",
      reason: "unsupported",
      message: "This tool can’t make forecasts.",
    },
  },
  message: {
    question: "Hello, what can you do?",
    reply: {
      kind: "message",
      message:
        "I can help with sales questions for this shop. Ask me for a total or a ranking, for example units sold by product last quarter.",
    },
  },
  error: {
    question: "What was total revenue in the North last month?",
    reply: new Error("The model file could not be downloaded."),
  },
};

const stateSelect =
  document.querySelector<HTMLSelectElement>("#preview-state")!;
const delaySelect =
  document.querySelector<HTMLSelectElement>("#preview-delay")!;
const byQuestion = "";
for (const name of [byQuestion, ...Object.keys(samples)])
  stateSelect.add(new Option(name || "whatever fits the question", name));

function wait(milliseconds: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

const runTurn: RunTurn = async (question, { hostedKey, onStatus, signal }) => {
  const sample =
    samples[stateSelect.value] ??
    Object.values(samples).find((entry) => entry.question === question) ??
    samples.total;
  onStatus(
    hostedKey
      ? "Asking the hosted model…"
      : "Loading Needle 3 and WebAssembly…",
  );
  await wait(Number(delaySelect.value), signal);
  if (sample.reply instanceof Error) throw sample.reply;
  if (hostedKey) return { ...sample.reply, mode: "hosted" };
  return {
    ...sample.reply,
    mode: "local",
    timings: { loadMs: 4180, inferenceMs: 1730, totalMs: 5960 },
  };
};

const sampleShop: DatasetSummary = {
  source: "sample",
  orders: 900,
  firstDay: "2025-07-01",
  lastDay: "2026-10-15",
  products: [
    "Blue Ceramic Bowl",
    "Oak Cutting Board",
    "Linen Napkin",
    "Wool Throw",
    "Brass Desk Lamp",
    "Paper Lantern",
    "Glass Bud Vase",
    "Walnut Wall Clock",
  ],
  categories: ["Kitchen", "Textiles", "Lighting", "Decor"],
  regions: ["North", "South", "East", "West"],
};

async function open(file: File): Promise<DatasetSummary> {
  await wait(Number(delaySelect.value));
  const orders = await readOrderFile(file);
  const days = orders.map((order) => order.day).sort();
  const names = (field: "product" | "category" | "region") => [
    ...new Set(orders.map((order) => order[field])),
  ];
  return {
    source: "file",
    orders: orders.length,
    firstDay: days[0],
    lastDay: days[days.length - 1],
    products: names("product"),
    categories: names("category"),
    regions: names("region"),
  };
}

mountApp(document.querySelector<HTMLElement>("#app")!, {
  runTurn,
  examples: ["total", "ranking", "clarification", "refusal"].map(
    (name) => samples[name].question,
  ),
  dataset: {
    open,
    useSample: async () => sampleShop,
    template: orderFileTemplate,
    sample: sampleShop,
  },
});
