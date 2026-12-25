/** Splits RFC 4180 CSV text into rows. Blank lines are dropped. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  function endRow() {
    cells.push(cell);
    if (cells.some((value) => value.trim() !== ""))
      rows.push({ line: rowLine, cells });
    cells = [];
    cell = "";
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === "\n") line += 1;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (char === ",") {
      cells.push(cell);
      cell = "";
    } else if (char === "\n") {
      endRow();
      rowLine = line;
    } else if (char !== "\r") cell += char;
  }
  if (quoted) throw new Error("A quoted value is never closed.");
  endRow();
  return rows;
}
