import type { TurnOutcome } from "../contract";
import type { DatasetSummary } from "./dataset";
import {
  capitalize,
  formatValue,
  groupLabel,
  groupName,
  unitWords,
} from "./format";

export type TurnState =
  | { kind: "running" }
  | { kind: "stopped" }
  | { kind: "failed"; message: string }
  | { kind: "done"; outcome: TurnOutcome };

export interface Turn {
  id: number;
  question: string;
  mode: TurnOutcome["mode"];
  /** The order book that was open when the question was asked. */
  data: DatasetSummary;
  state: TurnState;
}

export type IconName =
  | "answer"
  | "question"
  | "refused"
  | "covered"
  | "empty"
  | "message"
  | "problem"
  | "working";

export interface Verdict {
  icon: IconName;
  /** Short name of what happened, always shown beside the icon. */
  label: string;
  /** One line for the history list and for screen reader announcements. */
  summary: string;
}

/** Names what happened in a turn, in the same words everywhere. */
export function describeTurn({ state }: Turn): Verdict {
  if (state.kind === "running")
    return { icon: "working", label: "Working", summary: "Working on it" };
  if (state.kind === "stopped")
    return { icon: "empty", label: "Stopped", summary: "Stopped" };
  if (state.kind === "failed")
    return {
      icon: "problem",
      label: "Something went wrong",
      summary: "No answer",
    };

  const { outcome } = state;
  switch (outcome.kind) {
    case "clarification":
      return {
        icon: "question",
        label: "One more detail needed",
        summary: "Needs one more detail",
      };
    case "refusal":
      return outcome.reason === "protected_field"
        ? {
            icon: "refused",
            label: "Refused: private",
            summary: "Refused, private",
          }
        : {
            icon: "refused",
            label: "Can’t answer that",
            summary: "Not something it can answer",
          };
    case "help":
      return {
        icon: "message",
        label: "What you can ask",
        summary: "Help and examples",
      };
    case "message":
      return {
        icon: "message",
        label: "Reply from the hosted model",
        summary: "Written reply, no figure",
      };
    case "answer":
      break;
  }

  const { result } = outcome;
  switch (result.outcome) {
    case "empty":
      return {
        icon: "empty",
        label: "No matching orders",
        summary: "No matching orders",
      };
    case "withheld":
      return {
        icon: "covered",
        label: "Figure withheld",
        summary: "Withheld, too few customers",
      };
    case "invalid_request":
      return {
        icon: "problem",
        label: "Months not usable",
        summary: "Months not usable",
      };
    case "ok":
      break;
  }

  const show = (value: number) =>
    `${formatValue(value, result.value_unit)} ${unitWords(value, result.metric)}`;
  const [first, ...others] = result.rows ?? [];
  let summary = "No figure returned";
  if (result.value !== undefined) summary = show(result.value);
  else if (first && result.group_by) {
    const label = groupLabel(first.label, result.group_by);
    summary = others.length
      ? `${capitalize(groupName(result.group_by, 2))} ranked, ${label} first`
      : `${label}, ${show(first.value)}`;
  }
  return { icon: "answer", label: "Exact answer", summary };
}
