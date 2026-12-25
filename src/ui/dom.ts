// Small DOM builders. Text always goes in through text nodes, never markup.

type Child = Node | string | null | undefined | false;
type Attributes = Record<string, string | number | boolean | undefined>;

const svgNamespace = "http://www.w3.org/2000/svg";

function applyAttributes(element: Element, attributes: Attributes) {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? "" : String(value));
  }
}

const isShown = (child: Child): child is Node | string => Boolean(child);

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  applyAttributes(element, attributes);
  element.append(...children.filter(isShown));
  return element;
}

export function svg(
  tag: string,
  attributes: Attributes = {},
  ...children: SVGElement[]
): SVGElement {
  const element = document.createElementNS(svgNamespace, tag);
  applyAttributes(element, attributes);
  element.append(...children);
  return element;
}

export function button(
  label: string,
  onClick: () => void,
  className = "cs-button",
): HTMLButtonElement {
  const element = el("button", { type: "button", class: className }, label);
  element.addEventListener("click", onClick);
  return element;
}

/** A list of term and value pairs. */
export function definitions(
  className: string,
  entries: [string, Child | Child[]][],
): HTMLDListElement {
  return el(
    "dl",
    { class: className },
    ...entries.map(([term, value]) =>
      el(
        "div",
        {},
        el("dt", {}, term),
        el("dd", {}, ...(Array.isArray(value) ? value : [value])),
      ),
    ),
  );
}
