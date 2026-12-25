import { monthNames, monthShortNames, shortForms } from "./wording.ts";

export interface Token {
  text: string;
  /** Original spelling, kept because "May" and "may" differ. */
  raw: string;
  /** True when a misspelling was replaced by the word it resembles. */
  corrected?: true;
  /** Which kind of fact used this word, if any. */
  claim?: string;
}

export interface Span {
  start: number;
  end: number;
}

const tokenPattern =
  /[qh][1-4](?![\p{L}\d])|\d+(?:st|nd|rd|th)(?!\p{L})|\d+|\p{L}+|[%$#@&<>]/giu;
const monthWords = [...monthNames, ...Object.keys(monthShortNames)].join("|");
const datePoint = `(?:${monthWords}|q[1-4]|20\\d\\d)`;
const dashRange = new RegExp(
  `\\b(${datePoint}\\.?)\\s*[-\\u2013\\u2014]\\s*(?=${datePoint}\\b)`,
  "gi",
);

/** Rewrites numeric dates and dashes so later steps only see words. */
function spellOutDates(text: string) {
  const named = (whole: string, year: string, month: string) => {
    const name = monthNames[Number(month) - 1];
    return name ? ` ${name} ${year} ` : whole;
  };
  return text
    .replace(/\S+@\S+/g, " email ")
    .replace(/\b20\d\d-\d\d-\d\d\b/g, " day ")
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b(?!\d)/g, " day ")
    .replace(/\b(20\d\d)-(\d\d)\b/g, named)
    .replace(/\b(\d{1,2})\/(20\d\d)\b/g, (whole, month, year) =>
      named(whole, year, month),
    )
    .replace(/'(\d\d)\b/g, " 20$1")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(dashRange, "$1 to ");
}

/** Spelled out so that "we'll" reads as a question about the future. */
const contractions: Record<string, string> = {
  ll: " will",
  d: " would",
  ve: " have",
  re: " are",
  m: " am",
};

export function tokenize(text: string): Token[] {
  const plain = text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[\u2018\u2019\u02bc]/g, "'");
  const words = spellOutDates(plain)
    .replace(
      /'(ll|d|ve|re|m)\b/gi,
      (_, end: string) => contractions[end.toLowerCase()]!,
    )
    .replace(/'s\b/gi, "")
    .replace(/(\p{L})'(?=\p{L})/gu, "$1");
  return (words.match(tokenPattern) ?? []).map((raw) => ({
    raw,
    text: shortForms[raw.toLowerCase()] ?? raw.toLowerCase(),
  }));
}

export const wordsOf = (text: string) =>
  tokenize(text).map((token) => token.text);

/** Regular English plural and singular spellings of one word. */
export function variants(word: string): string[] {
  const forms = new Set([word]);
  if (/[^aeiou]y$/.test(word)) forms.add(`${word.slice(0, -1)}ies`);
  else if (/(?:s|x|z|ch|sh)$/.test(word)) forms.add(`${word}es`);
  else forms.add(`${word}s`);
  if (/[^f]fe?$/.test(word)) forms.add(word.replace(/fe?$/, "ves"));
  if (word.endsWith("ies")) forms.add(`${word.slice(0, -3)}y`);
  else if (/(?:ss|x|z|ch|sh)es$/.test(word)) forms.add(word.slice(0, -2));
  else if (/[^s]s$/.test(word)) forms.add(word.slice(0, -1));
  return [...forms];
}

/** Length of the phrase match starting at `start`, or 0. */
function matchAt(tokens: Token[], start: number, phrase: string[]) {
  let at = start;
  for (const part of phrase) {
    const optional = part.endsWith("?") && part.length > 1;
    if (tokens[at]?.text === (optional ? part.slice(0, -1) : part)) at += 1;
    else if (!optional) return 0;
  }
  return at - start;
}

export function findPhrases(
  tokens: Token[],
  phrases: readonly string[],
): Span[] {
  const spans: Span[] = [];
  for (const phrase of phrases) {
    const parts = phrase.split(" ");
    for (let start = 0; start < tokens.length; start += 1) {
      const length = matchAt(tokens, start, parts);
      if (length) spans.push({ start, end: start + length });
    }
  }
  return spans.sort((a, b) => a.start - b.start || b.end - a.end);
}

export const isFree = (tokens: Token[], { start, end }: Span) =>
  tokens.slice(start, end).every((token) => !token.claim);

export function claim(tokens: Token[], { start, end }: Span, kind: string) {
  for (let at = start; at < end; at += 1) tokens[at]!.claim ??= kind;
}

/** Finds phrases made only of unclaimed words, and claims them. */
export function claimPhrases(
  tokens: Token[],
  phrases: readonly string[],
  kind: string,
) {
  const spans = findPhrases(tokens, phrases).filter((span) =>
    isFree(tokens, span),
  );
  for (const span of spans) claim(tokens, span, kind);
  return spans;
}

const minTypoLength = 5;
const minSubstitutionLength = 7;

/** True for one plausible typing slip: swapped, missing, extra or wrong letter. */
function isSlip(typed: string, word: string) {
  let at = 0;
  while (at < typed.length && typed[at] === word[at]) at += 1;
  const rest = (text: string, skip: number) => text.slice(at + skip);
  if (typed.length === word.length) {
    if (
      typed.length >= 3 &&
      typed[at] === word[at + 1] &&
      typed[at + 1] === word[at] &&
      rest(typed, 2) === rest(word, 2)
    )
      return true;
    return (
      at > 0 &&
      typed.length >= minSubstitutionLength &&
      rest(typed, 1) === rest(word, 1)
    );
  }
  if (at === 0 || Math.min(typed.length, word.length) < minTypoLength)
    return false;
  return typed.length > word.length
    ? rest(typed, 1) === rest(word, 0)
    : rest(typed, 0) === rest(word, 1);
}

/** Corrects a misspelled word when exactly one known word is one slip away. */
export function correctTypos(tokens: Token[], vocabulary: ReadonlySet<string>) {
  let corrected = 0;
  for (const token of tokens) {
    if (vocabulary.has(token.text) || !/^\p{L}{3,}$/u.test(token.text))
      continue;
    const matches = [...vocabulary].filter((word) => isSlip(token.text, word));
    const sameStart = matches.filter((word) => word[0] === token.text[0]);
    const [match, other] = sameStart.length > 0 ? sameStart : matches;
    if (!match || other) continue;
    token.text = match;
    token.corrected = true;
    corrected += 1;
  }
  return corrected;
}
