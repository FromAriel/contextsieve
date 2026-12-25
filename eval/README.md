# Held-out evaluation

Thirty questions for checking the question planner: 24 it should answer, 3 it should ask about, and 3 it should refuse. The answers were worked out from the order data and [CONTRACT.md](../docs/planning/CONTRACT.md), without using the implementation.

The first full run is the held-out score. Record it before changing anything. Do not tune later fixes on these questions, copy them into prompts or tests, or edit an expected answer to make a run pass. Once a fix has been guided by a failure here, later scores are no longer held out, and any report should say so.

Scripts run from the repository root:

```sh
node eval/reference.mjs           # check the stored answers
node eval/reference.mjs --write   # recalculate them after a contract or data change
node eval/score.check.mjs         # check the scorer itself
node eval/score.mjs outcomes.json # score a recorded run
```

`outcomes.json` holds `[{ "id", "decision", "result" }]`, one entry per question. `decision` is a `PlanDecision` from [contract.ts](../src/contract.ts), and `result` is a `QueryResult` or `null`. A question with no entry counts as a failure.

A supported question passes only if both the arguments and the result are right. Failures are listed with the worst kind first, because a wrong answer does more harm than an unnecessary question or refusal. `score.mjs` exits with 0 when the targets are met (23 of 24, 3 of 3 and 3 of 3), 1 when they are not, and 2 for a bad outcomes file.

## Other measurements

- `node eval/combining.mjs` counts the withheld figures that two allowed answers give away: 356 of 364 on December 25, 2026.
- `node eval/timings.mjs` times the built sites on a simulated 50 Mbps line. Run `npm run build` first.

## Runs

`node eval/run.mjs <label>` runs every question through the real planner and Needle, and scores it with and without Needle.

| Run                   | Date              | With Needle | Plain code alone | Wrong answers |
| --------------------- | ----------------- | ----------- | ---------------- | ------------- |
| first (held-out)      | December 24, 2026 | 27 of 30    | 28 of 30         | 0             |
| after wording changes | December 25, 2026 | 27 of 30    | 28 of 30         | 0             |
