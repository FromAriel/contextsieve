import { filterFields, type Catalog, type FilterField } from "./catalog.ts";
import { claim, isFree, variants, wordsOf, type Token } from "./text.ts";
import { compassAdjectives, filterNouns } from "./wording.ts";

export interface FilterValue {
  field: FilterField;
  value: string;
}

export interface FilterFinding {
  named: FilterValue[];
  /** Words that point at a name without giving it, with what they may mean. */
  unclear: FilterValue[][];
}

interface Name extends FilterValue {
  /** Accepted spellings of each word of the name. */
  words: string[][];
}

const minHintLength = 3;

function readNames(catalog: Catalog): Name[] {
  return filterFields.flatMap((field) =>
    catalog.filters[field].map((value) => ({
      field,
      value,
      words: wordsOf(value).map((word) => [
        ...variants(word),
        ...(field === "region" ? (compassAdjectives[word] ?? []) : []),
      ]),
    })),
  );
}

/** Every spelling used by the names, for typo correction. */
export const nameWords = (catalog: Catalog) =>
  readNames(catalog).flatMap(({ words }) => words.flat());

/** How many words match the whole name at `start`, or 0. */
function fullMatch(tokens: Token[], start: number, { words }: Name) {
  const matches = words.every((forms, offset) => {
    const token = tokens[start + offset];
    return token && !token.claim && forms.includes(token.text);
  });
  return matches ? words.length : 0;
}

/** How many words from `start` appear in the name, in the name's order. */
function partialMatch(tokens: Token[], start: number, { words }: Name) {
  let from = 0;
  let length = 0;
  for (; start + length < tokens.length; length += 1) {
    const token = tokens[start + length]!;
    if (token.claim) break;
    const next = words.findIndex(
      (forms, at) => at >= from && forms.includes(token.text),
    );
    if (next < 0) break;
    from = next + 1;
  }
  return length;
}

/** Keeps the names whose match at one place is the longest. */
function longest(names: Name[], measure: (name: Name) => number) {
  let length = 0;
  let matches: Name[] = [];
  for (const name of names) {
    const size = measure(name);
    if (size === 0 || size < length) continue;
    if (size > length) matches = [];
    length = size;
    matches.push(name);
  }
  return { length, matches };
}

/** "the Napkins category" settles which field a shared name belongs to. */
function besideNoun(
  tokens: Token[],
  start: number,
  end: number,
  names: Name[],
) {
  const before = tokens[start - 1]?.text ?? "";
  const after = tokens[end]?.text ?? "";
  const matching = names.filter(({ field }) => {
    const nouns = filterNouns[field]!;
    // "Napkin products" describes a group, so only "product Napkin" counts.
    return (
      nouns.includes(before) || (field !== "product" && nouns.includes(after))
    );
  });
  return matching.length === 1 ? matching : names;
}

export function readFilters(
  tokens: Token[],
  catalog: Catalog,
  ordinaryWords: ReadonlySet<string>,
): FilterFinding {
  const names = readNames(catalog).filter(({ words }) => words.length > 0);
  const named: FilterValue[] = [];
  const unclear: FilterValue[][] = [];
  const strip = ({ field, value }: Name): FilterValue => ({ field, value });

  const fullMatches = tokens
    .map((_, start) => ({
      start,
      ...longest(names, (name) => fullMatch(tokens, start, name)),
    }))
    .filter(({ length }) => length > 0)
    .sort((a, b) => b.length - a.length || a.start - b.start);
  for (const { start, length, matches } of fullMatches) {
    const span = { start, end: start + length };
    if (!isFree(tokens, span)) continue;
    const choices = besideNoun(tokens, start, span.end, matches);
    const isExact = tokens
      .slice(start, span.end)
      .every((token) => !token.corrected);
    claim(tokens, span, "filter");
    // A corrected spelling could be another product, so confirm it.
    if (choices.length === 1 && isExact) named.push(strip(choices[0]!));
    else unclear.push(choices.map(strip));
  }

  for (let start = 0; start < tokens.length; start += 1) {
    const { length, matches } = longest(names, (name) =>
      partialMatch(tokens, start, name),
    );
    if (!length) continue;
    const span = { start, end: start + length };
    const hints = tokens
      .slice(span.start, span.end)
      .filter(
        ({ text }) =>
          text.length >= minHintLength &&
          !/^\d/.test(text) &&
          !ordinaryWords.has(text),
      );
    if (hints.length === 0) continue;
    claim(tokens, span, "filter");
    const isClear =
      matches.length === 1 &&
      hints.length > 1 &&
      hints.every((token) => !token.corrected);
    if (isClear) named.push(strip(matches[0]!));
    else unclear.push(matches.map(strip));
  }
  return { named: unique(named), unclear };
}

const unique = (values: FilterValue[]) =>
  values.filter(
    (one, at) =>
      values.findIndex(
        (other) => other.field === one.field && other.value === one.value,
      ) === at,
  );
