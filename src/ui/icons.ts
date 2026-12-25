import { svg } from "./dom";
import type { IconName } from "./turns";

const iconPaths: Record<IconName | "lock", string[]> = {
  answer: ["M5 12.5l4.5 4.5L19 7.5"],
  question: [
    "M8.5 9a3.5 3.5 0 1 1 5.2 3.1c-1.1.6-1.7 1.2-1.7 2.4",
    "M12 18.4v.1",
  ],
  refused: ["M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17", "M6 6l12 12"],
  covered: ["M4 8h16", "M4 12h16", "M4 16h16"],
  empty: ["M6 12h12"],
  message: ["M4.5 5.5h15v10h-8l-4 3.5v-3.5h-3z"],
  problem: ["M12 5v9", "M12 18.4v.1"],
  working: [
    "M12 6.5V12l3.5 2",
    "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17",
  ],
  lock: ["M6.5 11h11v8h-11z", "M8.5 11V8a3.5 3.5 0 0 1 7 0v3"],
};

export function icon(name: keyof typeof iconPaths) {
  return svg(
    "svg",
    { class: "cs-icon", viewBox: "0 0 24 24", "aria-hidden": "true" },
    ...iconPaths[name].map((d) => svg("path", { d })),
  );
}

/** Rows of holes that follow the curve of the bowl: [y, first x, count]. */
const holeRows = [
  [112, 88, 9],
  [126, 100, 8],
  [140, 112, 6],
];
const holeGap = 18;

function colander() {
  const holes = holeRows.flatMap(([y, start, count]) =>
    Array.from({ length: count }, (_, index) =>
      svg("circle", { cx: start + index * holeGap, cy: y, r: 3.6 }),
    ),
  );
  return [
    svg("path", {
      class: "cs-art-handle",
      d: "M62 98H46a10 10 0 0 0 0 16h18M258 98h16a10 10 0 0 1 0 16h-18",
    }),
    svg("path", {
      class: "cs-art-bowl",
      d: "M60 94h200c0 42-34 66-70 66h-60c-36 0-70-24-70-66z",
    }),
    svg("g", { class: "cs-art-holes" }, ...holes),
    svg("path", { class: "cs-art-rim", d: "M54 94h212" }),
  ];
}

/** The small enamel colander used as the product mark. */
export function mark() {
  return svg(
    "svg",
    { class: "cs-mark", viewBox: "36 82 248 88", "aria-hidden": "true" },
    ...colander(),
  );
}

/** Covered order lines go in at the top, and one figure comes out below. */
export function illustration() {
  const lines = [
    [82, 14, 46, 74, 22],
    [96, 34, 60, 46, 28],
    [74, 54, 38, 88, 20],
  ].flatMap(([x, y, first, second, third]) => {
    const gap = 8;
    return [
      svg("rect", { x, y, width: first, height: 10, rx: 2 }),
      svg("rect", { x: x + first + gap, y, width: second, height: 10, rx: 2 }),
      svg("rect", {
        x: x + first + second + gap * 2,
        y,
        width: third,
        height: 10,
        rx: 2,
      }),
    ];
  });
  const label = svg("text", { x: 160, y: 217, "text-anchor": "middle" });
  label.textContent = "One figure";
  return svg(
    "svg",
    { class: "cs-art", viewBox: "30 4 260 240", "aria-hidden": "true" },
    svg("g", { class: "cs-art-lines" }, ...lines),
    ...colander(),
    svg("path", { class: "cs-art-drop", d: "M160 168v18" }),
    svg("rect", {
      class: "cs-art-tag",
      x: 100,
      y: 192,
      width: 120,
      height: 40,
      rx: 8,
    }),
    label,
  );
}
