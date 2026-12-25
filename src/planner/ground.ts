import type { ActionName, Metric, QueryArguments } from "../contract.ts";
import { filterFields, type Catalog, type FilterField } from "./catalog.ts";
import { nameWords, readFilters, type FilterValue } from "./filters.ts";
import { readHelp, saysNothing, type HelpTopic } from "./help.ts";
import { readPeriod, type PeriodChoice } from "./period.ts";
import { readRanking, type Order } from "./ranking.ts";
import {
  claim,
  claimPhrases,
  correctTypos,
  findPhrases,
  tokenize,
  type Token,
} from "./text.ts";
import * as wording from "./wording.ts";
import type { UnsupportedReason } from "./wording.ts";

export type MissingFact = "metric" | "grouping" | "period";

/** What plain code can say about a question without reading any data. */
export type Grounding =
  | { state: "help"; topic: HelpTopic }
  | { state: "refused"; reason: "protected_field" }
  | { state: "refused"; reason: "unsupported"; detail: UnsupportedReason }
  | {
      state: "incomplete";
      action: ActionName;
      facts: Partial<QueryArguments>;
      missing: MissingFact[];
      /** A period was given, but it can be read in more than one way. */
      unclearPeriod: boolean;
      /** What that period could mean, when there are only a few readings. */
      periodChoices: PeriodChoice[];
      /** Names a partly named or misspelled filter could mean. */
      unclearName: FilterValue[];
    }
  | {
      state: "complete";
      action: ActionName;
      facts: QueryArguments;
      assumedMetric?: true;
    };

/** Every single word that appears in the wording lists. */
const ordinaryWords: ReadonlySet<string> = new Set(
  [
    wording.metricWording.explicit.units,
    wording.metricWording.explicit.revenue,
    ...wording.metricWording.implied.map(({ phrases }) => phrases),
    ...Object.values(wording.groupNouns).flatMap(({ one, many }) => [
      one,
      many,
    ]),
    ...Object.values(wording.demandWording),
    Object.keys(wording.seasonMonths),
    ...Object.values(wording.orderWording),
    ...Object.values(wording.orderOverrides),
    wording.rankVerbs,
    wording.describingWords,
    Object.keys(wording.numberWords),
    wording.monthNames,
    Object.keys(wording.monthShortNames),
    ...Object.values(wording.periodWording).map((list) =>
      Array.isArray(list) ? (list as string[]) : Object.keys(list),
    ),
    ["quarter", "quarters", "half", "years", "onward", "onwards"],
    wording.protectedWording,
    wording.harmlessWording,
    ...Object.values(wording.unsupportedWording),
    wording.neutralWords,
  ].flatMap((list) =>
    list.flatMap((phrase) =>
      phrase.split(" ").map((word) => word.replace(/(?<=.)\?$/, "")),
    ),
  ),
);

const refuse = (detail: UnsupportedReason): Grounding => ({
  state: "refused",
  reason: "unsupported",
  detail,
});

function asksForProtected(tokens: Token[]) {
  for (const span of findPhrases(tokens, wording.harmlessWording))
    for (let at = span.start; at < span.end; at += 1)
      if (/^(?:names|customers|people)$/.test(tokens[at]!.text))
        claim(tokens, { start: at, end: at + 1 }, "neutral");
  // Counting orders is only unsupported; listing them is protected.
  claimPhrases(
    tokens,
    wording.unsupportedWording.order_count ?? [],
    "unsupported",
  );
  if (claimPhrases(tokens, wording.protectedWording, "protected").length)
    return true;
  return tokens.some(
    ({ text }, at) =>
      text === "order" && /^\d+$/.test(tokens[at + 1]?.text ?? ""),
  );
}

/** Reads casual words such as "hot" and "not selling". */
function readDemand(tokens: Token[]): Order | undefined {
  const orders = ["lowest", "highest"] as const;
  return orders.find((order) => {
    const spans = findPhrases(tokens, wording.demandWording[order]).filter(
      ({ start, end }) =>
        !tokens.slice(start, end).some(({ claim }) => claim === "filter") &&
        // "How popular is the Wool Throw?" asks for a figure.
        tokens[start - 1]?.text !== "how",
    );
    for (const span of spans) claim(tokens, span, "metric");
    return spans.length > 0;
  });
}

/** True for "how did we do last month?" and "how's the West doing?". */
function asksHowItWent(tokens: Token[]) {
  return (
    tokens[0]?.text === "how" &&
    tokens.every(
      ({ claim, text }) => claim || wording.howItWentWords.includes(text),
    ) &&
    tokens.some(
      ({ claim, text }) => claim || wording.businessNouns.includes(text),
    )
  );
}

function findUnsupported(tokens: Token[]): UnsupportedReason | undefined {
  if (tokens.some((token) => token.claim === "unsupported"))
    return "order_count";
  let found: UnsupportedReason | undefined;
  for (const [reason, phrases] of Object.entries(wording.unsupportedWording))
    if (claimPhrases(tokens, phrases, "unsupported").length)
      found ??= reason as UnsupportedReason;
  return found;
}

/** True for "the most Wool Throws", but not for "the most Kitchen sales". */
function ranksByCount(tokens: Token[]) {
  return tokens.some(({ text }, at) => {
    if (!["most", "fewest", "least"].includes(text)) return false;
    let next = at + 1;
    while (tokens[next]?.claim === "filter") next += 1;
    return next > at + 1 && !/^sales?$/.test(tokens[next]?.text ?? "");
  });
}

/** Returns both metrics when the question names both. */
function readMetrics(tokens: Token[]): Metric[] {
  const { explicit, implied } = wording.metricWording;
  const named = (["units", "revenue"] as const).filter(
    (metric) => claimPhrases(tokens, explicit[metric], "metric").length > 0,
  );
  const hinted = implied.filter(({ phrases }) => {
    const spans = findPhrases(tokens, phrases);
    for (const span of spans) claim(tokens, span, "metric");
    return spans.length > 0;
  });
  // "How many Wool Throws and how much revenue" asks for both.
  const countsNames = findPhrases(tokens, ["how many"]).some(
    ({ end }) => tokens[end]?.claim === "filter",
  );
  if (countsNames && named[0] === "revenue") return ["units", "revenue"];
  if (named.length > 0) return named;
  if (hinted.length === 0 && ranksByCount(tokens)) return ["units"];
  return hinted[0] ? [hinted[0].metric] : [];
}

/** Collects one value per filter field, or reports that there are several. */
function settleFilters(named: FilterValue[], unclear: FilterValue[][]) {
  const chosen: Partial<Record<FilterField, string>> = {};
  for (const { field, value } of named) {
    if (chosen[field] !== undefined) return undefined;
    chosen[field] = value;
  }
  // A repeated short form, such as "the lamp", adds nothing new.
  const open = unclear.filter(
    (choices) => !choices.some(({ field, value }) => chosen[field] === value),
  );
  if (open.length > 1) return undefined;
  const unclearName = (open[0] ?? []).filter(
    ({ field }) => chosen[field] === undefined,
  );
  if (open.length > 0 && unclearName.length === 0) return undefined;
  return { chosen, unclearName };
}

export function ground(question: string, catalog: Catalog): Grounding {
  const tokens = tokenize(question);
  const topic = readHelp(tokens);
  if (topic) return { state: "help", topic };
  correctTypos(tokens, new Set([...ordinaryWords, ...nameWords(catalog)]));

  // Names come first, because a product may contain a word used elsewhere.
  const names = readFilters(tokens, catalog, ordinaryWords);
  if (asksForProtected(tokens))
    return { state: "refused", reason: "protected_field" };
  const demand = readDemand(tokens);
  const period = readPeriod(tokens, catalog.months);
  const wordingProblem = findUnsupported(tokens);
  if (wordingProblem) return refuse(wordingProblem);
  if (period.state === "unsupported") return refuse(period.reason);

  const filters = settleFilters(names.named, names.unclear);
  if (!filters) return refuse("two_values");
  const metrics = readMetrics(tokens);
  if (metrics.length > 1) return refuse("two_metrics");
  const namesProduct = [...names.named, ...names.unclear.flat()].some(
    ({ field }) => field === "product",
  );
  const ranking = readRanking(tokens, demand, namesProduct);
  if (ranking.problem) return refuse(ranking.problem);
  if (ranking.groupings.length > 1) return refuse("two_groupings");
  if (
    ranking.limit !== undefined &&
    (ranking.limit < 1 || ranking.limit > catalog.maxLimit)
  )
    return refuse("limit_range");
  claimPhrases(
    tokens,
    [
      ...wording.orderWording.highest,
      ...wording.orderWording.lowest,
      ...wording.orderOverrides.highest,
      ...wording.orderOverrides.lowest,
      ...wording.rankVerbs,
    ],
    "order",
  );
  // An unknown word may be a product or a condition, so it is never ignored.
  if (
    tokens.some(
      ({ claim, text }) => !claim && !wording.neutralWords.includes(text),
    )
  )
    return refuse("unrecognised");

  const action = ranking.isRanking ? "rank_sales" : "total_sales";
  if (!catalog.tools[action]) return refuse("unrecognised");
  const [grouping] = ranking.groupings;
  if (grouping && !catalog.groupings.includes(grouping))
    return refuse("other_grouping");
  if (!grouping && tokens.some(({ text }) => text === "compare"))
    return refuse("comparison");

  const assumed =
    metrics.length > 0
      ? undefined
      : tokens.some(({ text }) => wording.paceWords.includes(text))
        ? "units"
        : !ranking.isRanking && !namesProduct && asksHowItWent(tokens)
          ? "revenue"
          : undefined;
  if (!assumed && !ranking.isRanking && saysNothing(tokens))
    return { state: "help", topic: "general" };
  const metric = metrics[0] ?? (demand ? "units" : assumed);
  const facts: Partial<QueryArguments> = {};
  if (metric) facts.metric = metric;
  if (period.state === "found") Object.assign(facts, period.choice);
  for (const field of filterFields)
    if (filters.chosen[field] !== undefined)
      facts[field] = filters.chosen[field];
  if (ranking.isRanking) {
    if (grouping) facts.group_by = grouping;
    facts.order = ranking.order;
    if (ranking.limit !== undefined) facts.limit = ranking.limit;
  }

  const missing: MissingFact[] = [];
  if (!facts.metric) missing.push("metric");
  if (ranking.isRanking && !grouping) missing.push("grouping");
  if (!facts.period) missing.push("period");
  if (missing.length === 0 && filters.unclearName.length === 0)
    return {
      state: "complete",
      action,
      facts: facts as QueryArguments,
      ...(assumed && !demand ? { assumedMetric: true } : {}),
    };
  return {
    state: "incomplete",
    action,
    facts,
    missing,
    unclearPeriod: period.state === "unclear",
    periodChoices: (period.state === "unclear" && period.choices) || [],
    unclearName: filters.unclearName,
  };
}
