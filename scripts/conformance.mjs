// Runs the organizer's Stage 1 check on both built sites, or on a published one:
//   npm run test:conformance
//   npm run test:conformance -- https://shop.example/
// The checker is downloaded once, at a pinned revision, into .cache/.
import { execFile, spawnSync } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serveSites } from "./serve-sites.mjs";

const revision = "2775370b561495317472a1edaf879d1dbf28f353";
const cache = new URL(`../.cache/agentic-web-${revision}/`, import.meta.url);
const checker = fileURLToPath(new URL("conformance/check_site.mjs", cache));
const defaultBrowser =
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

async function download() {
  const response = await fetch(
    `https://codeload.github.com/cognizant-ai-labs/agentic-web/tar.gz/${revision}`,
  );
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  await mkdir(cache, { recursive: true });
  const archive = new URL("source.tar.gz", cache);
  await writeFile(archive, Buffer.from(await response.arrayBuffer()));
  const { status } = spawnSync(
    "tar",
    ["-xzf", "source.tar.gz", "--strip-components=1"],
    { cwd: fileURLToPath(cache), stdio: "inherit" },
  );
  if (status !== 0) throw new Error("The checker could not be unpacked.");
}

/** Runs beside this process, which is still serving the local sites. */
async function check(url, isLocal) {
  console.log(`\n${url}`);
  const args = [checker, url, "--chrome", process.env.CHROME || defaultBrowser];
  if (isLocal) args.push("--local-site");
  const { failed, output } = await new Promise((resolve) => {
    execFile(process.execPath, args, (error, stdout, stderr) =>
      resolve({ failed: Boolean(error), output: stdout + stderr }),
    );
  });
  const notable = /^(FAIL|WARN|Result)/;
  const lines = output.split("\n");
  console.log(lines.filter((line) => notable.test(line)).join("\n"));
  return !failed;
}

await access(checker).catch(download);
const published = process.argv.slice(2);
const sites = published.length ? undefined : await serveSites();
try {
  const urls = sites ? [sites.shopUrl, sites.associationUrl] : published;
  for (const url of urls)
    if (!(await check(url, Boolean(sites)))) process.exitCode = 1;
} finally {
  await sites?.close();
}
