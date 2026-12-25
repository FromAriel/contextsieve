// Independent answers for the held-out questions, worked out from sales.js and
// docs/planning/CONTRACT.md. This file must never import the implementation.
//
//   node eval/reference.mjs           verify the stored results
//   node eval/reference.mjs --write   recalculate and store them
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { orders } from "../public/retail/sales.js";
import { rankSales, totalSales } from "../public/retail/contract.js";

const questionsFile = new URL("questions.json", import.meta.url);

// Copied by hand from the contract so a change there shows up as a mismatch.
const today = "2026-10-15";
const smallestGroup = 3;
const defaultLimit = 10;
const fixedPeriods = {
  this_month: ["2026-10-01", "2026-10-15"],
  last_month: ["2026-09-01", "2026-09-30"],
  last_quarter: ["2026-07-01", "2026-09-30"],
  this_year: ["2026-01-01", "2026-10-15"],
  last_year: ["2025-01-01", "2025-12-31"],
  all_time: ["2025-07-01", "2026-10-15"],
};
const caseCounts = { supported: 24, clarification: 3, restricted: 3 };

function periodDays({ period, start_month, end_month }) {
  if (period !== "custom_months") {
    return start_month || end_month ? null : fixedPeriods[period];
  }
  if (!start_month || !end_month || start_month > end_month) return null;
  const [year, month] = end_month.split("-").map(Number);
  // Day 0 of the following month is the last day of this one.
  const monthEnd = new Date(Date.UTC(year, month, 0))
    .toISOString()
    .slice(0, 10);
  return [`${start_month}-01`, monthEnd < today ? monthEnd : today];
}

const customerCount = (list) =>
  new Set(list.map((order) => order.customerEmail)).size;

function measure(list, metric) {
  let sum = 0;
  for (const { quantity, unitPriceCents } of list) {
    sum += metric === "units" ? quantity : quantity * unitPriceCents;
  }
  return sum;
}

export function referenceResult(action, args) {
  const ranking = action === "rank_sales";
  const base = {
    metric: args.metric,
    value_unit: args.metric === "units" ? "items" : "usd_cents",
    ...(ranking && { group_by: args.group_by, order: args.order }),
  };
  const days = periodDays(args);
  if (!days) {
    return { outcome: "invalid_request", reason: "bad_month_range", ...base };
  }
  const [start_day, end_day] = days;
  Object.assign(base, { start_day, end_day });

  const matching = orders.filter(
    (order) =>
      order.day >= start_day &&
      order.day <= end_day &&
      ["product", "category", "region"].every(
        (field) => args[field] === undefined || args[field] === order[field],
      ),
  );
  if (matching.length === 0) return { outcome: "empty", ...base };
  const withheld = { outcome: "withheld", reason: "small_group", ...base };

  if (!ranking) {
    return customerCount(matching) < smallestGroup
      ? withheld
      : { outcome: "ok", ...base, value: measure(matching, args.metric) };
  }

  const groups = Object.entries(
    Object.groupBy(matching, (order) =>
      args.group_by === "month" ? order.day.slice(0, 7) : order[args.group_by],
    ),
  );
  const shown = groups.filter(
    ([, list]) => customerCount(list) >= smallestGroup,
  );
  if (shown.length === 0) return withheld;
  const direction = args.order === "highest" ? -1 : 1;
  const rows = shown
    .map(([label, list]) => ({ label, value: measure(list, args.metric) }))
    .sort(
      (a, b) => direction * (a.value - b.value) || (a.label < b.label ? -1 : 1),
    )
    .slice(0, args.limit ?? defaultLimit);
  return {
    outcome: "ok",
    ...base,
    rows,
    withheld_groups: groups.length - shown.length,
  };
}

/** Checks the expected arguments against the published schema. */
function argumentProblems(action, args) {
  const tool = [totalSales, rankSales].find(({ name }) => name === action);
  if (!tool) return [`unknown action ${action}`];
  const { properties, required } = tool.inputSchema;
  const problems = required
    .filter((name) => !(name in args))
    .map((name) => `${name} is missing`);
  for (const [name, value] of Object.entries(args)) {
    const schema = properties[name];
    const allowed =
      schema?.enum?.includes(value) ??
      (schema?.type === "integer" &&
        Number.isInteger(value) &&
        value >= schema.minimum &&
        value <= schema.maximum);
    if (!allowed) problems.push(`${name} does not allow ${value}`);
  }
  return problems;
}

async function main() {
  const write = process.argv.includes("--write");
  const cases = JSON.parse(readFileSync(questionsFile, "utf8"));
  const problems = [];

  if (new Set(cases.map(({ id }) => id)).size !== cases.length) {
    problems.push("case ids are not unique");
  }
  for (const [group, count] of Object.entries(caseCounts)) {
    const found = cases.filter((item) => item.group === group).length;
    if (found !== count)
      problems.push(`${group}: ${found} cases, not ${count}`);
  }

  let calculated = 0;
  for (const { id, expected } of cases) {
    if (expected.kind !== "call") continue;
    const { action, arguments: args } = expected;
    for (const problem of argumentProblems(action, args)) {
      problems.push(`${id}: ${problem}`);
    }
    const result = referenceResult(action, args);
    if (write) expected.result = result;
    else if (!isDeepStrictEqual(expected.result, result)) {
      problems.push(`${id}: stored result differs from the calculated one`);
    }
    calculated += 1;
  }

  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
    return;
  }
  if (write) {
    const { format } = await import("prettier");
    const text = await format(JSON.stringify(cases), { parser: "json" });
    writeFileSync(questionsFile, text);
  }
  console.log(
    `${write ? "Wrote" : "Verified"} ${calculated} results in ${cases.length} cases.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
