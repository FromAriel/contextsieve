// Answers a plain question for another agent. The caller needs no knowledge of
// the order book's fields: this picks the query, and says so in the reply.
// Bundled to public/retail/reader.js by scripts/build-reader.mjs.
import type {
  ActionName,
  QueryArguments,
  QueryResult,
  ToolDefinition,
} from "../contract.ts";
import { groundOnly } from "../planner/index.ts";
import { describeAnswer } from "./describe.ts";

export interface AskReply {
  status: "answered" | "needs_detail" | "declined" | "help";
  /** Not_understood questions may be retried as a typed query. */
  reason?: "protected_field" | "unsupported" | "not_understood";
  message: string;
  /** Complete questions that can be asked as they stand. */
  suggestions?: string[];
  action?: ActionName;
  query?: QueryArguments;
  result?: QueryResult;
}

export type RunQuery = (
  action: ActionName,
  query: QueryArguments,
) => QueryResult;

/** Tells the caller about a choice the question did not make. */
const assumption = ({ metric }: QueryArguments) =>
  metric === "units"
    ? " The question didn't name a measure, so this is units sold."
    : " The question didn't name a measure, so this is revenue.";

export function askSales(
  question: string,
  tools: ToolDefinition[],
  runQuery: RunQuery,
): AskReply {
  const decision = groundOnly(question, tools);
  if (decision.kind === "clarification")
    return {
      status: "needs_detail",
      message: decision.message,
      suggestions: decision.options.map((option) => option.question),
    };
  if (decision.kind === "help")
    return {
      status: "help",
      message: decision.message,
      suggestions: decision.questions,
    };
  if (decision.kind === "refusal")
    return {
      status: "declined",
      reason:
        decision.trace.found.refused === "unrecognised"
          ? "not_understood"
          : decision.reason,
      message: decision.message,
    };
  const { action, arguments: query, assumedMetric } = decision;
  const result = runQuery(action, query);
  return {
    status: "answered",
    message:
      describeAnswer(query, result) + (assumedMetric ? assumption(query) : ""),
    action,
    query,
    result,
  };
}
