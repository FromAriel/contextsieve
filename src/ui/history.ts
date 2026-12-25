import { button, el } from "./dom";
import { icon } from "./icons";
import { describeTurn, type Turn } from "./turns";

/** The session's questions, newest first. Rows update in place to keep focus. */
export function createHistory(onSelect: (id: number) => void) {
  const rows = new Map<number, HTMLButtonElement>();
  const list = el("ol", { class: "cs-history", role: "list" });
  const element = el(
    "section",
    { hidden: true },
    el("h2", {}, "Questions this session"),
    list,
  );

  return {
    element,
    update(turn: Turn) {
      let row = rows.get(turn.id);
      if (!row) {
        row = button("", () => onSelect(turn.id), "cs-history-row");
        rows.set(turn.id, row);
        list.prepend(el("li", {}, row));
        element.hidden = false;
      }
      const verdict = describeTurn(turn);
      row.replaceChildren(
        icon(verdict.icon),
        el("strong", {}, turn.question),
        el("span", {}, verdict.summary),
      );
    },
    clear() {
      rows.clear();
      list.replaceChildren();
      element.hidden = true;
    },
    select(id: number) {
      for (const [rowId, row] of rows) {
        if (rowId === id) row.setAttribute("aria-current", "true");
        else row.removeAttribute("aria-current");
      }
    },
  };
}
