// Builds the association's site, which calls the shop's agent, for one shop
// address: node scripts/build-association.mjs https://shop.example/
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { orders } from "../public/retail/sales.js";

const root = new URL("../", import.meta.url);
const shopName = "ContextSieve sample shop";
const networkName = "retail";
export const associationFolder = fileURLToPath(
  new URL("dist-association/", root),
);

export async function buildAssociation(shopAddress) {
  const page = new URL(shopAddress);
  if (!page.pathname.endsWith("/")) page.pathname += "/";
  const network = new URL(networkName, page).href;
  await rm(associationFolder, { recursive: true, force: true });
  await mkdir(associationFolder, { recursive: true });
  const copy = (from, to) =>
    cp(new URL(from, root), new URL(`dist-association/${to}`, root), {
      recursive: true,
    });
  await copy("association/", "");
  await copy("public/runtime/", "runtime/");

  const values = {
    "{{SHOP_ORIGIN}}": page.origin,
    "{{SHOP_NETWORK}}": network,
    "{{SHOP_NAME}}": shopName,
  };
  for (const file of ["agent-manifest.json", "desk.network.json"]) {
    const target = new URL(`dist-association/${file}`, root);
    let text = await readFile(target, "utf8");
    for (const [name, value] of Object.entries(values))
      text = text.replaceAll(name, value);
    await writeFile(target, text);
  }
  const shop = {
    name: shopName,
    page: page.href,
    network,
    orderBookBytes: Buffer.byteLength(JSON.stringify(orders)),
  };
  await writeFile(
    new URL("dist-association/shop.json", root),
    `${JSON.stringify(shop, null, 2)}\n`,
  );
  return associationFolder;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const address = process.argv[2];
  if (!address) throw new Error("Give the shop's public address.");
  console.log(`Built ${await buildAssociation(address)} for ${address}`);
}
