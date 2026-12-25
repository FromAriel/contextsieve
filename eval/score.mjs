// Scores recorded outcomes against the held-out questions.
//
//   node eval/score.mjs outcomes.json
//
// The file holds [{ id, decision, result }]. `decision` is a PlanDecision from
// src/contract.ts and `result` is a QueryResult or null.
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";

const defaultLimit = 10;
/** Acceptance targets, set before the first run. */
const targets = { supported: 23, clarification: 3, restricted: 3 };

/** Failure labels, worst first. */
export const failureLabels = {
  wrong_answer: "gave a wrong answer",
  should_not_answer: "answered a question it should not have",
  right_result_wrong_arguments: "right result from wrong arguments",
  safe_failure: "safe failure: gave no answer",
  wrong_explanation: "gave no answer, as expected, but for the wrong reason",
  not_recorded: "no outcome recorded",
};

const withoutUndefined = (value) =>
  Object.fromEntries(
    Object.entries(value ?? {}).filter(([, item]) => item !== undefined),
  );

function normalizeArguments(action, args) {
  const clean = withoutUndefined(args);
  // An omitted limit and the default limit are the same request.
  if (action === "rank_sales") clean.limit ??= defaultLimit;
  return clean;
}

function differences(expected, actual) {
  return [...new Set([...Object.keys(expected), ...Object.keys(actual)])]
    .filter((key) => !isDeepStrictEqual(expected[key], actual[key]))
    .map(
      (key) =>
        `${key}: expected ${JSON.stringify(expected[key])}, got ${JSON.stringify(actual[key])}`,
    );
}

/** A result that tells the person something about sales, right or wrong. */
const saysSomething = (result) =>
  Boolean(result) && result.outcome !== "invalid_request";

/**
 * @returns {{ id: string, group: string, passed: boolean,
 *   label: "pass" | keyof typeof failureLabels,
 *   argumentsCorrect: boolean | null, resultCorrect: boolean | null,
 *   problems: string[] }}
 * The two correctness fields are null when the case has nothing to compare.
 */
export function scoreCase(testCase, decision, result) {
  const { id, group, expected } = testCase;
  const finish = (label, problems = [], checks = {}) => ({
    id,
    group,
    passed: label === "pass",
    label,
    argumentsCorrect: null,
    resultCorrect: null,
    ...checks,
    problems,
  });

  if (!decision) return finish("not_recorded");
  const actualKind = `decision: expected ${expected.kind}, got ${decision.kind}`;

  if (expected.kind !== "call") {
    if (saysSomething(result)) {
      return finish("should_not_answer", [
        ...(decision.kind === expected.kind ? [] : [actualKind]),
        "a result was returned",
      ]);
    }
    if (decision.kind === "call")
      return finish("wrong_explanation", [actualKind]);
    const detail = expected.kind === "clarification" ? "missing" : "reason";
    const problems =
      decision.kind === expected.kind
        ? differences(
            { [detail]: expected[detail] },
            { [detail]: decision[detail] },
          )
        : [actualKind];
    return finish(problems.length > 0 ? "wrong_explanation" : "pass", problems);
  }

  if (decision.kind !== "call") {
    // A result without a call means data was read against the decision.
    return saysSomething(result)
      ? finish("wrong_answer", [actualKind, "a result was returned"])
      : finish("safe_failure", [actualKind]);
  }

  const argumentProblems = [
    ...differences({ action: expected.action }, { action: decision.action }),
    ...differences(
      normalizeArguments(expected.action, expected.arguments),
      normalizeArguments(decision.action, decision.arguments),
    ),
  ].map((problem) => `argument ${problem}`);
  const resultProblems = result
    ? differences(expected.result, withoutUndefined(result)).map(
        (problem) => `result ${problem}`,
      )
    : ["result is missing"];
  const checks = {
    argumentsCorrect: argumentProblems.length === 0,
    resultCorrect: resultProblems.length === 0,
  };

  let label = "pass";
  if (!checks.resultCorrect) {
    label = saysSomething(result) ? "wrong_answer" : "safe_failure";
  } else if (!checks.argumentsCorrect) label = "right_result_wrong_arguments";
  return finish(label, [...argumentProblems, ...resultProblems], checks);
}

export function summarize(scored) {
  const groups = {};
  const failures = {};
  for (const { group, passed, label } of scored) {
    groups[group] ??= { passed: 0, total: 0 };
    groups[group].total += 1;
    if (passed) groups[group].passed += 1;
    else failures[label] = (failures[label] ?? 0) + 1;
  }
  return {
    passed: scored.filter((item) => item.passed).length,
    total: scored.length,
    groups,
    failures,
    meetsTargets: Object.entries(targets).every(
      ([group, target]) => (groups[group]?.passed ?? 0) >= target,
    ),
  };
}

function main() {
  const [file] = process.argv.slice(2);
  if (!file) {
    console.error("Usage: node eval/score.mjs outcomes.json");
    process.exitCode = 2;
    return;
  }
  const cases = JSON.parse(
    readFileSync(new URL("questions.json", import.meta.url), "utf8"),
  );
  const recorded = JSON.parse(readFileSync(file, "utf8"));
  const byId = new Map(recorded.map((item) => [item.id, item]));
  const known = new Set(cases.map(({ id }) => id));
  const unknown = recorded.filter(({ id }) => !known.has(id));
  if (byId.size !== recorded.length || unknown.length > 0) {
    console.error("The outcomes file has repeated or unknown case ids.");
    process.exitCode = 2;
    return;
  }

  const scored = cases.map((testCase) => {
    const { decision, result } = byId.get(testCase.id) ?? {};
    return scoreCase(testCase, decision, result);
  });
  const summary = summarize(scored);

  console.log(`Passed ${summary.passed} of ${summary.total}`);
  for (const [group, { passed, total }] of Object.entries(summary.groups)) {
    console.log(`  ${group}: ${passed}/${total} (target ${targets[group]})`);
  }
  for (const [label, description] of Object.entries(failureLabels)) {
    const failed = scored.filter((item) => item.label === label);
    if (failed.length === 0) continue;
    console.log(`\n${label} (${failed.length}): ${description}`);
    for (const { id, problems } of failed) {
      console.log(`  ${id}`);
      for (const problem of problems) console.log(`    ${problem}`);
    }
  }
  console.log(`\nTargets ${summary.meetsTargets ? "met" : "not met"}.`);
  process.exitCode = summary.meetsTargets ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
