import type { TurnOutcome } from "../contract";
import { answerBody } from "./answer";
import { button, el } from "./dom";
import { icon } from "./icons";
import { nothingReleased, releasedPanel } from "./released";
import { modelDownload, modelName } from "./shop";
import { technicalDetails } from "./technical";
import { describeTurn, type Turn } from "./turns";

export interface SlipActions {
  ask(question: string): void;
  /** Runs a wording the visitor picked after Needle disagreed, unchecked. */
  confirm(question: string): void;
  edit(question: string): void;
  cancel(): void;
}

/** Live parts of the slip shown while a question is running. */
export interface Progress {
  status: HTMLElement;
  elapsed: HTMLElement;
}

const holeCount = 9;

function runningBody(actions: SlipActions, showDownloadNote: boolean) {
  const progress: Progress = {
    status: el("p", { class: "cs-statement" }, "Starting…"),
    elapsed: el("span", { class: "cs-elapsed" }, "0 s"),
  };
  const holes = Array.from({ length: holeCount }, (_, index) => {
    const hole = el("span");
    hole.style.setProperty("--step", String(index));
    return hole;
  });
  const body = el(
    "div",
    { class: "cs-running" },
    progress.status,
    el("div", { class: "cs-progress", "aria-hidden": "true" }, ...holes),
    showDownloadNote &&
      el(
        "p",
        {},
        `The first double-check downloads ${modelName}, about ${modelDownload}. Later questions reuse it.`,
      ),
    el(
      "div",
      { class: "cs-actions" },
      button("Cancel", actions.cancel),
      progress.elapsed,
    ),
  );
  return { body, progress };
}

function outcomeBody(outcome: TurnOutcome, turn: Turn, actions: SlipActions) {
  switch (outcome.kind) {
    case "answer":
      return [
        answerBody(outcome, turn.data),
        releasedPanel(
          outcome.result,
          outcome.returnedBytes,
          outcome.mode,
          turn.data,
        ),
      ];
    case "clarification":
      return [
        el(
          "div",
          { class: "cs-reply" },
          el("p", { class: "cs-statement" }, outcome.message),
          el(
            "ul",
            { class: "cs-options", role: "list" },
            ...outcome.options.map(({ label, question }) => {
              const option = button("", () =>
                outcome.missing === "mismatch"
                  ? actions.confirm(question)
                  : actions.ask(question),
              );
              option.className = "cs-option";
              option.append(el("strong", {}, label), el("span", {}, question));
              return el("li", {}, option);
            }),
          ),
        ),
        nothingReleased(turn.mode, turn.data),
      ];
    case "help":
      return [
        el(
          "div",
          { class: "cs-reply" },
          el("p", { class: "cs-prose" }, outcome.message),
          el(
            "ul",
            { class: "cs-options", role: "list" },
            ...outcome.questions.map((question) =>
              el(
                "li",
                {},
                button(question, () => actions.ask(question), "cs-option"),
              ),
            ),
          ),
        ),
      ];
    case "refusal":
      return [
        el(
          "div",
          { class: "cs-reply" },
          el("p", { class: "cs-statement" }, outcome.message),
          el(
            "p",
            {},
            outcome.reason === "protected_field"
              ? "Totals and rankings are fine to ask for. Details about a customer or a single order are not."
              : "It can total or rank items sold and revenue, by whole months, for the products, categories and regions in the order book.",
          ),
        ),
        nothingReleased(turn.mode, turn.data),
      ];
    case "message":
      return [
        el(
          "div",
          { class: "cs-reply" },
          el("blockquote", { class: "cs-prose" }, outcome.message),
          el(
            "p",
            {},
            "The hosted model wrote this itself, without asking the order book. Treat any number in it as unchecked.",
          ),
        ),
        nothingReleased(turn.mode, turn.data),
      ];
  }
}

function endedBody(title: string, detail: string, turn: Turn) {
  return el(
    "div",
    { class: "cs-reply" },
    el("p", { class: "cs-statement" }, title),
    el("p", {}, detail),
    turn.mode === "hosted" &&
      el("p", {}, "Your question may already have been sent to Otari."),
  );
}

/** Builds everything shown for one question. */
export function renderSlip(
  turn: Turn,
  actions: SlipActions,
  showDownloadNote: boolean,
) {
  const { state, question } = turn;
  const verdict = describeTurn(turn);
  const heading = el("h2", { tabindex: -1 }, question);
  const slip = el(
    "article",
    { class: "cs-slip", "data-state": verdict.icon },
    el(
      "header",
      { class: "cs-slip-header" },
      el("p", { class: "cs-verdict" }, icon(verdict.icon), verdict.label),
      heading,
    ),
  );

  let progress: Progress | undefined;
  if (state.kind === "running") {
    const running = runningBody(actions, showDownloadNote);
    progress = running.progress;
    slip.append(running.body);
    return { slip, heading, progress };
  }

  if (state.kind === "done")
    slip.append(...outcomeBody(state.outcome, turn, actions));
  else if (state.kind === "failed")
    slip.append(endedBody("No answer this time.", state.message, turn));
  else
    slip.append(
      endedBody("Stopped.", "No answer was shown for this question.", turn),
    );

  const footer = el("footer", { class: "cs-slip-footer" });
  if (state.kind !== "done")
    footer.append(
      button(
        state.kind === "failed" ? "Try again" : "Ask it again",
        () => actions.ask(question),
        "cs-button cs-primary",
      ),
    );
  footer.append(button("Edit question", () => actions.edit(question)));
  if (state.kind === "done") footer.append(technicalDetails(state.outcome));
  slip.append(footer);
  return { slip, heading, progress };
}
