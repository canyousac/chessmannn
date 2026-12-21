/**
 * Tiny, dependency-free Markdown renderer for organizer-written event content
 * (About the event, Terms & conditions). It builds React elements directly and
 * never produces HTML strings, so organizer text cannot inject markup (no
 * dangerouslySetInnerHTML). Plain text renders exactly as before: paragraphs
 * split on blank lines, single line breaks preserved.
 *
 * Syntax: **bold** / *bold* (custom: single asterisk is bold)  _italic_  ~~strike~~  # / ## / ### headings  \\ escapes literal markers;  `code`  ```block```  > quote  - / * list  1. list
 */
import { Fragment, type ReactNode } from "react";

export type MdInline =
  { t: "text"; v: string } | { t: "b" | "i" | "s"; c: MdInline[] } | { t: "code"; v: string };

export type MdBlock =
  | { t: "p"; lines: MdInline[][] }
  | { t: "pre"; v: string }
  | { t: "h"; level: 1 | 2 | 3; c: MdInline[] }
  | { t: "quote"; lines: MdInline[][] }
  | { t: "ul" | "ol"; items: MdInline[][]; start?: number };

// Ordered longest-first so "**" wins over "*".
const MARKS: { m: string; k: "b" | "i" | "s" }[] = [
  { m: "**", k: "b" },
  { m: "__", k: "b" },
  { m: "~~", k: "s" },
  { m: "*", k: "b" },
  { m: "_", k: "i" },
];
const ESCAPABLE = "\\`*_~>#-.[]()!+";

export function parseInline(src: string): MdInline[] {
  const out: MdInline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ t: "text", v: buf });
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\" && ESCAPABLE.includes(src[i + 1] ?? "")) {
      buf += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: "code", v: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    const mark = MARKS.find(({ m }) => src.startsWith(m, i));
    if (mark) {
      const { m, k } = mark;
      const after = src[i + m.length];
      const intraword = m[0] === "_" && /\w/.test(src[i - 1] ?? "");
      if (after && after !== " " && !intraword) {
        let end = -1;
        for (let j = i + m.length + 1; j <= src.length - m.length; j++) {
          if (src[j - 1] === "\\") continue;
          if (
            src.startsWith(m, j) &&
            src[j - 1] !== " " &&
            !(m.length === 1 && src[j + 1] === m) &&
            !(m[0] === "_" && /\w/.test(src[j + m.length] ?? ""))
          ) {
            end = j;
            break;
          }
        }
        if (end > 0) {
          flush();
          out.push({ t: k, c: parseInline(src.slice(i + m.length, end)) });
          i = end + m.length;
          continue;
        }
      }
      // Unmatched marker: keep it literal.
      buf += m;
      i += m.length;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

const HEADING = /^\s{0,3}(#{1,3})\s+(.*?)\s*#*\s*$/;
const UL = /^\s*[-*]\s+(.*)$/;
const OL = /^\s*(\d+)[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;

export function parseMarkdown(source: string | null | undefined): MdBlock[] {
  const lines = (source ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.trim().startsWith("```")) {
      const first = line.trim().slice(3);
      // Single-line ```text```
      if (first.endsWith("```") && first.length >= 3) {
        blocks.push({ t: "pre", v: first.slice(0, -3) });
        i++;
        continue;
      }
      const body: string[] = first ? [first] : [];
      i++;
      while (i < lines.length && !lines[i].trim().endsWith("```")) body.push(lines[i++]);
      if (i < lines.length) {
        const last = lines[i].trim().slice(0, -3);
        if (last) body.push(last);
        i++;
      }
      blocks.push({ t: "pre", v: body.join("\n") });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      blocks.push({ t: "h", level: h[1].length as 1 | 2 | 3, c: parseInline(h[2]) });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const q: MdInline[][] = [];
      while (i < lines.length && QUOTE.test(lines[i]))
        q.push(parseInline(QUOTE.exec(lines[i++])![1]));
      blocks.push({ t: "quote", lines: q });
      continue;
    }
    if (UL.test(line)) {
      const items: MdInline[][] = [];
      while (i < lines.length && UL.test(lines[i]))
        items.push(parseInline(UL.exec(lines[i++])![1]));
      blocks.push({ t: "ul", items });
      continue;
    }
    if (OL.test(line)) {
      const start = Number(OL.exec(line)![1]);
      const items: MdInline[][] = [];
      while (i < lines.length && OL.test(lines[i]))
        items.push(parseInline(OL.exec(lines[i++])![2]));
      blocks.push({ t: "ol", items, start });
      continue;
    }
    const para: MdInline[][] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !QUOTE.test(lines[i]) &&
      !HEADING.test(lines[i]) &&
      !UL.test(lines[i]) &&
      !OL.test(lines[i])
    ) {
      para.push(parseInline(lines[i++]));
    }
    blocks.push({ t: "p", lines: para });
  }
  return blocks;
}

function renderInline(nodes: MdInline[]): ReactNode {
  return nodes.map((n, k) => {
    switch (n.t) {
      case "text":
        return <Fragment key={k}>{n.v}</Fragment>;
      case "code":
        return <code key={k}>{n.v}</code>;
      case "b":
        return <strong key={k}>{renderInline(n.c)}</strong>;
      case "i":
        return <em key={k}>{renderInline(n.c)}</em>;
      case "s":
        return <del key={k}>{renderInline(n.c)}</del>;
    }
  });
}

function renderLines(lines: MdInline[][]): ReactNode {
  return lines.map((l, k) => (
    <Fragment key={k}>
      {k > 0 && <br />}
      {renderInline(l)}
    </Fragment>
  ));
}

/** Renders event Markdown as safe React elements inside a `.md-content` wrapper. */
export function EventMarkdown({
  source,
  className,
}: {
  source: string | null | undefined;
  className?: string;
}) {
  const blocks = parseMarkdown(source);
  return (
    <div className={className ? `md-content ${className}` : "md-content"}>
      {blocks.map((b, k) => {
        switch (b.t) {
          case "p":
            return <p key={k}>{renderLines(b.lines)}</p>;
          case "h": {
            const Tag = (["h3", "h4", "h5"] as const)[b.level - 1];
            return (
              <Tag key={k} className={`md-h md-h${b.level}`}>
                {renderInline(b.c)}
              </Tag>
            );
          }
          case "pre":
            return (
              <pre key={k}>
                <code>{b.v}</code>
              </pre>
            );
          case "quote":
            return <blockquote key={k}>{renderLines(b.lines)}</blockquote>;
          case "ul":
            return (
              <ul key={k}>
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={k} start={b.start}>
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it)}</li>
                ))}
              </ol>
            );
        }
      })}
    </div>
  );
}
