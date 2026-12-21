/**
 * Converts between stored event Markdown and the live editor document (Tiptap
 * JSON), reusing the same parser as the public page so both sides share one
 * convention (single/double asterisk = bold, underscore = italic).
 */
import { parseMarkdown, type MdInline } from "./eventMarkdown";

export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: { type: string }[];
}

type Mark = "bold" | "italic" | "strike" | "code";
const MARK_FOR: Record<"b" | "i" | "s", Mark> = { b: "bold", i: "italic", s: "strike" };

function inlineToNodes(nodes: MdInline[], marks: Mark[] = []): DocNode[] {
  const out: DocNode[] = [];
  for (const n of nodes) {
    if (n.t === "text" || n.t === "code") {
      const m = n.t === "code" ? [...marks, "code" as const] : marks;
      if (n.v)
        out.push({
          type: "text",
          text: n.v,
          ...(m.length ? { marks: m.map((type) => ({ type })) } : {}),
        });
    } else {
      out.push(...inlineToNodes(n.c, [...marks, MARK_FOR[n.t]]));
    }
  }
  return out;
}

function linesToNodes(lines: MdInline[][]): DocNode[] {
  const out: DocNode[] = [];
  lines.forEach((l, i) => {
    if (i > 0) out.push({ type: "hardBreak" });
    out.push(...inlineToNodes(l));
  });
  return out;
}

const para = (content: DocNode[]): DocNode => ({
  type: "paragraph",
  ...(content.length ? { content } : {}),
});

export function markdownToDoc(source: string | null | undefined): DocNode {
  const content: DocNode[] = parseMarkdown(source).map((b) => {
    switch (b.t) {
      case "p":
        return para(linesToNodes(b.lines));
      case "h":
        return { type: "heading", attrs: { level: b.level }, content: inlineToNodes(b.c) };
      case "pre":
        return { type: "codeBlock", ...(b.v ? { content: [{ type: "text", text: b.v }] } : {}) };
      case "quote":
        return { type: "blockquote", content: [para(linesToNodes(b.lines))] };
      case "ul":
      case "ol":
        return {
          type: b.t === "ul" ? "bulletList" : "orderedList",
          ...(b.t === "ol" ? { attrs: { start: b.start ?? 1 } } : {}),
          content: b.items.map((it) => ({ type: "listItem", content: [para(inlineToNodes(it))] })),
        };
    }
  });
  return { type: "doc", content: content.length ? content : [para([])] };
}

/* ---------------- serialize ---------------- */

const ORDER: Mark[] = ["bold", "italic", "strike", "code"];
const DELIM: Record<Mark, string> = { bold: "**", italic: "_", strike: "~~", code: "`" };
const escapeText = (s: string) => s.replace(/([\\*_~`])/g, "\\$1");

function serializeInline(nodes: DocNode[] = []): string {
  let out = "";
  const stack: Mark[] = [];
  const closeTo = (depth: number) => {
    const trailing = /\s*$/.exec(out)![0];
    out = out.slice(0, out.length - trailing.length);
    while (stack.length > depth) out += DELIM[stack.pop()!];
    out += trailing;
  };
  for (const n of nodes) {
    if (n.type === "hardBreak") {
      closeTo(0);
      out += "\n";
      continue;
    }
    if (n.type !== "text" || !n.text) continue;
    const marks = ORDER.filter((m) => n.marks?.some((x) => x.type === m));
    let keep = 0;
    while (keep < stack.length && marks.includes(stack[keep]) && stack[keep] !== "code") keep++;
    if (stack.length > keep) closeTo(keep);
    let text = n.text;
    const toOpen = marks.filter((m) => !stack.includes(m));
    if (toOpen.length) {
      const leading = /^\s*/.exec(text)![0];
      out += leading;
      text = text.slice(leading.length);
      for (const m of toOpen) {
        out += DELIM[m];
        stack.push(m);
      }
    }
    out += stack.includes("code") ? text : escapeText(text);
  }
  closeTo(0);
  return out;
}

function serializeBlock(n: DocNode): string {
  const c = n.content ?? [];
  switch (n.type) {
    case "heading":
      return `${"#".repeat(Number(n.attrs?.level ?? 1))} ${serializeInline(c)}`;
    case "codeBlock":
      return "```\n" + c.map((t) => t.text ?? "").join("") + "\n```";
    case "blockquote":
      return c
        .map(serializeBlock)
        .join("\n")
        .split("\n")
        .map((l) => `> ${l}`)
        .join("\n");
    case "bulletList":
    case "orderedList": {
      const start = Number(n.attrs?.start ?? 1);
      return c
        .map((li, i) => {
          const body = (li.content ?? []).map((p) => serializeInline(p.content)).join(" ");
          return `${n.type === "bulletList" ? "-" : `${start + i}.`} ${body}`;
        })
        .join("\n");
    }
    default:
      return serializeInline(c);
  }
}

export function docToMarkdown(doc: DocNode): string {
  return (doc.content ?? [])
    .map(serializeBlock)
    .filter((s) => s.trim() !== "")
    .join("\n\n");
}
