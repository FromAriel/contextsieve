// Bundles the question reader for public/, whose modules are served unbundled.
// The site's own page and its bridge for other agents then share one reader.
import { fileURLToPath } from "node:url";
import { build } from "vite";

const path = (relative) =>
  fileURLToPath(new URL(`../${relative}`, import.meta.url));

await build({
  configFile: false,
  publicDir: false,
  logLevel: "warn",
  build: {
    target: "es2022",
    outDir: path("public/retail"),
    emptyOutDir: false,
    minify: false,
    lib: {
      entry: path("src/reader/ask-sales.ts"),
      formats: ["es"],
      fileName: () => "reader.js",
    },
  },
});
