import type {
  ActionName,
  Clarification,
  Grouping,
  Metric,
  QueryArguments,
  Refusal,
} from "../contract.ts";
import { filterFields, type Catalog } from "./catalog.ts";
import type { FilterValue } from "./filters.ts";
import { ground, type Grounding, type MissingFact } from "./ground.ts";
import { exampleQueries } from "./help.ts";
import { sameQuery } from "./query.ts";
import { describePeriod, restatements } from "./restate.ts";
import type { PeriodChoice } from "./period.ts";
import type { UnsupportedReason } from "./wording.ts";

type Incomplete = Extract<Grounding, { state: "incomplete" }>;
type Facts = Partial<QueryArguments>;
type Choice = { label: string; facts: Facts };

const maxNameOptions = 4;
const offeredPeriods = ["last_month", "last_quarter", "this_year", "all_time"];
/** Ranking months needs a period that holds several of them. */
const offeredMonthPeriods = ["this_year", "last_year", "all_time"];

const tryInstead =
  "Try a total or a ranking of units sold or revenue for whole months.";
const refusalText: Partial<Record<UnsupportedReason, string>> = {
  forecast: `I can only report past sales, not future ones. ${tryInstead}`,
  comparison:
    "I can't compare or explain changes. Ask about one period at a time.",
  two_periods: "I can answer for one period at a time.",
  average: `I can't work out averages. ${tryInstead}`,
  share: `I can't work out shares or percentages. ${tryInstead}`,
  profit: "I don't have costs or profit. I can report units sold or revenue.",
  stock: "I don't have stock levels. I can report units sold or revenue.",
  order_count: "I can count items sold, but not orders.",
  fine_dates: "I can only answer for whole months or longer.",
  rolling_period: "I can't use rolling periods. Name the months instead.",
  season: "I don't know which months that means. Name the months instead.",
  outside_data: "That is outside the months in this order book.",
  exclusion: `I can't leave items out. ${tryInstead}`,
  threshold: "I can't filter by an amount. I can rank results instead.",
  two_values:
    "I can use only one product, one category and one region at a time.",
  either_or: "I can answer one question at a time, without alternatives.",
  two_metrics: "I can report units sold or revenue, but not both at once.",
  two_groupings: "I can rank only one thing at a time.",
  two_orders: "I can show the highest or the lowest, but not both at once.",
  unrecognised:
    "Part of that question isn't something I can look up, so I haven't guessed. " +
    tryInstead,
};

export function refusalFor(
  grounding: Extract<Grounding, { state: "refused" }>,
  catalog: Catalog,
): Refusal {
  if (grounding.reason === "protected_field")
    return {
      kind: "refusal",
      reason: "protected_field",
      message:
        "I can't share customer details or individual orders. I can give totals and rankings.",
    };
  const message =
    grounding.detail === "limit_range"
      ? `I can list between 1 and ${catalog.maxLimit} results.`
      : (refusalText[grounding.detail] ?? `I can't answer that. ${tryInstead}`);
  return { kind: "refusal", reason: "unsupported", message };
}

/**
 * Writes a question that plain code reads back as exactly this query.
 * `asked` is skipped, because asking it again would give the same result.
 */
export function askable(
  action: ActionName,
  facts: QueryArguments,
  catalog: Catalog,
  asked?: string,
): string | undefined {
  return restatements(action, facts).find((question) => {
    if (question === asked) return false;
    const reading = ground(question, catalog);
    return (
      reading.state === "complete" &&
      reading.action === action &&
      sameQuery(reading.facts, facts)
    );
  });
}

function metricChoices(): Choice[] {
  const labels: Record<Metric, string> = {
    units: "Units sold",
    revenue: "Revenue",
  };
  return (["units", "revenue"] as const).map((metric) => ({
    label: labels[metric],
    facts: { metric },
  }));
}

function groupingChoices(catalog: Catalog, facts: Facts): Choice[] {
  const labels: Record<Grouping, string> = {
    product: "Products",
    category: "Categories",
    region: "Regions",
    month: "Months",
  };
  // Ranking regions inside one region would give a single row.
  const settled: readonly string[] = filterFields.filter(
    (field) => facts[field] !== undefined,
  );
  return (Object.keys(labels) as Grouping[])
    .filter(
      (group_by) =>
        catalog.groupings.includes(group_by) && !settled.includes(group_by),
    )
    .map((group_by) => ({ label: labels[group_by], facts: { group_by } }));
}

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** Offers the readings of a period that was given, or else common periods. */
function periodChoices(
  catalog: Catalog,
  facts: Facts,
  given: PeriodChoice[],
): Choice[] {
  if (given.length > 0)
    return given.map((choice) => ({
      label: capitalize(describePeriod(choice)),
      facts: choice,
    }));
  return (facts.group_by === "month" ? offeredMonthPeriods : offeredPeriods)
    .filter((period) => catalog.periods.includes(period))
    .map((period) => ({
      label: capitalize(describePeriod({ period })),
      facts: { period },
    }));
}

/** A name shared by two fields is labelled with its field. */
const nameChoices = (names: FilterValue[]): Choice[] =>
  names.slice(0, maxNameOptions).map(({ field, value }) => ({
    label: names.some((other) => other.value === value && other.field !== field)
      ? `${value} (${field})`
      : value,
    facts: { [field]: value },
  }));

/**
 * Extends each choice so that its question is complete. Labels show every
 * value that was filled in, so nothing is assumed silently.
 */
function complete(
  choices: Choice[],
  missing: MissingFact[],
  known: Facts,
  catalog: Catalog,
  given: PeriodChoice[],
): Choice[] {
  const all = choices.map((choice) => ({
    label: choice.label,
    facts: { ...known, ...choice.facts },
  }));
  return missing.reduce<Choice[]>((open, fact) => {
    return open.flatMap((choice) => {
      const fills =
        fact === "metric"
          ? metricChoices()
          : fact === "grouping"
            ? groupingChoices(catalog, choice.facts).slice(0, 1)
            : periodChoices(catalog, choice.facts, given).slice(0, 1);
      return fills.map((fill) => ({
        label: `${choice.label}, ${fill.label.toLowerCase()}`,
        facts: { ...choice.facts, ...fill.facts },
      }));
    });
  }, all);
}

export function clarificationFor(
  grounding: Incomplete,
  catalog: Catalog,
): Clarification {
  const { action, facts, missing, unclearName, unclearPeriod } = grounding;
  const given = grounding.periodChoices;
  // Several possible names come first, because no option may guess one.
  const first = unclearName.length > 1 ? undefined : missing[0];
  const later = missing.filter((fact) => fact !== first);
  let choices: Choice[];
  let message: string;
  if (first === "metric") {
    choices = metricChoices();
    message = "Do you mean units sold or revenue?";
  } else if (first === "grouping") {
    choices = groupingChoices(catalog, facts);
    message = "What should I rank?";
  } else if (first === "period") {
    choices = periodChoices(catalog, facts, given);
    message = given.length
      ? "Which months do you mean? This month is still running."
      : unclearPeriod
        ? "Which dates do you mean? I need a period with a clear start and end."
        : "Which period do you mean?";
  } else {
    choices = nameChoices(unclearName);
    message =
      unclearName.length === 1
        ? `Did you mean ${unclearName[0]!.value}?`
        : unclearName.length > maxNameOptions
          ? "Several names match that. Please use the full name."
          : "Which of these do you mean?";
  }

  // A name that is still unclear is spelled out in every option.
  const names = first ? nameChoices(unclearName) : [];
  const known = names[0] ? { ...facts, ...names[0].facts } : facts;
  if (names[0])
    choices = choices.map((choice) => ({
      ...choice,
      label: `${choice.label}, ${names[0]!.label}`,
    }));
  const options = complete(choices, later, known, catalog, given).flatMap(
    (choice) => {
      const question = askable(action, choice.facts as QueryArguments, catalog);
      return question ? [{ label: choice.label, question }] : [];
    },
  );
  return {
    kind: "clarification",
    missing: first ?? "mismatch",
    message,
    options,
  };
}

/** Examples that this shop's order book can answer. */
export const exampleQuestions = (catalog: Catalog) =>
  exampleQueries(catalog).flatMap((facts) => {
    const action = facts.group_by ? "rank_sales" : "total_sales";
    return askable(action, facts, catalog) ?? [];
  });

/** Offers the question as plain code understood it, without answering it. */
export function mismatchFor(
  action: ActionName,
  facts: QueryArguments,
  catalog: Catalog,
  asked: string,
): Clarification {
  const question = askable(action, facts, catalog, asked.trim()) ?? asked;
  return {
    kind: "clarification",
    missing: "mismatch",
    message:
      "The double-check read that question differently, so please confirm. Is this what you meant?",
    options: [{ label: "Yes, answer this", question }],
  };
}
