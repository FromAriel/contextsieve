import type { Grouping } from "../contract.ts";
import { findPhrases, type Token } from "./text.ts";
import {
  askLeads,
  describingWords,
  groupLeads,
  groupNouns,
  metricWording,
  numberWords,
  openRankSignals,
  orderOverrides,
  orderWording,
  rankVerbs,
  strengtheners,
  type UnsupportedReason,
} from "./wording.ts";

export type Order = "highest" | "lowest";

export interface RankingFinding {
  isRanking: boolean;
  groupings: Grouping[];
  order: Order;
  limit?: number;
  problem?: UnsupportedReason;
}

interface GroupNoun {
  at: number;
  field: Grouping;
  isOne: boolean;
}

const orders: Order[] = ["highest", "lowest"];
const fields = Object.keys(groupNouns) as Grouping[];
const orderWords: readonly string[] = orders.flatMap((order) => [
  ...orderWording[order],
]);
const measureWords: readonly string[] = [
  ...metricWording.explicit.units,
  ...metricWording.explicit.revenue,
];
const has = (words: readonly string[], word: string | undefined) =>
  word !== undefined && words.includes(word);

function readNumber(token: Token | undefined) {
  if (!token || token.claim) return undefined;
  return /^\d+$/.test(token.text)
    ? Number(token.text)
    : numberWords[token.text];
}

/** Words that may stand between "which" or "top" and the noun they describe. */
const isDescribing = (token: Token) =>
  token.claim === "filter" ||
  token.claim === "metric" ||
  has(orderWords, token.text) ||
  has(describingWords, token.text) ||
  readNumber(token) !== undefined;

/** The nearest word before `at` that `skip` does not pass over. */
function wordBefore(
  tokens: Token[],
  at: number,
  skip: (token: Token) => boolean,
) {
  let back = at - 1;
  while (back >= 0 && skip(tokens[back]!)) back -= 1;
  return back;
}

function readOrder(tokens: Token[], demand: Order | undefined) {
  const found = orders
    .flatMap((order) =>
      findPhrases(tokens, orderWording[order]).map((span) => ({
        order,
        ...span,
      })),
    )
    // "at least 5" and similar were already read as something else.
    .filter(({ start }) => tokens[start]!.claim !== "unsupported")
    .sort((a, b) => a.start - b.start);
  const isUsed = found.length > 0 || demand !== undefined;
  if (demand === "lowest")
    return {
      order: demand,
      isUsed,
      isMixed: found.some(
        ({ start }) => !strengtheners.includes(tokens[start]!.text),
      ),
    };
  const settled = orders.find(
    (order) => findPhrases(tokens, orderOverrides[order]).length > 0,
  );
  if (settled) return { order: settled, isUsed };

  // "lowest first" and "from best to worst" state the direction themselves.
  const stated = found.find(({ end }) => {
    const next = tokens[end]?.text;
    return (
      next === "first" ||
      (next === "to" && has(orderWords, tokens[end + 1]?.text))
    );
  });
  if (stated) {
    if (tokens[stated.end]!.text === "first")
      tokens[stated.end]!.claim ??= "order";
    return { order: stated.order, isUsed };
  }

  // "top 5 lowest" means the lowest five.
  const telling = found.filter(({ start }) => tokens[start]!.text !== "top");
  const used = telling.length > 0 ? telling : found;
  return {
    order: used[0]?.order ?? ("highest" as const),
    isUsed,
    isMixed: used.some(({ order }) => order !== used[0]!.order),
  };
}

/** Finds nouns that could name what to rank. */
function findGroupNouns(tokens: Token[]): GroupNoun[] {
  const nouns = tokens.flatMap((token, at) =>
    token.claim && token.claim !== "metric"
      ? []
      : fields.flatMap((field) => {
          const isOne = has(groupNouns[field].one, token.text);
          return isOne || has(groupNouns[field].many, token.text)
            ? [{ at, field, isOne }]
            : [];
        }),
  );
  return nouns.filter(({ at, field }) => {
    const before = tokens[at - 1];
    const after = tokens[at + 1];
    // "the West region" and "the product Wool Throw" name a filter.
    if (after?.claim === "filter" && field !== "month") return false;
    if (
      before?.claim === "filter" &&
      (field === "category" || field === "region")
    )
      return false;
    // "product category" is one noun.
    if (field === "product" && nouns.some((noun) => noun.at === at + 1))
      return false;
    const lead = wordBefore(tokens, at, ({ text }) =>
      ["our", "the", "of"].includes(text),
    );
    if (!has(["all", "any", "whole", "entire"], tokens[lead]?.text))
      return true;
    // "across all products" is everything; "rank all products" is a grouping.
    return has(rankVerbs, tokens[lead - 1]?.text);
  });
}

/** True after "by", "each" or "which", which make a noun a grouping. */
function isLed(tokens: Token[], { at }: GroupNoun) {
  const near = wordBefore(tokens, at, ({ text }) =>
    ["the", "our", "sales"].includes(text),
  );
  const far = wordBefore(tokens, at, isDescribing);
  return (
    has(groupLeads, tokens[near]?.text) || has(askLeads, tokens[far]?.text)
  );
}

/** True for the noun in "how many products" and "number of regions". */
function isCounted(tokens: Token[], { at }: GroupNoun) {
  const back = wordBefore(
    tokens,
    at,
    (token) =>
      token.claim === "filter" ||
      ["different", "various", "of", "our", "the"].includes(token.text),
  );
  const word = tokens[back]?.text;
  return (
    word === "number" || (word === "many" && tokens[back - 1]?.text === "how")
  );
}

/** True for products that measure sales, as in "sold the most products". */
function isMeasure(tokens: Token[], noun: GroupNoun) {
  if (noun.field !== "product") return false;
  const token = tokens[noun.at]!;
  if (token.claim === "metric" && !token.text.startsWith("bestseller"))
    return true;
  const back = wordBefore(tokens, noun.at, ({ claim }) => claim === "filter");
  return has(["most", "fewest", "least", "more", "fewer"], tokens[back]?.text);
}

/** Reads the 3 in "top 3", "three best" and "which three products". */
function readLimit(tokens: Token[], nouns: GroupNoun[]) {
  const at = tokens.findIndex((token, index) => {
    if (readNumber(token) === undefined) return false;
    if (has(orderWords, tokens[index - 1]?.text)) return true;
    if (has(orderWords, tokens[index + 1]?.text)) return true;
    return nouns.some(
      (noun) =>
        noun.at > index &&
        tokens.slice(index + 1, noun.at).every(isDescribing) &&
        !has(groupLeads, tokens[index - 1]?.text),
    );
  });
  if (at < 0) return undefined;
  const limit = readNumber(tokens[at]);
  tokens[at]!.claim = "limit";
  return limit;
}

/** "Which product" and "what sold best" ask for a single row. */
function wantsOne(tokens: Token[], noun: GroupNoun | undefined) {
  if (noun)
    return (
      noun.isOne &&
      !has(groupLeads, tokens[noun.at - 1]?.text) &&
      !has(groupLeads, tokens[noun.at - 2]?.text)
    );
  return (
    has([...askLeads, ...openRankSignals], tokens[0]?.text) &&
    !tokens.some(({ text }) => /(?:seller|maker)s$/.test(text))
  );
}

/** "Top sellers" and "what sold best" are about products, unless they say. */
function impliesProducts(tokens: Token[], demand: Order | undefined) {
  if (tokens.some(({ text }) => text === "where" || text === "when"))
    return false;
  const words = tokens.map(({ text }) => text).join(" ");
  return (
    demand !== undefined ||
    tokens.some(({ text }) => /^(?:sellers?|(?:money)?makers?)$/.test(text)) ||
    /^what (?:did|do|have) (?:we|you) (?:sell|sold) /.test(words) ||
    /^(?:what|which) (?:(?:is|are|was|were|has|have) )?(?:sold|sells?|selling|moved|made|makes?|making|earned|earns?|brought|brings?|bringing|generated|generates?) /.test(
      words,
    )
  );
}

/** `demand` is the order that a casual word such as "hot" asks for. */
export function readRanking(
  tokens: Token[],
  demand: Order | undefined,
  namesProduct: boolean,
): RankingFinding {
  const { order, isUsed, isMixed } = readOrder(tokens, demand);
  const hasVerb = findPhrases(tokens, rankVerbs).length > 0;
  const all = findGroupNouns(tokens);
  const nouns = all.filter(
    (noun) =>
      isLed(tokens, noun) ||
      (!isCounted(tokens, noun) && !isMeasure(tokens, noun)),
  );
  const isListed = nouns.some(
    (noun) =>
      isLed(tokens, noun) ||
      (tokens[noun.at + 1]?.text === "by" &&
        has(measureWords, tokens[noun.at + 2]?.text)),
  );
  const isOpen = tokens.some(({ text }) => has(openRankSignals, text));
  const isRanking = isUsed || hasVerb || isListed || isOpen;

  const finding: RankingFinding = { isRanking, groupings: [], order };
  if (all.some((noun) => noun.field !== "product" && isCounted(tokens, noun)))
    finding.problem = "group_count";
  else if (isMixed) finding.problem = "two_orders";
  if (!isRanking) return finding;

  finding.groupings = [...new Set(nouns.map(({ field }) => field))];
  if (
    finding.groupings.length === 0 &&
    !namesProduct &&
    impliesProducts(tokens, demand)
  )
    finding.groupings = ["product"];
  const limit = readLimit(tokens, nouns);
  if (limit !== undefined) finding.limit = limit;
  // "What's hot?" wants a list. "What's the most popular?" wants one name.
  else if (
    !hasVerb &&
    (nouns[0] || !demand || tokens.some(({ text }) => text === "most")) &&
    wantsOne(tokens, nouns[0])
  )
    finding.limit = 1;
  return finding;
}
