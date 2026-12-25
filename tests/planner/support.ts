import type {
  PlanDecision,
  Propose,
  QueryArguments,
  ToolDefinition,
} from "../../src/contract.ts";
import * as contract from "../../public/retail/contract.js";
import { groundOnly } from "../../src/planner/index.ts";

type Vocabulary = Parameters<typeof contract.defineActions>[0];

/** The tool schemas for one shop's names and months. */
export function toolsFor(vocabulary: Vocabulary): ToolDefinition[] {
  const { totalSales, rankSales } = contract.defineActions(vocabulary);
  return [totalSales, rankSales].map(({ name, description, inputSchema }) => ({
    name,
    description,
    parameters: inputSchema as ToolDefinition["parameters"],
  }));
}

export const sampleTools = toolsFor(contract);

/** A model that always gives the same response, and counts its runs. */
export function fakeModel(response: unknown) {
  const seen: { question: string; tools: ToolDefinition[] }[] = [];
  const propose: Propose = async (question, tools) => {
    seen.push({ question, tools });
    return { response, loadMs: 0, inferenceMs: 1 };
  };
  return { propose, seen };
}

export const delivered = (name: string, args: Record<string, unknown>) => ({
  success: true,
  function_calls: [{ name, arguments: args }],
  suppressed_calls: [],
  confidence: 0.9,
});

export const withheld = (name: string, args: Record<string, unknown>) => ({
  success: true,
  function_calls: [],
  suppressed_calls: [{ name, arguments: args }],
  confidence: 0.2,
});

/** The arguments plain code reads, or a short name for any other decision. */
export function reading(
  question: string,
  tools = sampleTools,
): QueryArguments | string {
  return outcomeOf(groundOnly(question, tools));
}

export function outcomeOf(decision: PlanDecision): QueryArguments | string {
  if (decision.kind === "call") return decision.arguments;
  if (decision.kind === "help") return "help";
  return decision.kind === "refusal" ? decision.reason : decision.missing;
}
