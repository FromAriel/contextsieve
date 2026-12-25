import assert from "node:assert/strict";
import { test } from "node:test";
import { readHostedKey } from "../src/ui/shop.ts";

test("a key is found on its own or inside Otari's sample command", () => {
  const key = "otk_v1_us_Ab3-x_9Z";
  for (const pasted of [
    key,
    `  ${key}\n`,
    `"${key}"`,
    `export OTARI_API_KEY='${key}'\ncurl 'https://api.otari.ai/'`,
    `Bearer ${key} \\`,
  ])
    assert.equal(readHostedKey(pasted), key, pasted);
  for (const pasted of [
    "",
    "sk-something-else",
    "otk_",
    "export OTARI_API_KEY='otk_v1_us_Ab3••••••9Z'",
    "otk_v1_us_Ab3…9Z",
    "otk_v1_us_Ab3****9Z",
  ])
    assert.equal(readHostedKey(pasted), "", pasted);
});
