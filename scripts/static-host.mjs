// A plain static server that behaves like GitHub Pages: files under a subfolder,
// any-origin reads, no other special headers. Optionally as slow as a real line.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};
const bitsPerByte = 8;
const bitsPerMegabit = 1_000_000;
const millisecondsPerSecond = 1000;

/** Makes all responses share one line of the given speed. */
function sharedLine(megabitsPerSecond) {
  let freeAt = 0;
  return () =>
    new Transform({
      async transform(chunk, _, done) {
        const seconds =
          (chunk.length * bitsPerByte) / (megabitsPerSecond * bitsPerMegabit);
        freeAt =
          Math.max(freeAt, performance.now()) + seconds * millisecondsPerSecond;
        await delay(Math.max(0, freeAt - performance.now()));
        done(null, chunk);
      },
    });
}

/**
 * @param {string} folder Built files to serve.
 * @param {{ path?: string, port?: number, megabitsPerSecond?: number, latencyMs?: number }} options
 */
export async function hostStatic(
  folder,
  { path = "/", port = 0, megabitsPerSecond, latencyMs = 0 } = {},
) {
  const root = normalize(folder.endsWith(sep) ? folder : folder + sep);
  const throttle = megabitsPerSecond && sharedLine(megabitsPerSecond);
  const server = createServer(async (request, response) => {
    if (latencyMs) await delay(latencyMs);
    const { pathname } = new URL(request.url ?? "/", "http://host");
    let relative = decodeURIComponent(pathname);
    relative = relative.startsWith(path) ? relative.slice(path.length) : "\0";
    if (relative === "" || relative.endsWith("/")) relative += "index.html";
    const file = join(root, relative);
    const found =
      !relative.includes("\0") &&
      file.startsWith(root) &&
      (await stat(file).catch(() => undefined));
    response.setHeader("Access-Control-Allow-Origin", "*");
    if (!found || !found.isFile()) {
      response.writeHead(404, { "Content-Type": "text/html" });
      response.end("Not found");
      return;
    }
    response.writeHead(200, {
      "Content-Type": types[extname(file)] ?? "application/octet-stream",
      "Content-Length": found.size,
      "Cache-Control": "max-age=600",
    });
    const steps = [createReadStream(file), ...(throttle ? [throttle()] : [])];
    // A visitor who closes the page ends the download early.
    await pipeline([...steps, response]).catch(() => {});
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
