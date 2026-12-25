import type { QueryResult, TurnOutcome } from "../contract";
import { privateFields, type DatasetSummary } from "./dataset";
import { definitions, el } from "./dom";
import { formatCount } from "./format";
import { icon } from "./icons";
import { minCustomers } from "./shop";

type Mode = TurnOutcome["mode"];

/** The returned JSON, one field or ranked row to a line. */
function resultText(result: QueryResult) {
  const lines = Object.entries(result)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => {
      const text = Array.isArray(value)
        ? `[\n${value.map((row) => `    ${JSON.stringify(row)}`).join(",\n")}\n  ]`
        : JSON.stringify(value);
      return `  ${JSON.stringify(name)}: ${text}`;
    });
  return ["{", ...lines.join(",\n").split("\n"), "}"].map((line) =>
    el("span", { class: "cs-code-line" }, `${line}\n`),
  );
}

function privateList(data: DatasetSummary) {
  return el(
    "ul",
    { class: "cs-private", role: "list" },
    ...privateFields(data).map((field) =>
      el(
        "li",
        {},
        icon("lock"),
        el("span", {}, field),
        el("span", { class: "cs-cover", "aria-hidden": "true" }),
      ),
    ),
  );
}

const destination = (mode: Mode, released: boolean) => {
  if (mode === "local")
    return "Your question stayed in this browser. Nothing was sent to a model provider.";
  return released
    ? "Hosted mode: your question and this result were sent to Otari. The private fields were not."
    : "Hosted mode: your question may have been sent to Otari.";
};

export function releasedPanel(
  result: QueryResult,
  bytes: number,
  mode: Mode,
  data: DatasetSummary,
): HTMLElement {
  return el(
    "section",
    { class: "cs-released" },
    el("div", { class: "cs-sieve", "aria-hidden": "true" }),
    el("h3", {}, "What was released"),
    el(
      "div",
      { class: "cs-released-sides" },
      el(
        "div",
        {},
        el(
          "h4",
          {},
          "Released: ",
          el("span", { class: "cs-bytes" }, `${formatCount(bytes)} bytes`),
        ),
        el("pre", { class: "cs-code" }, ...resultText(result)),
      ),
      el("div", {}, el("h4", {}, "Stayed private"), privateList(data)),
    ),
    el("p", {}, destination(mode, true)),
    el(
      "p",
      { class: "cs-small" },
      `A figure drawn from fewer than ${minCustomers} customers is withheld. That rule checks one answer at a time. It does not stop someone subtracting one allowed answer from another to work out a figure that was held back.`,
    ),
  );
}

/** Used when a turn ended without a result from the order book. */
export function nothingReleased(mode: Mode, data: DatasetSummary): HTMLElement {
  return el(
    "section",
    { class: "cs-released" },
    el("div", { class: "cs-sieve", "aria-hidden": "true" }),
    el("h3", {}, "What was released"),
    definitions("cs-facts", [
      ["Released", "Nothing from the order book"],
      ["Stayed private", privateFields(data).join(", ")],
    ]),
    el("p", {}, destination(mode, false)),
  );
}
