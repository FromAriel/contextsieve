# ContextSieve

**[Try the shop](https://fromariel.github.io/contextsieve/)** or [ask it from another site](https://merchants.vibes-code.com/).

An agent that already knows how to look things up, so other agents don't have to. Another site's agent, or a person, asks about a small shop's sales in plain words. The shop's agent picks the right query and returns only the exact figure, not the order book. Everything runs in the browser, on the open agentic web runtime from Cognizant's challenge.

Plain code reads the question, and a registered action works out the answer from the order book. Needle 3, a small AI model that runs in the browser, can double-check each reading if you turn it on. It is off by default because it did not improve accuracy in our [test](eval/README.md). Unclear questions get a question back. Requests for customers or single orders are refused, and so is any figure drawn from fewer than three customers. That last rule checks one answer at a time. Subtracting one allowed answer from another can recover most of the figures it holds back, as `node eval/combining.mjs` shows.

The sample shop is invented, and its order book is a public file in this repository. A real shop would keep its orders on its own server behind the same actions. You can also open your own sales file (CSV), which is read in the page, kept in memory only and never uploaded.

## Local setup

With Node.js 22.18+ (Node 24 is used for development), run these commands from the project root.

```powershell
npm ci
npm run assets:fetch
npm run dev
```

Open the loopback URL printed by Vite and ask one of the example questions. No API key or model download is needed. To try the Needle double-check, turn it on under **Model settings**. It loads 35 MB from the local server once.

For optional hosted inference, select **Model settings** under the question box, enter your Otari API key, and select **Use Otari**. The same synthetic retail network runs through Cognizant's hosted model client. The question and tool receipt go to Otari in this mode. The key is used for the session in memory. Select **Stop using Otari** to clear it. Hosted inference is off while your own file is open. [Hosted Otari documentation](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/providers/otari.md#hosted-otari-otariai)

## Calling the shop from another site

Any site on the same runtime can call the network at `<shop address>/retail`. Add that URL to an agent's `tools` and the shop's origin to `allowed_peers`. The shop shares three read-only actions through `public/bridge/`. The simplest is `ask_sales`, which takes one plain question. See the [contract](docs/planning/CONTRACT.md#asking-in-plain-words).

`association/` is an example caller, an invented merchants' association. To run both sites on this computer:

```powershell
npm run build
npm run preview:sites
```

Open the association's address and ask a question. The page shows what it will send and waits for your approval. With an Otari key, the association's assistant asks the shop's agent, and both run on your key. To build it for a published shop, run `npm run build:association -- https://shop.example/` and host `dist-association/` under a different host name from the shop.

## Agent runtime and public files

`public/runtime/` is the unmodified Apache-2.0 challenge runtime from Cognizant's `agentic-web` revision `f4d6edb2d7228458b9423c65198fa4414b5c3af4`. The manifest declares the retail network and site action module. The network exposes `website_ask_sales`, `website_total_sales` and `website_rank_sales` to its front agent. In local mode the app replaces the remote inference transport with its own planner. Cognizant validates the call, dispatches the read-only handler, and validates the output receipt. The visible answer comes from the receipt. [Pinned challenge runtime](https://github.com/cognizant-ai-labs/agentic-web/tree/f4d6edb2d7228458b9423c65198fa4414b5c3af4/skills/agentify-website/runtime)

Vite's local servers send `Access-Control-Allow-Origin: *` on `agent-manifest.json`, `retail.network.json`, and `links.json`. GitHub Pages sends the same header on every file. The site is built and published by [pages.yml](.github/workflows/pages.yml). [Challenge site check](https://github.com/cognizant-ai-labs/agentic-web/tree/f4d6edb2d7228458b9423c65198fa4414b5c3af4/conformance)

## Model and SDK files

`npm run assets:fetch` downloads the pinned Cactus 4.0.0 browser SDK and Needle 3 checkpoint to `public/needle/`. It verifies the size and SHA-256 of each file, including the JavaScript loader, WASM binary, C header, and Apache-2.0 license copies. The setup command can be rerun to verify existing files and fetch missing ones. Vite serves these files from the same origin as the app. [Cactus browser SDK release](https://huggingface.co/Cactus-Compute/cactus/tree/1a028f5a3972b67dd8d8752f882113d475e7ec4c/releases/4.0.0/wasm) · [Needle 3 checkpoint](https://huggingface.co/Cactus-Compute/needle3/blob/d6c7d6a2e9655505e0f8e23339356dd1705900eb/needle3.cact)

## Verification

```powershell
npm run format:check
npm run lint
npm run typecheck
npm run test:unit
npm run build
npm run test:browser
npm run test:sites
npm run test:attacks
npm run test:conformance
```

The production build is in `dist/`. The browser smoke test uses an installed Microsoft Edge by default. Set `$env:BROWSER_CHANNEL = 'chrome'` to use an installed Chrome. The test opens a fresh browser context and checks exact answers, help and its examples, a clarification, a refusal, cancelling, the Needle double-check, a private file, direct action calls, and that nothing is stored or sent outside the site. Add `-- --dev` to exercise the development server. `test:sites` has the association ask the shop, first without a key and then with a scripted stand-in for the hosted model. `test:attacks` tries a hostile caller, shop and sales file, and a provider that echoes the key. `test:conformance` downloads the organizer's checker once and runs it on both sites, or on a published address you add after `--`. These tests serve the build from a subfolder, as GitHub Pages does. To test the published shop instead, add `-- --site=<address>` to `test:browser` or `-- --shop=<address> --association=<address>` to `test:sites`.

The query rules are in the [contract](docs/planning/CONTRACT.md), and the accuracy test is in [eval](eval/README.md).

## License

ContextSieve is licensed under the [Apache License 2.0](LICENSE). The runtime in `public/runtime/` and the bridge page come from Cognizant's project under the same license, as the [notice](NOTICE) says. The Needle 3 model and Cactus engine are downloaded separately, and their licenses are downloaded with them.
