import { createSession } from "./session";
import { mountApp } from "./ui/app";

const root = document.querySelector<HTMLElement>("#app")!;

try {
  const { runTurn, dataset } = await createSession();
  mountApp(root, {
    runTurn,
    dataset,
    examples: [
      "How many units of Blue Ceramic Bowl sold last quarter?",
      "Rank the products by revenue this month.",
      "What was the best product last quarter?",
      "Which customers bought the Wool Throw?",
    ],
  });
} catch (error) {
  console.error(error);
  root.textContent =
    "ContextSieve could not start. Reload the page, or try another current browser.";
}
