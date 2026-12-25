import { defineConfig, type Connect } from "vite";

/** Manifests, networks and links at the site root, which other sites read. */
const publicNetworkFile = /^\/[^/]+\.json$/;

function addNetworkCors({ middlewares }: { middlewares: Connect.Server }) {
  middlewares.use((request, response, next) => {
    if (publicNetworkFile.test(request.url?.split("?", 1)[0] ?? "")) {
      response.setHeader("Access-Control-Allow-Origin", "*");
    }
    next();
  });
}

export default defineConfig({
  // Relative addresses, so the build also works from a host's subfolder.
  base: "./",
  plugins: [
    {
      name: "public-network-cors",
      configureServer: addNetworkCors,
      configurePreviewServer: addNetworkCors,
    },
  ],
});
