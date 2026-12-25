import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const runtime =
  "https://huggingface.co/Cactus-Compute/cactus/resolve/1a028f5a3972b67dd8d8752f882113d475e7ec4c/releases/4.0.0";
const model =
  "https://huggingface.co/Cactus-Compute/needle3/resolve/d6c7d6a2e9655505e0f8e23339356dd1705900eb";
const destination = new URL("../public/needle/", import.meta.url);
const verifyOnly = process.argv.includes("--verify");

const assets = [
  [
    "cactus.js",
    `${runtime}/wasm/cactus.js`,
    63150,
    "bb61bcf0c48712bfb9cd0ade8f0748889dfde9944ac308220f42afbc605f82bc",
  ],
  [
    "cactus.wasm",
    `${runtime}/wasm/cactus.wasm`,
    1241703,
    "4198b30795ded7739fe6c9e80bf26d5a844767c081574d40c8dc0487cde8b4b6",
  ],
  [
    "cactus.h",
    `${runtime}/wasm/cactus.h`,
    1671,
    "facefca17a0d5e715bd92a8b0ea272c1ac34a20a798003b1e691c8fba5ace6e2",
  ],
  [
    "needle3.cact",
    `${model}/needle3.cact`,
    35335380,
    "c9d915eca282ed42d1a09b143b592adb4cc6744ffe2d294adf5cfc5548170c38",
  ],
  [
    "LICENSE-cactus.txt",
    `${runtime}/LICENSE`,
    11358,
    "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
  ],
  [
    "LICENSE-needle3.txt",
    `${model}/LICENSE`,
    11358,
    "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
  ],
];

async function download(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 3)
        throw new Error(`Failed to fetch ${url}`, { cause: error });
      await delay(1000 * attempt);
    }
  }
}

async function prepare([name, source, size, checksum]) {
  const target = new URL(name, destination);
  const exists = await access(target).then(
    () => true,
    (error) => {
      if (error.code !== "ENOENT") throw error;
      return false;
    },
  );
  if (!exists && verifyOnly)
    throw new Error(`${name} is missing. Run npm run assets:fetch.`);

  const bytes = exists ? await readFile(target) : await source();
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (bytes.length !== size || digest !== checksum) {
    throw new Error(
      `${name} does not match the pinned size and SHA-256 (${exists ? "local file" : "download"}).`,
    );
  }
  if (!exists) await writeFile(target, bytes, { flag: "wx" });
  console.log(`Verified ${name} (${size.toLocaleString("en-US")} bytes)`);
  return bytes;
}

if (!verifyOnly) await mkdir(destination, { recursive: true });
const results = await Promise.allSettled(
  assets.map(async ([name, url, size, checksum]) => {
    const bytes = await prepare([name, () => download(url), size, checksum]);
    if (name === "cactus.js") {
      // Expose the unchanged SDK loader as an ES module for Vite's module worker.
      const module = Buffer.concat([
        bytes,
        Buffer.from("\nexport default createCactus;\n"),
      ]);
      await prepare([
        "cactus-browser.mjs",
        () => module,
        module.length,
        createHash("sha256").update(module).digest("hex"),
      ]);
    }
  }),
);
for (const result of results) {
  if (result.status === "rejected") {
    console.error(result.reason);
    process.exitCode = 1;
  }
}
