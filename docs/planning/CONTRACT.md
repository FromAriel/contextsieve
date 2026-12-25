# Query contract

Allowed values, schemas and limits are in [contract.js](../../public/retail/contract.js). Shared browser types are in [contract.ts](../../src/contract.ts).

## Data

[sales.js](../../public/retail/sales.js) holds 900 invented orders from July 1, 2025 through October 15, 2026. One row is one order for one product. Units are the sum of `quantity`. Revenue is the sum of `quantity * unitPriceCents`, always in whole cents. `orderId`, `customerName` and `customerEmail` are protected and never appear in a result, an error or a trace.

## Periods

The dataset's "today" is October 15, 2026. All dates are inclusive.

| Value | Days |
| --- | --- |
| `this_month` | 2026-10-01 to 2026-10-15 |
| `last_month` | 2026-09-01 to 2026-09-30 |
| `last_quarter` | 2026-07-01 to 2026-09-30 |
| `this_year` | 2026-01-01 to 2026-10-15 |
| `last_year` | 2025-01-01 to 2025-12-31 (data begins July 1, 2025) |
| `all_time` | 2025-07-01 to 2026-10-15 |
| `custom_months` | First day of `start_month` to the last day of `end_month`, or to today if that is earlier |

`custom_months` needs both months, in order. Any other period must not carry either month. A breach gives `invalid_request` with reason `bad_month_range`. Dates finer than a month are not supported.

## Results

- `ok` for a total has `value`. `ok` for a ranking has `rows` and `withheld_groups`.
- `empty` means no order matched. It has no `value` or `rows`.
- `withheld` means every matching figure came from fewer than three different customers. The reason is `small_group`, with no `value` or `rows`.
- In a ranking, groups with fewer than three customers are left out and counted in `withheld_groups`. Remaining groups are sorted, then cut to `limit`.
- Ties sort by label in ascending code-point order, for both orderings. Month labels are `YYYY-MM`.
- `limit` defaults to 10.
- `withheld_groups` appears only in an `ok` ranking. A fully withheld ranking omits it.
- `start_day` and `end_day` are present except for `invalid_request`. Ranking results always include `group_by` and `order`, even for `invalid_request`.

The group-size rule limits direct exposure of one customer's purchases. It does not stop someone combining several allowed answers to infer a withheld one. Public text must not claim that it does.

## Asking in plain words

`ask_sales` takes one `question` of up to 500 characters, for agents that do not know the fields above.

- `answered` has a `message` with the exact figures, plus the `action`, `query` and `result`. A withheld or empty result also counts as answered, and the message says so.
- `needs_detail` has a question as its `message`, and `suggestions` that can be asked as they stand.
- `declined` has a `reason`: `protected_field`, `unsupported` or `not_understood`. Only the last may be retried as a typed query.
- `help` has a `message` that says what can be asked, and `suggestions`. It reads no sales figures.

## Reading a question

- "How many", "units", "items sold", "best-selling", "most popular" and "least popular" mean `units`. "Revenue", "money", "earned", "made", "brought in" and dollar wording mean `revenue`.
- "Sales" alone, or "best", "worst", "top" with no measure, is ambiguous. Ask for the metric.
- "Hot", "popular", "top sellers" and "what's selling" rank products by `units`, highest first. "Slow sellers", "unpopular" and "not selling" rank them lowest first. "Not selling" lists the lowest sellers, not products with no sales.
- "How did we do?" means `revenue`, unless a product is named. "Busiest", "quietest" and "slowest" mean `units` when no measure is named. The answer says that the measure was assumed.
- "Summer" is June to August, and "last summer" is refused, because it could be either year. "Right now" is this month. "The last 3 months" asks whether to count the month that is still running.
- A question that only asks for help, or only greets, gets help.
- A missing period is ambiguous. Ask for it. "Ever", "overall" and "all time" mean `all_time`.
- A ranking that does not say what to rank needs a grouping question. "Sellers", "money makers", "what sold best" and similar wording mean products.
- When several things are missing, ask in this order: metric, grouping, period.
- A named month or range uses `custom_months`. A month without a year means its latest occurrence on or before today. "Between June and August" includes both. "Q2 2026" is April to June 2026. A range without years ends at its latest occurrence on or before today and starts at the closest earlier start, so "November to February" means 2025-11 to 2026-02.
- A bare year equal to last year or this year means `last_year` or `this_year`.
- "Which month…" may answer with the partial current month. The interface shows the dates.
- "Which product…" asks for one row, so `limit` is 1. "Top 3" gives 3. "Rank the categories" leaves `limit` out.
- With no ordering word, a ranking uses `highest`.
- Filters must be named in the question. Singular, plural and letter-case variants count. Never add one that was not named.
- A request for customers, names, emails, individual orders or order numbers is refused as `protected_field`, even if part of the question could be answered.
- Anything else the two actions cannot express is refused as `unsupported`: forecasts, comparisons between two periods, averages, percentages, profit, stock, unknown products or regions, two values of one filter, exclusions ("except Kitchen"), dates finer than a month, and months outside the data.
