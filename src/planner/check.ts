import type { ActionName, QueryArguments } from "../contract.ts";
import { queryFields, type QueryField } from "./query.ts";

export interface Proposal {
  action: string;
  arguments: Record<string, unknown>;
}

export interface ModelReading {
  proposal?: Proposal;
  /** How many calls the model proposed. Only one can be used. */
  count: number;
  /** True when the runtime held the proposal back for low confidence. */
  withheld: boolean;
  confidence?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readCall(call: unknown): Proposal | undefined {
  if (!isRecord(call) || typeof call.name !== "string") return undefined;
  let values = call.arguments;
  if (typeof values === "string") {
    try {
      values = JSON.parse(values);
    } catch {
      return undefined;
    }
  }
  return isRecord(values)
    ? { action: call.name, arguments: values }
    : undefined;
}

/** Reads delivered and withheld calls from Needle's response. */
export function readModel(response: unknown): ModelReading {
  // The runtime reports a call it could not finish writing as a failure.
  if (isRecord(response) && response.error_code === "truncated")
    return { count: 1, withheld: false };
  if (!isRecord(response) || response.success !== true)
    throw new Error("The local model returned an unsuccessful response.");
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  const delivered = list(response.function_calls);
  const withheld = list(response.suppressed_calls);
  const proposal = readCall(delivered[0] ?? withheld[0]);
  return {
    ...(proposal ? { proposal } : {}),
    count: delivered.length + withheld.length,
    withheld: delivered.length === 0 && withheld.length > 0,
    ...(typeof response.confidence === "number"
      ? { confidence: response.confidence }
      : {}),
  };
}

/**
 * Lists every difference between the proposal and the question. Fields that
 * plain code settled may be left out by the model, but may not be contradicted.
 */
export function findConflicts(
  { proposal, count }: ModelReading,
  action: ActionName,
  facts: QueryArguments,
  settledByCode: readonly QueryField[],
): string[] {
  if (count === 0) return ["The model proposed no action."];
  if (count > 1) return ["The model proposed more than one action."];
  if (!proposal) return ["The model's proposal could not be read."];
  const conflicts: string[] = [];
  if (proposal.action !== action)
    conflicts.push(`The model did not choose ${action}.`);

  const known: readonly string[] = queryFields;
  if (Object.keys(proposal.arguments).some((field) => !known.includes(field)))
    conflicts.push("The model added a field that does not exist.");
  for (const field of queryFields) {
    const expected = facts[field];
    const proposed = proposal.arguments[field];
    if (proposed === expected) continue;
    if (proposed === undefined) {
      if (!settledByCode.includes(field))
        conflicts.push(`The model left out ${field}.`);
    } else if (expected === undefined)
      conflicts.push(`The model added ${field}, which was not asked for.`);
    else conflicts.push(`The model's ${field} does not match the question.`);
  }
  return conflicts;
}
