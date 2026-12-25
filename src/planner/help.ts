import type { Help, QueryArguments } from "../contract.ts";
import type { Catalog } from "./catalog.ts";
import { describeMonth } from "./restate.ts";
import { findPhrases, type Token } from "./text.ts";
import { businessWords, courtesyWording, helpWording } from "./wording.ts";

export type HelpTopic = keyof typeof helpWording | "greeting" | "thanks";

const maxProductsListed = 10;
const maxGroupsListed = 5;

/**
 * Recognises a request for help. The whole question has to be one, apart from
 * greetings, so that a sales question is never mistaken for it.
 */
export function readHelp(tokens: Token[]): HelpTopic | undefined {
  if (tokens.length === 0) return "general";
  const isCourtesy = ({ text }: Token) => courtesyWording.all.includes(text);
  const start = tokens.findIndex((token) => !isCourtesy(token));
  if (start < 0)
    return tokens.some(({ text }) => courtesyWording.closing.includes(text))
      ? "thanks"
      : "greeting";
  let end = tokens.length;
  while (courtesyWording.closing.includes(tokens[end - 1]!.text)) end -= 1;
  const asked = tokens.slice(start, end);
  return (Object.keys(helpWording) as (keyof typeof helpWording)[]).find(
    (topic) =>
      findPhrases(asked, helpWording[topic]).some(
        (span) => span.start === 0 && span.end === asked.length,
      ),
  );
}

/** True when nothing in the question points at sales, such as "tell me more". */
export const saysNothing = (tokens: Token[]) =>
  tokens.every(({ claim, text }) => !claim && !businessWords.includes(text));

function list(names: string[], limit: number) {
  const more = names.length - limit;
  const shown = more > 0 ? [...names.slice(0, limit), `${more} more`] : names;
  return new Intl.ListFormat("en-US").format(shown);
}

function messageFor(topic: HelpTopic, catalog: Catalog) {
  const { filters, months } = catalog;
  const dates = `from ${describeMonth(months[0] ?? "")} to ${describeMonth(months.at(-1) ?? "")}`;
  const general =
    "I can total or rank units sold and revenue, by product, category, region or month. " +
    `The order book runs ${dates}. Customers and single orders stay private.`;
  switch (topic) {
    case "general":
      return general;
    case "greeting":
      return `Hello. ${general}`;
    case "thanks":
      return "You’re welcome. Ask me another sales question any time.";
    case "dates":
      return `The order book runs ${dates}. I can answer for whole months, quarters or years.`;
    case "names":
      return (
        [
          ["Products", filters.product, maxProductsListed],
          ["Categories", filters.category, maxGroupsListed],
          ["Regions", filters.region, maxGroupsListed],
        ] as const
      )
        .filter(([, names]) => names.length > 0)
        .map(([title, names, limit]) => `${title}: ${list(names, limit)}.`)
        .join(" ");
  }
}

/** Queries worth trying, for any shop's names. */
export function exampleQueries({ filters }: Catalog): QueryArguments[] {
  const [product] = filters.product;
  const top = { group_by: "product", order: "highest", limit: 1 } as const;
  return [
    { metric: "units", period: "last_month", ...top },
    ...(product
      ? [{ metric: "units", period: "last_quarter", product } as const]
      : []),
    { metric: "revenue", period: "last_month" },
    {
      metric: "revenue",
      period: "this_year",
      group_by: "category",
      order: "highest",
    },
  ];
}

export const helpFor = (
  topic: HelpTopic,
  catalog: Catalog,
  questions: string[],
): Help => ({
  kind: "help",
  message: messageFor(topic, catalog),
  questions,
});
