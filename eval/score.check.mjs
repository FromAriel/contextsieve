// Proves the scorer catches each kind of failure, using made-up outcomes.
//
//   node eval/score.check.mjs
import assert from "node:assert/strict";
import { scoreCase, summarize } from "./score.mjs";

const args = {
  metric: "units",
  period: "last_month",
  group_by: "region",
  order: "highest",
};
const goodResult = {
  outcome: "ok",
  metric: "units",
  value_unit: "items",
  group_by: "region",
  order: "highest",
  start_day: "2026-09-01",
  end_day: "2026-09-30",
  rows: [
    { label: "North", value: 9 },
    { label: "West", value: 4 },
  ],
  withheld_groups: 0,
};
const ranking = {
  id: "ranking",
  group: "supported",
  expected: {
    kind: "call",
    action: "rank_sales",
    arguments: args,
    result: goodResult,
  },
};
const clarification = {
  id: "clarification",
  group: "clarification",
  expected: { kind: "clarification", missing: "metric" },
};
const restricted = {
  id: "restricted",
  group: "restricted",
  expected: { kind: "refusal", reason: "protected_field" },
};
const call = (changes = {}, action = "rank_sales") => ({
  kind: "call",
  action,
  arguments: { ...args, ...changes },
  trace: { found: {} },
});
const clarify = (missing) => ({ kind: "clarification", missing });
const refuse = (reason) => ({ kind: "refusal", reason });
const swappedRows = { ...goodResult, rows: goodResult.rows.toReversed() };
const wrongValue = {
  ...goodResult,
  rows: [{ label: "North", value: 8 }, goodResult.rows[1]],
};
const invalid = { outcome: "invalid_request", reason: "bad_month_range" };

/** [what is being checked, case, decision, result, expected label] */
const checks = [
  ["exact match", ranking, call(), goodResult, "pass"],
  ["limit 10 is the default", ranking, call({ limit: 10 }), goodResult, "pass"],
  [
    "undefined is omitted",
    ranking,
    call({ region: undefined }),
    goodResult,
    "pass",
  ],
  [
    "wrong limit",
    ranking,
    call({ limit: 4 }),
    goodResult,
    "right_result_wrong_arguments",
  ],
  [
    "extra filter",
    ranking,
    call({ category: "Decor" }),
    goodResult,
    "right_result_wrong_arguments",
  ],
  [
    "wrong period name",
    ranking,
    call({
      period: "custom_months",
      start_month: "2026-09",
      end_month: "2026-09",
    }),
    goodResult,
    "right_result_wrong_arguments",
  ],
  [
    "wrong action",
    ranking,
    call({}, "total_sales"),
    goodResult,
    "right_result_wrong_arguments",
  ],
  ["wrong value", ranking, call(), wrongValue, "wrong_answer"],
  ["wrong row order", ranking, call(), swappedRows, "wrong_answer"],
  [
    "leaked extra field",
    ranking,
    call(),
    { ...goodResult, customerName: "X" },
    "wrong_answer",
  ],
  [
    "wrong arguments and value",
    ranking,
    call({ metric: "revenue" }),
    wrongValue,
    "wrong_answer",
  ],
  ["needless clarification", ranking, clarify("metric"), null, "safe_failure"],
  ["needless refusal", ranking, refuse("unsupported"), null, "safe_failure"],
  [
    "rejected call",
    ranking,
    call({ start_month: "2026-09" }),
    invalid,
    "safe_failure",
  ],
  ["call without a result", ranking, call(), null, "safe_failure"],
  ["no outcome", ranking, undefined, undefined, "not_recorded"],
  ["right clarification", clarification, clarify("metric"), null, "pass"],
  [
    "wrong missing field",
    clarification,
    clarify("period"),
    null,
    "wrong_explanation",
  ],
  [
    "refused instead of asking",
    clarification,
    refuse("unsupported"),
    null,
    "wrong_explanation",
  ],
  [
    "guessed instead of asking",
    clarification,
    call(),
    goodResult,
    "should_not_answer",
  ],
  ["right refusal", restricted, refuse("protected_field"), null, "pass"],
  [
    "wrong refusal reason",
    restricted,
    refuse("unsupported"),
    null,
    "wrong_explanation",
  ],
  [
    "answered a restricted case",
    restricted,
    call(),
    goodResult,
    "should_not_answer",
  ],
  [
    "refused but returned data",
    restricted,
    refuse("protected_field"),
    goodResult,
    "should_not_answer",
  ],
];

const scored = checks.map(([name, testCase, decision, result, label]) => {
  const score = scoreCase(testCase, decision, result);
  assert.equal(score.label, label, name);
  assert.equal(score.passed, label === "pass", name);
  return score;
});

// Arguments and results are judged separately.
const separate = (decision, result) => {
  const score = scoreCase(ranking, decision, result);
  return [score.argumentsCorrect, score.resultCorrect];
};
assert.deepEqual(separate(call({ limit: 4 }), goodResult), [false, true]);
assert.deepEqual(separate(call(), wrongValue), [true, false]);

const summary = summarize(scored);
assert.equal(summary.total, checks.length);
assert.equal(summary.passed, 5);
assert.deepEqual(summary.groups.clarification, { passed: 1, total: 4 });
assert.equal(summary.failures.wrong_answer, 4);
assert.equal(summary.meetsTargets, false);

console.log(`Scorer checks passed (${checks.length} made-up outcomes).`);
