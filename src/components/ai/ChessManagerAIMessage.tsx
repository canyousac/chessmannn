import { Copy } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { stripMarkdownTables } from "@/lib/ai/blocks";

import { ChessManagerAIBlocks } from "./ChessManagerAIBlocks";
import { SquareAiLogo } from "./SquareAiLogo";
import { cn } from "@/lib/utils";

import type { ChessManagerAIMessage as Message } from "./types";

/** Assistant identity: the Square AI mark. */
export function ChessManagerAIAvatar({ className }: { className?: string }) {
  return <SquareAiLogo round className={cn("sa-avatar size-8", className)} />;
}

/** **bold** only; rendered as React nodes (never HTML). */
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
        <b key={i}>{part.slice(2, -2)}</b>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );
}

/** Tiny markdown: paragraphs, "- " lists, "1. " lists, **bold**. */
function renderMarkdown(text: string): ReactNode[] {
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((block, i) => {
      const lines = block.split("\n").filter((l) => l.trim().length > 0);
      if (lines.length >= 2 && lines.every((l) => /^\s*\|.*\|\s*$/.test(l))) {
        const cells = (l: string) =>
          l
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim());
        const rows = lines.filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l)).map(cells);
        const [head, ...body] = rows;
        return (
          <table key={i} className="sa-table">
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j}>{inline(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k}>
                  {r.map((c, j) => (
                    <td key={j}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        );
      }
      if (lines.length && lines.every((l) => /^\s*[-*] /.test(l))) {
        return (
          <ul key={i}>
            {lines.map((l, j) => (
              <li key={j}>{inline(l.replace(/^\s*[-*] /, ""))}</li>
            ))}
          </ul>
        );
      }
      if (lines.length && lines.every((l) => /^\s*\d+[.)] /.test(l))) {
        return (
          <ol key={i}>
            {lines.map((l, j) => (
              <li key={j}>{inline(l.replace(/^\s*\d+[.)] /, ""))}</li>
            ))}
          </ol>
        );
      }
      return (
        <p key={i}>
          {lines.map((l, j) => (
            <Fragment key={j}>
              {j > 0 && <br />}
              {inline(l)}
            </Fragment>
          ))}
        </p>
      );
    });
}

export function ChessManagerAIMessage({
  message,
  onCopy,
}: {
  message: Message;
  onCopy?: (text: string) => void;
}) {
  const isUser = message.role === "user";
  return (
    <li className={cn("sa-msg", isUser && "is-user")}>
      {!isUser && <ChessManagerAIAvatar />}
      <div className="sa-bub">
        <span className="sr-only">{isUser ? "You said:" : "Square AI said:"}</span>
        {isUser
          ? message.content
          : renderMarkdown(
              message.blocks?.length ? stripMarkdownTables(message.content) : message.content,
            )}
        {!isUser && message.blocks?.length ? (
          <ChessManagerAIBlocks blocks={message.blocks} />
        ) : null}
        {!isUser && onCopy && (
          <div className="sa-copy">
            <button type="button" onClick={() => onCopy(message.content)}>
              <Copy className="size-3.5" aria-hidden="true" />
              Copy
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
