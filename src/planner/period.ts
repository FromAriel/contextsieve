import { claim, claimPhrases, type Span, type Token } from "./text.ts";
import {
  monthLeads,
  monthNames,
  monthShortNames,
  periodWording,
  seasonMonths,
  numberWords,
  type UnsupportedReason,
} from "./wording.ts";

export interface PeriodChoice {
  period: string;
  start_month?: string;
  end_month?: string;
}

export type PeriodFinding =
  | { state: "found"; choice: PeriodChoice }
  | { state: "missing" }
  /** A period was mentioned, but it can be read in more than one way. */
  | { state: "unclear"; choices?: PeriodChoice[] }
  | { state: "unsupported"; reason: UnsupportedReason };

/** One mention of a time: a relative period, or a span of whole months. */
interface Mention extends Span {
  relative?: string;
  first: number;
  last: number;
  year?: number;
}

const kind = "period";
const unsupported = (reason: UnsupportedReason): PeriodFinding => ({
  state: "unsupported",
  reason,
});
const includes = (words: readonly string[], word: string | undefined) =>
  word !== undefined && words.includes(word);

/** Counts months from year 0, so ranges can be compared and shifted. */
const indexOf = (year: number, month: number) => year * 12 + month - 1;
const labelOf = (index: number) =>
  `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;

function readYear(token: Token | undefined) {
  return token && !token.claim && /^(?:19|20)\d\d$/.test(token.text)
    ? Number(token.text)
    : undefined;
}

function monthAt(tokens: Token[], at: number) {
  const token = tokens[at];
  if (!token || token.claim) return 0;
  if (token.text === "may") {
    const named =
      (at > 0 && token.raw !== "may") ||
      includes(monthLeads, tokens[at - 1]?.text) ||
      readYear(tokens[at + 1]) !== undefined;
    return named ? 5 : 0;
  }
  return (
    monthNames.indexOf(token.text) + 1 || (monthShortNames[token.text] ?? 0)
  );
}

function isDayNumber(tokens: Token[], at: number) {
  const token = tokens[at];
  return (
    !!token &&
    !token.claim &&
    /^(?:[12]?\d|3[01])(?:st|nd|rd|th)?$/.test(token.text)
  );
}

/** Reads "2026", "of 2026", "last year" or "of this year" after a month. */
function yearAfter(tokens: Token[], at: number, thisYear: number) {
  const next = includes(["of", "in", "during"], tokens[at]?.text) ? at + 1 : at;
  const year = readYear(tokens[next]);
  if (year) return { year, end: next + 1 };
  if (tokens[next + 1]?.text !== "year") return undefined;
  const word = tokens[next]?.text;
  if (includes(periodWording.current, word))
    return { year: thisYear, end: next + 2 };
  if (includes(periodWording.previous, word))
    return { year: thisYear - 1, end: next + 2 };
  return undefined;
}

/** Reads a month, quarter or half-year name starting at `at`. */
function namedSpan(tokens: Token[], at: number) {
  const month = monthAt(tokens, at);
  if (month) return { first: month, last: month, end: at + 1 };
  const word = tokens[at]?.text ?? "";
  const season = tokens[at]?.claim ? undefined : seasonMonths[word];
  if (season)
    return { first: season[0], last: season[1], end: at + 1, isSeason: true };
  const compact = /^([qh])([1-4])$/.exec(word);
  const ordinal = periodWording.ordinals[word];
  const unit = compact
    ? { q: "quarter", h: "half" }[compact[1]!]
    : ordinal && tokens[at + 1]?.text;
  const size = unit === "quarter" ? 3 : unit === "half" ? 6 : 0;
  if (!size) return undefined;
  const fromEnd = word === "last" || word === "final";
  const position = fromEnd
    ? 12 / size
    : compact
      ? Number(compact[2])
      : ordinal!;
  if (position * size > 12) return undefined;
  return {
    first: (position - 1) * size + 1,
    last: position * size,
    end: at + (compact ? 1 : 2),
    needsYear: fromEnd,
  };
}

interface Found {
  mentions: Mention[];
  rolling: boolean;
  /** The 3 in "the last 3 months". */
  recentMonths?: number;
}

/** Collects every mention of a time, claiming its words. */
function findMentions(
  tokens: Token[],
  thisYear: number,
  thisMonth: number,
): Found | PeriodFinding {
  const mentions: Mention[] = [];
  const add = (mention: Mention) => {
    claim(tokens, mention, kind);
    mentions.push(mention);
  };
  const addRelative = (span: Span, relative: string) =>
    add({ ...span, relative, first: 0, last: 0 });

  for (const span of claimPhrases(tokens, periodWording.yearToDate, kind))
    addRelative(span, "this_year");
  for (const span of claimPhrases(tokens, periodWording.monthToDate, kind))
    addRelative(span, "this_month");

  let rolling = false;
  let recentMonths: number | undefined;
  for (let at = 0; at < tokens.length; at += 1) {
    if (tokens[at]!.claim) continue;

    const span = namedSpan(tokens, at);
    const spanYear = span && yearAfter(tokens, span.end, thisYear);
    if (span && (!span.needsYear || spanYear)) {
      if (span.first === span.last && namesOneDay(tokens, at))
        return unsupported("fine_dates");
      const before = tokens[at - 1]?.text;
      const end = spanYear?.end ?? span.end;
      let year = spanYear?.year;
      let start = at;
      // "Last summer" may be this year's or the one before.
      if (span.isSeason && includes(periodWording.previous, before))
        return unsupported("season");
      if ((span.isSeason || span.first === span.last) && !year) {
        // "last October" while October is running means the one before.
        if (includes(periodWording.previous, before) || before === "past") {
          year = span.first < thisMonth ? thisYear : thisYear - 1;
          start = at - 1;
        } else if (includes(periodWording.current, before)) {
          year = thisYear;
          start = at - 1;
        }
      }
      add({ start, end, first: span.first, last: span.last, year });
      at = end - 1;
      continue;
    }

    const word = tokens[at]!.text;
    const unit = tokens[at + 1]?.text;
    const isCurrent = includes(periodWording.current, word);
    const isPrevious = includes(periodWording.previous, word);
    const isRolling = includes(periodWording.rolling, word);
    if (includes(["month", "quarter", "year"], unit)) {
      if (isCurrent || isPrevious) {
        if (tokens[at + 2]?.text === "before")
          return unsupported("rolling_period");
        addRelative(
          { start: at, end: at + 2 },
          `${isCurrent ? "this" : "last"}_${unit}`,
        );
        continue;
      }
      if (isRolling) {
        claim(tokens, { start: at, end: at + 2 }, kind);
        rolling = true;
        continue;
      }
    }
    if (
      (isPrevious || isRolling) &&
      includes(["months", "quarters", "years"], tokens[at + 2]?.text)
    ) {
      const count = /^\d+$/.test(unit!) ? Number(unit) : numberWords[unit!];
      const isVague = includes(periodWording.vague, unit);
      // "Each of the last 3 months" wants several figures, not one.
      const isEach = tokens.slice(0, at).some(({ text }) => text === "each");
      if (tokens[at + 2]!.text !== "months" || isEach || !(count || isVague))
        return unsupported("rolling_period");
      claim(tokens, { start: at, end: at + 3 }, kind);
      if (count && !recentMonths) recentMonths = count;
      else rolling = true;
      continue;
    }

    const year = readYear(tokens[at]);
    if (year === undefined) continue;
    const yearSpan = { start: at, end: at + 1 };
    if (year === thisYear) addRelative(yearSpan, "this_year");
    else if (year === thisYear - 1) addRelative(yearSpan, "last_year");
    // An older year is a span of months, if the data goes back that far.
    else add({ ...yearSpan, first: 1, last: 12, year });
  }
  mentions.sort((a, b) => a.start - b.start);
  return { mentions, rolling, recentMonths };
}

/** True for "March 5", "5 March" and "5th of March", but not "top 5 March". */
function namesOneDay(tokens: Token[], at: number) {
  if (isDayNumber(tokens, at + 1)) return true;
  if (tokens[at - 1]?.text === "of" && isDayNumber(tokens, at - 2)) return true;
  const listed = includes(
    ["top", "best", "bottom", "worst"],
    tokens[at - 2]?.text,
  );
  return isDayNumber(tokens, at - 1) && !listed;
}

export function readPeriod(tokens: Token[], months: string[]): PeriodFinding {
  const latestLabel = months.at(-1);
  if (!latestLabel) return { state: "missing" };
  // The last month in the schema is the dataset's "today".
  const [thisYear, thisMonth] = latestLabel.split("-").map(Number) as [
    number,
    number,
  ];
  const latest = indexOf(thisYear, thisMonth);
  const found = findMentions(tokens, thisYear, thisMonth);
  if ("state" in found) return found;
  // Read after "since the start of the year", which begins the same way.
  const allTime = claimPhrases(tokens, periodWording.allTime, kind).length > 0;
  claimPhrases(tokens, periodWording.toDate, kind);

  const mentions = mergeRelativeYear(tokens, found.mentions, thisYear);
  if (found.rolling)
    return mentions.length ? unsupported("two_periods") : { state: "unclear" };

  const custom = (start: number, end: number): PeriodFinding => {
    if (start > end) return { state: "unclear" };
    const range = { start_month: labelOf(start), end_month: labelOf(end) };
    return months.includes(range.start_month) &&
      months.includes(range.end_month)
      ? { state: "found", choice: { period: "custom_months", ...range } }
      : unsupported("outside_data");
  };
  if (found.recentMonths) {
    if (mentions.length) return unsupported("rolling_period");
    // Whole months only, or counting the month that is still running.
    const choices = [latest - 1, latest].flatMap((end) => {
      const finding = custom(end - found.recentMonths! + 1, end);
      return finding.state === "found" ? [finding.choice] : [];
    });
    return choices.length
      ? { state: "unclear", choices }
      : unsupported("outside_data");
  }
  /** The latest year in which this span had fully begun. */
  const latestYear = ({ last }: Mention) =>
    indexOf(thisYear, last) <= latest ? thisYear : thisYear - 1;
  const resolve = (mention: Mention): PeriodFinding => {
    if (mention.relative === "this_quarter")
      return custom(latest - ((thisMonth - 1) % 3), latest);
    if (mention.relative)
      return { state: "found", choice: { period: mention.relative } };
    const year = mention.year ?? latestYear(mention);
    return custom(indexOf(year, mention.first), indexOf(year, mention.last));
  };

  const [one, two] = mentions;
  if (!one)
    return allTime
      ? { state: "found", choice: { period: "all_time" } }
      : { state: "missing" };

  if (!two) {
    const now = findNowAfter(tokens, one.end);
    if (now) claim(tokens, now, kind);
    if (now || leadsWith(tokens, one.start, periodWording.openStart)) {
      claimLead(tokens, one.start);
      if (one.relative === "this_year" || one.relative === "this_month")
        return resolve(one);
      if (one.relative) return unsupported("rolling_period");
      const year = one.year ?? latestYear({ ...one, last: one.first });
      const isAfter = tokens[one.start - 1]?.text === "after";
      return custom(indexOf(year, isAfter ? one.last + 1 : one.first), latest);
    }
    if (leadsWith(tokens, one.start, periodWording.openEnd)) {
      claimLead(tokens, one.start);
      return { state: "unclear" };
    }
    return resolve(one);
  }

  if (mentions.some((mention) => mention.relative))
    return unsupported("two_periods");
  const joins = mentions.slice(1).map((mention, at) =>
    tokens
      .slice(mentions[at]!.end, mention.start)
      .map((token) => token.text)
      .join(" "),
  );
  const lead = tokens[one.start - 1];
  const isRange =
    mentions.length === 2 &&
    (/^(?:to|through|until|till|up to)$/.test(joins[0]!) ||
      (lead?.text === "between" && joins[0] === "and"));
  if (!isRange && !joins.every((join) => join === "" || join === "and"))
    return unsupported("two_periods");

  const last = mentions.at(-1)!;
  claim(tokens, { start: one.start, end: last.end }, kind);
  if (lead?.text === "between" || lead?.text === "from") lead.claim ??= kind;
  fillYears(mentions, latestYear);
  const followsPrevious = (mention: Mention, at: number) => {
    const before = mentions[at - 1];
    return (
      !before ||
      indexOf(mention.year!, mention.first) ===
        indexOf(before.year!, before.last) + 1
    );
  };
  // "June and July" is one span; "June and August" is two.
  if (!isRange && !mentions.every(followsPrevious))
    return unsupported("two_periods");
  return custom(indexOf(one.year!, one.first), indexOf(last.year!, last.last));
}

/** Joins "last year in August" and "in 2026, March" into one mention. */
function mergeRelativeYear(
  tokens: Token[],
  mentions: Mention[],
  thisYear: number,
) {
  const merged: Mention[] = [];
  for (const mention of mentions) {
    const before = merged.at(-1);
    const isYear =
      before?.relative === "last_year" || before?.relative === "this_year";
    const gap = tokens
      .slice(before?.end ?? 0, mention.start)
      .map((token) => token.text)
      .join(" ");
    if (
      isYear &&
      !mention.relative &&
      mention.year === undefined &&
      ["", "in", "during"].includes(gap)
    ) {
      merged[merged.length - 1] = {
        ...mention,
        start: before.start,
        year: before.relative === "this_year" ? thisYear : thisYear - 1,
      };
    } else merged.push(mention);
  }
  return merged;
}

/** Fills missing years so that mentions run forward in time. */
function fillYears(mentions: Mention[], latestYear: (m: Mention) => number) {
  const last = mentions.at(-1)!;
  if (mentions.every((mention) => mention.year === undefined))
    last.year = latestYear(last);
  for (let at = mentions.length - 2; at >= 0; at -= 1) {
    const mention = mentions[at]!;
    const next = mentions[at + 1]!;
    if (next.year !== undefined)
      mention.year ??= mention.first <= next.first ? next.year : next.year - 1;
  }
  for (let at = 1; at < mentions.length; at += 1) {
    const mention = mentions[at]!;
    const before = mentions[at - 1]!;
    mention.year ??=
      mention.first >= before.first ? before.year! : before.year! + 1;
  }
}

function leadsWith(tokens: Token[], at: number, leads: readonly string[]) {
  return leads.some((lead) => {
    const words = lead.split(" ");
    return words.every(
      (word, offset) => tokens[at - words.length + offset]?.text === word,
    );
  });
}

function claimLead(tokens: Token[], at: number) {
  const leads = /^(?:since|starting|after|from|until|till|before|up)$/;
  for (const token of tokens.slice(Math.max(0, at - 2), at))
    if (leads.test(token.text)) token.claim ??= kind;
}

/** Finds "to today", "until now" or "onwards" after a start month. */
function findNowAfter(tokens: Token[], at: number): Span | undefined {
  if (includes(["onward", "onwards"], tokens[at]?.text))
    return { start: at, end: at + 1 };
  let next = at;
  while (includes(["up", "to", "until", "till", "through"], tokens[next]?.text))
    next += 1;
  return next > at && includes(periodWording.now, tokens[next]?.text)
    ? { start: at, end: next + 1 }
    : undefined;
}
