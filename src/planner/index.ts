import type {
  PlanDecision,
  PlannerTrace,
  Propose,
  ToolDefinition,
} from "../contract.ts";
import { readCatalog, type Catalog } from "./catalog.ts";
import { findConflicts, readModel } from "./check.ts";
import {
  clarificationFor,
  exampleQuestions,
  mismatchFor,
  refusalFor,
} from "./decide.ts";
import { ground, type Grounding } from "./ground.ts";
import { helpFor } from "./help.ts";
import { narrowTools } from "./narrow.ts";

export type TimedDecision = PlanDecision & {
  timings?: { loadMs: number; inferenceMs: number };
};

/** Trace entries hold only schema values and reason codes, never the question. */
function foundIn(grounding: Grounding): PlannerTrace["found"] {
  if (grounding.state === "help") return { help: grounding.topic };
  if (grounding.state === "refused")
    return {
      refused:
        grounding.reason === "unsupported"
          ? grounding.detail
          : grounding.reason,
    };
  const { action, facts } = grounding;
  if (grounding.state === "complete") return { action, ...facts };
  const { missing, unclearName } = grounding;
  return {
    action,
    ...facts,
    missing,
    ...(unclearName.length ? { unclearName } : {}),
  };
}

function decide(grounding: Grounding, catalog: Catalog): PlanDecision {
  const trace = { found: foundIn(grounding) };
  switch (grounding.state) {
    case "help":
      return {
        ...helpFor(grounding.topic, catalog, exampleQuestions(catalog)),
        trace,
      };
    case "refused":
      return { ...refusalFor(grounding, catalog), trace };
    case "incomplete":
      return { ...clarificationFor(grounding, catalog), trace };
    case "complete":
      return {
        kind: "call",
        action: grounding.action,
        arguments: grounding.facts,
        ...(grounding.assumedMetric ? { assumedMetric: true } : {}),
        trace,
      };
  }
}

/** The decision plain code makes alone, to measure what the model adds. */
export function groundOnly(
  question: string,
  tools: ToolDefinition[],
): PlanDecision {
  const catalog = readCatalog(tools);
  return decide(ground(question, catalog), catalog);
}

/**
 * Plans one question. The model runs only when plain code has a complete
 * reading, and a call is returned only when the two agree.
 */
export function createPlanner({
  propose,
  openChoices = false,
}: {
  propose: Propose;
  /** Leaves metric and order to the model, to measure how well it reads. */
  openChoices?: boolean;
}) {
  async function plan(
    question: string,
    tools: ToolDefinition[],
    signal?: AbortSignal,
  ): Promise<TimedDecision> {
    signal?.throwIfAborted();
    const catalog = readCatalog(tools);
    const grounding = ground(question, catalog);
    if (grounding.state !== "complete") return decide(grounding, catalog);

    const { action, facts } = grounding;
    const { offered, settledByCode, narrowedByCode } = narrowTools(
      action,
      facts,
      catalog,
      openChoices,
    );
    const { response, loadMs, inferenceMs } = await propose(
      question,
      [offered],
      signal,
    );
    signal?.throwIfAborted();
    const reading = readModel(response);
    const conflicts = findConflicts(reading, action, facts, settledByCode);
    const trace: PlannerTrace = {
      found: {
        ...foundIn(grounding),
        narrowedByCode,
        ...(settledByCode.length ? { settledByCode } : {}),
      },
      offered: [offered],
      ...(reading.proposal ? { proposed: reading.proposal } : {}),
      withheldByModel: reading.withheld,
      ...(reading.confidence === undefined
        ? {}
        : { confidence: reading.confidence }),
      conflicts,
    };
    const timings = { loadMs, inferenceMs };
    if (conflicts.length > 0)
      return {
        ...mismatchFor(action, facts, catalog, question),
        trace,
        timings,
      };
    return { ...decide(grounding, catalog), trace, timings };
  }
  return { plan };
}
