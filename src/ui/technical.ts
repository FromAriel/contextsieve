import type { TurnOutcome } from "../contract";
import { definitions, el } from "./dom";
import { formatDuration } from "./format";
import { modelName } from "./shop";

function record(title: string, value: unknown) {
  return [
    el("h4", {}, title),
    el(
      "pre",
      { class: "cs-code", tabindex: 0, role: "group", "aria-label": title },
      JSON.stringify(value, null, 2),
    ),
  ];
}

/** Reader, timing, trace and receipt, folded away for technical visitors. */
export function technicalDetails(outcome: TurnOutcome): HTMLElement {
  const { mode, timings, trace } = outcome;
  const facts: [string, string][] = [
    [
      "Read by",
      mode === "hosted"
        ? "A hosted model at Otari"
        : `Plain code${trace?.offered ? `, checked by ${modelName}` : ""}, in this browser`,
    ],
  ];
  if (outcome.kind === "answer") facts.push(["Action", outcome.action]);
  if (timings?.loadMs)
    facts.push([`Loading ${modelName}`, formatDuration(timings.loadMs)]);
  if (timings?.inferenceMs)
    facts.push([`${modelName}'s check`, formatDuration(timings.inferenceMs)]);
  if (timings) facts.push(["Whole turn", formatDuration(timings.totalMs)]);
  return el(
    "details",
    { class: "cs-technical" },
    el("summary", {}, "Technical details"),
    definitions("cs-facts", facts),
    ...(outcome.kind === "answer"
      ? record("Arguments the action ran with", outcome.arguments)
      : []),
    ...(trace ? record("How the question was planned", trace) : []),
    ...(outcome.kind === "answer"
      ? record("Action receipt", outcome.receipt)
      : []),
  );
}
