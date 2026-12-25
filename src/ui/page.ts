import { definitions, el } from "./dom";
import { describeDataset, type DatasetSummary } from "./dataset";
import { formatCount, formatDay } from "./format";
import { illustration, mark } from "./icons";
import { maxNamesShown, maxQuestionLength } from "./shop";

export function pageHeader() {
  return el(
    "header",
    { class: "cs-header" },
    el("p", { class: "cs-brand" }, mark(), "ContextSieve"),
  );
}

export function introduction() {
  return el(
    "div",
    { class: "cs-intro" },
    el(
      "div",
      {},
      el("h1", {}, "Ask about the shop’s sales. The order book stays shut."),
      el(
        "p",
        { class: "cs-lede" },
        "The shop’s orders are open in this browser. Ask a sales question, or have your agent ask. Plain code reads the question and works out the exact figure, and only that result is released.",
      ),
    ),
    illustration(),
  );
}

export function questionForm() {
  const input = el("input", {
    id: "question",
    type: "text",
    name: "question",
    autocomplete: "off",
    enterkeyhint: "go",
    maxlength: maxQuestionLength,
    required: true,
    "data-agent-check": "input",
  });
  const send = el(
    "button",
    {
      type: "submit",
      class: "cs-button cs-primary",
      "data-agent-check": "send",
    },
    "Ask",
  );
  const form = el(
    "form",
    { class: "cs-question" },
    el("label", { for: "question" }, "Your sales question"),
    el("div", { class: "cs-field" }, input, send),
  );
  return { form, input, send };
}

export function exampleList(
  examples: string[],
  onAsk: (question: string) => void,
) {
  return el(
    "ul",
    { class: "cs-examples", role: "list" },
    ...examples.map((question) => {
      const option = el("button", { type: "button" }, question);
      option.addEventListener("click", () => onAsk(question));
      return el("li", {}, option);
    }),
  );
}

export function firstVisit(list: HTMLElement) {
  return el(
    "section",
    { class: "cs-first" },
    el("h2", {}, "Try one of these"),
    el(
      "p",
      {},
      "Some get a figure straight away. Others get a question back, or a refusal.",
    ),
    list,
  );
}

function nameList(names: string[]) {
  const shown = names.slice(0, maxNamesShown).join(", ");
  const rest = names.length - maxNamesShown;
  return rest > 0 ? `${shown} and ${formatCount(rest)} more` : shown;
}

export function orderBook(data: DatasetSummary) {
  return el(
    "section",
    { class: "cs-book" },
    el("h2", {}, "In the order book"),
    el("p", {}, describeDataset(data)),
    el(
      "p",
      {},
      data.source === "sample"
        ? `In this demo, today is ${formatDay(data.lastDay)}.`
        : `Periods such as “last month” count back from the last order, on ${formatDay(data.lastDay)}.`,
    ),
    definitions("cs-catalogue", [
      ["Products", nameList(data.products)],
      ["Categories", nameList(data.categories)],
      ["Regions", nameList(data.regions)],
    ]),
  );
}

export function pageFooter() {
  return el(
    "footer",
    { class: "cs-footer" },
    el(
      "p",
      {},
      "An agent can ask the same questions, under the same limits. It starts from the ",
      el("a", { href: "./agent-manifest.json" }, "agent manifest"),
      ".",
    ),
  );
}
