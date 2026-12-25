// Types shared by the planner, the turn runner and the interface.
// Allowed values live in public/retail/contract.js and reach the browser code
// through the registered tool schemas.

export type ActionName = "total_sales" | "rank_sales";
export type Metric = "units" | "revenue";
export type Grouping = "product" | "category" | "region" | "month";

export interface QueryArguments {
  metric: Metric;
  period: string;
  start_month?: string;
  end_month?: string;
  product?: string;
  category?: string;
  region?: string;
  group_by?: Grouping;
  order?: "highest" | "lowest";
  limit?: number;
}

export interface QueryResult {
  outcome: "ok" | "empty" | "withheld" | "invalid_request";
  reason?: "small_group" | "bad_month_range";
  metric: Metric;
  value_unit: "items" | "usd_cents";
  /** Inclusive resolved dates, YYYY-MM-DD. */
  start_day?: string;
  end_day?: string;
  /** total_sales only. */
  value?: number;
  /** rank_sales only. */
  group_by?: Grouping;
  order?: "highest" | "lowest";
  rows?: { label: string; value: number }[];
  withheld_groups?: number;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
    additionalProperties?: false;
  };
}

export interface Clarification {
  kind: "clarification";
  missing: "metric" | "period" | "grouping" | "mismatch";
  message: string;
  /** Each option is a complete question that can be asked as it stands. */
  options: { label: string; question: string }[];
}

export interface Refusal {
  kind: "refusal";
  reason: "protected_field" | "unsupported";
  message: string;
}

/** Says what can be asked. No sales data is read for it. */
export interface Help {
  kind: "help";
  message: string;
  /** Complete questions that can be asked as they stand. */
  questions: string[];
}

/** What the planner decided before any data was read. */
export type PlanDecision = (
  | {
      kind: "call";
      action: ActionName;
      arguments: QueryArguments;
      /** The question named no measure, so a sensible one was chosen. */
      assumedMetric?: true;
    }
  | Clarification
  | Refusal
  | Help
) & { trace: PlannerTrace };

export interface PlannerTrace {
  /** Facts that plain code found in the question. */
  found: Record<string, unknown>;
  /** The narrowed tool schemas offered to the model, if it ran. */
  offered?: ToolDefinition[];
  /** The model's proposal before checking. */
  proposed?: { action: string; arguments: Record<string, unknown> };
  /** True when the model runtime withheld the proposal for low confidence. */
  withheldByModel?: boolean;
  confidence?: number;
  /** Differences between the proposal and the question. */
  conflicts?: string[];
}

/** Runs the local model once. `response` is Needle's parsed JSON. */
export type Propose = (
  question: string,
  tools: ToolDefinition[],
  signal?: AbortSignal,
) => Promise<{ response: unknown; loadMs: number; inferenceMs: number }>;

/** What one question produced, ready to display. */
export type TurnOutcome = (
  | {
      kind: "answer";
      action: ActionName;
      arguments: QueryArguments;
      result: QueryResult;
      receipt: Record<string, unknown>;
      /** UTF-8 size of the result that was returned to the requester. */
      returnedBytes: number;
      assumedMetric?: true;
    }
  | Clarification
  | Refusal
  | Help
  /** Hosted models may reply in prose without calling an action. */
  | { kind: "message"; message: string }
) & {
  mode: "local" | "hosted";
  timings?: { loadMs: number; inferenceMs: number; totalMs: number };
  trace?: PlannerTrace;
};

export type RunTurn = (
  question: string,
  options: {
    /** Present only when the visitor chose hosted inference. Memory only. */
    hostedKey?: string;
    /** Has Needle check plain code's reading. Local mode only. */
    doubleCheck?: boolean;
    onStatus: (message: string) => void;
    signal?: AbortSignal;
  },
) => Promise<TurnOutcome>;
