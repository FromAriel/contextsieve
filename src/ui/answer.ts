import type { QueryArguments, QueryResult, TurnOutcome } from "../contract";
import { definitions, el } from "./dom";
import {
  capitalize,
  coverageNote,
  dateRange,
  filterNames,
  formatDay,
  formatValue,
  groupingName,
  groupLabel,
  groupName,
  metricName,
  periodName,
  unitWords,
} from "./format";
import { minCustomers } from "./shop";
import type { DatasetSummary } from "./dataset";

type Answer = Extract<TurnOutcome, { kind: "answer" }>;

function understood(
  query: QueryArguments,
  result: QueryResult,
  data: DatasetSummary,
  assumedMetric = false,
) {
  const notes = [dateRange(result), coverageNote(result, data.firstDay)].filter(
    Boolean,
  );
  return el(
    "section",
    { class: "cs-understood" },
    el("h3", {}, "How the question was read"),
    definitions("cs-facts", [
      [
        "Measure",
        [
          metricName(query.metric),
          assumedMetric
            ? el(
                "span",
                { class: "cs-note" },
                "Your question didn’t say, so this was assumed.",
              )
            : null,
        ],
      ],
      [
        "Period",
        [
          periodName(query),
          ...notes.map((note) => el("span", { class: "cs-note" }, note)),
        ],
      ],
      ["Counting", filterNames(query)],
      ["Result", groupingName(query)],
    ]),
  );
}

function figure(value: number, result: QueryResult, caption: string) {
  return el(
    "div",
    { class: "cs-figure" },
    el(
      "p",
      { class: "cs-figure-value" },
      el("strong", {}, formatValue(value, result.value_unit)),
      " ",
      el("span", {}, unitWords(value, result.metric)),
    ),
    el("p", {}, caption),
  );
}

function ranking(
  rows: { label: string; value: number }[],
  result: QueryResult,
) {
  const grouping = result.group_by ?? "product";
  const largest = Math.max(1, ...rows.map((row) => row.value));
  return el(
    "table",
    { class: "cs-ranking" },
    el(
      "caption",
      {},
      `${capitalize(groupName(grouping, 2))}, ${result.order ?? "highest"} first. Bars start at zero.`,
    ),
    el(
      "thead",
      {},
      el(
        "tr",
        {},
        el("th", { scope: "col" }, el("span", { class: "cs-hidden" }, "Rank")),
        el("th", { scope: "col" }, capitalize(grouping)),
        el(
          "th",
          { scope: "col" },
          result.metric === "revenue" ? "Revenue" : "Items sold",
        ),
      ),
    ),
    el(
      "tbody",
      {},
      ...rows.map(({ label, value }, index) => {
        const bar = el("span", { class: "cs-bar", "aria-hidden": "true" });
        bar.style.setProperty("--share", String(value / largest));
        return el(
          "tr",
          {},
          el("td", {}, String(index + 1)),
          el("th", { scope: "row" }, groupLabel(label, grouping), bar),
          el("td", {}, formatValue(value, result.value_unit)),
        );
      }),
    ),
  );
}

function withheldNote(result: QueryResult) {
  const count = result.withheld_groups ?? 0;
  if (!count || !result.group_by) return null;
  return el(
    "p",
    { class: "cs-left-out" },
    el("strong", {}, `${count} ${groupName(result.group_by, count)} left out.`),
    count === 1
      ? ` It had orders from fewer than ${minCustomers} customers.`
      : ` Each had orders from fewer than ${minCustomers} customers.`,
  );
}

const explanation = (title: string, text: string) =>
  el(
    "div",
    { class: "cs-figure" },
    el("p", { class: "cs-statement" }, title),
    el("p", {}, text),
  );

function finding(
  query: QueryArguments,
  result: QueryResult,
  data: DatasetSummary,
) {
  const scope = `${filterNames(query)}, ${dateRange(result)}`;
  switch (result.outcome) {
    case "empty":
      return explanation(
        "No orders matched.",
        `Nothing was sold for ${scope}. Try a longer period or fewer limits.`,
      );
    case "withheld":
      return explanation(
        "This figure is held back.",
        `${result.group_by ? "Every matching figure" : "It"} comes from fewer than ${minCustomers} customers, so it could reveal what one person bought. Try a longer period or a wider group.`,
      );
    case "invalid_request":
      return explanation(
        "Those months can’t be used.",
        `The first month cannot come after the last, and both have to fall in the order book, which runs from ${formatDay(data.firstDay)} to ${formatDay(data.lastDay)}.`,
      );
    case "ok":
      break;
  }

  if (result.value !== undefined) return figure(result.value, result, scope);
  const rows = result.rows ?? [];
  const [first] = rows;
  if (first && rows.length === 1) {
    return el(
      "div",
      {},
      el(
        "p",
        { class: "cs-statement" },
        groupLabel(first.label, result.group_by),
      ),
      figure(first.value, result, scope),
      withheldNote(result),
    );
  }
  return el("div", {}, ranking(rows, result), withheldNote(result));
}

export function answerBody(
  { arguments: query, result, assumedMetric }: Answer,
  data: DatasetSummary,
) {
  return el(
    "div",
    { class: "cs-finding" },
    finding(query, result, data),
    understood(query, result, data, assumedMetric),
  );
}
