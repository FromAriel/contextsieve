// Serves the built shop and the association's site as two separate origins, the
// way a static host would. Different host names keep them apart.
import { fileURLToPath } from "node:url";
import { associationFolder, buildAssociation } from "./build-association.mjs";
import { hostStatic } from "./static-host.mjs";

const shopFolder = fileURLToPath(new URL("../dist/", import.meta.url));
/** GitHub Pages serves a project from a folder named after its repository. */
const shopPath = "/contextsieve/";
const associationPath = "/association/";

export async function serveSites({
  shopPort = 0,
  associationPort = 0,
  /** A published shop to call, instead of serving the local build. */
  publishedShop,
  ...line
} = {}) {
  const shop = publishedShop
    ? undefined
    : await hostStatic(shopFolder, {
        path: shopPath,
        port: shopPort,
        ...line,
      });
  const shopUrl = publishedShop ?? `http://localhost:${shop?.port}${shopPath}`;
  const shopOrigin = new URL(shopUrl).origin;
  await buildAssociation(shopUrl);
  const association = await hostStatic(associationFolder, {
    path: associationPath,
    port: associationPort,
    ...line,
  });
  const associationOrigin = `http://127.0.0.1:${association.port}`;
  return {
    shopOrigin,
    shopUrl,
    associationOrigin,
    associationUrl: associationOrigin + associationPath,
    close: () => Promise.all([shop?.close(), association.close()]),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { shopUrl, associationUrl } = await serveSites({
    shopPort: 4173,
    associationPort: 4174,
  });
  console.log(`Shop:        ${shopUrl}\nAssociation: ${associationUrl}`);
}
