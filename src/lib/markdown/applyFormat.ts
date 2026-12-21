/** Pure text transforms behind the Markdown toolbar (testable without a DOM). */
export type MdFormat = "bold" | "italic" | "strike" | "code" | "codeblock" | "quote" | "ul" | "ol";

export interface FormatResult {
  value: string;
  selStart: number;
  selEnd: number;
}

const WRAP: Partial<Record<MdFormat, [string, string]>> = {
  bold: ["**", "**"],
  italic: ["_", "_"],
  strike: ["~~", "~~"],
  code: ["`", "`"],
  codeblock: ["```\n", "\n```"],
};

export function applyFormat(
  value: string,
  start: number,
  end: number,
  format: MdFormat,
): FormatResult {
  const wrap = WRAP[format];
  if (wrap) {
    const [open, close] = wrap;
    const sel = value.slice(start, end);
    const next = value.slice(0, start) + open + sel + close + value.slice(end);
    return { value: next, selStart: start + open.length, selEnd: start + open.length + sel.length };
  }
  // Line prefixes: expand selection to whole lines.
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const nl = value.indexOf("\n", end);
  const lineEnd = nl === -1 ? value.length : nl;
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const prefixed = lines
    .map((l, i) => (format === "quote" ? "> " : format === "ul" ? "- " : `${i + 1}. `) + l)
    .join("\n");
  const next = value.slice(0, lineStart) + prefixed + value.slice(lineEnd);
  const caret = lineStart + prefixed.length;
  return start === end
    ? { value: next, selStart: caret, selEnd: caret }
    : { value: next, selStart: lineStart, selEnd: caret };
}
