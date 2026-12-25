import type { DatasetSummary } from "./dataset";
import { button, definitions, el } from "./dom";
import { formatCount } from "./format";

const templateName = "contextsieve-template.csv";

const columnHelp: Record<string, string> = {
  order_id: "Your order number. Stays private.",
  date: "Order date, such as 2026-09-14.",
  product: "Product name.",
  category: "Product category.",
  region: "Sales region.",
  customer:
    "A name or a code, the same each time for the same customer. Stays private.",
  quantity: "Items sold, as a whole number.",
  unit_price: "Price of one item in US dollars, such as 24.00.",
};

interface PanelActions {
  onFile(file: File): void;
  onSample(): void;
}

function downloadTemplate(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  el("a", { href: url, download: templateName }).click();
  // The click has to start the download before the address is released.
  setTimeout(() => URL.revokeObjectURL(url));
}

/** Says which order book is open, and lets the owner open their own. */
export function createDataPanel(template: string, actions: PanelActions) {
  const name = el("strong");
  const about = el("span");
  const current = el(
    "p",
    { class: "cs-open-book", tabindex: -1 },
    "Open order book: ",
    name,
    " ",
    about,
  );
  const problem = el("p", { class: "cs-field-error", id: "cs-file-error" });
  const picker = el("input", {
    type: "file",
    accept: ".csv,text/csv",
    hidden: true,
    "aria-label": "Sales file",
  });
  const choose = button("Choose a CSV file", () => picker.click());
  choose.setAttribute("aria-describedby", "cs-file-error cs-file-help");
  const chooseLabel = choose.textContent;
  const backToSample = button("Back to the sample shop", actions.onSample);
  const columns = template.split(/\r?\n/, 1)[0].split(",");
  const summary = el("summary", {}, "Open your own sales file");
  const details = el(
    "details",
    { class: "cs-open-file" },
    summary,
    el(
      "div",
      { class: "cs-open-panel" },
      el(
        "p",
        { id: "cs-file-help" },
        "This browser reads the file and keeps it in memory until you close or reload the page. It is never uploaded.",
      ),
      el(
        "div",
        { class: "cs-drop" },
        choose,
        picker,
        el("span", {}, "or drop it anywhere on this page"),
      ),
      problem,
      el("h3", {}, "Columns the file needs"),
      definitions(
        "cs-columns-needed",
        columns.map((column) => [
          column.trim(),
          columnHelp[column.trim()] ?? "Required.",
        ]),
      ),
      el(
        "div",
        {},
        button("Download a template", () => downloadTemplate(template)),
      ),
    ),
  );
  const element = el(
    "section",
    { class: "cs-data", "aria-label": "Order book in use" },
    el("div", { class: "cs-data-now" }, current, backToSample),
    details,
  );

  picker.addEventListener("change", () => {
    const file = picker.files?.[0];
    // Cleared so that choosing the same file again is still a change.
    picker.value = "";
    if (file) actions.onFile(file);
  });

  return {
    element,
    current,
    show(data: DatasetSummary, fileName: string) {
      const sample = data.source === "sample";
      name.textContent = sample ? "the sample shop." : fileName;
      about.textContent = sample
        ? "This is a demo. The shop, its orders and its customers are all invented."
        : `(${formatCount(data.orders)} orders). Read in this browser, never uploaded.`;
      summary.textContent = sample
        ? "Open your own sales file"
        : "Open a different file";
      backToSample.hidden = sample;
      details.open = false;
      problem.textContent = "";
    },
    setLoading(loading: boolean) {
      choose.textContent = loading ? "Reading the file…" : chooseLabel;
      // Stays focusable, so the keyboard keeps its place while reading.
      choose.setAttribute("aria-disabled", String(loading));
      backToSample.setAttribute("aria-disabled", String(loading));
      if (loading) problem.textContent = "";
    },
    showProblem(message: string) {
      details.open = true;
      problem.textContent = message;
      choose.focus();
    },
    showDropTarget(active: boolean) {
      if (active) details.open = true;
      element.toggleAttribute("data-dropping", active);
    },
  };
}

/** Accepts a file dropped anywhere, so a near miss never leaves the page. */
export function acceptDrops(
  target: HTMLElement,
  onFile: (file: File) => void,
  onDragging: (active: boolean) => void,
) {
  const hasFile = (event: DragEvent) =>
    event.dataTransfer?.types.includes("Files") ?? false;
  target.addEventListener("dragover", (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    onDragging(true);
  });
  target.addEventListener("dragleave", (event) => {
    if (!target.contains(event.relatedTarget as Node | null)) onDragging(false);
  });
  target.addEventListener("drop", (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    onDragging(false);
    const file = event.dataTransfer?.files[0];
    if (file) onFile(file);
  });
}
