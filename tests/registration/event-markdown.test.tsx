import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EventMarkdown, parseMarkdown } from "@/lib/markdown/eventMarkdown";
import { applyFormat } from "@/lib/markdown/applyFormat";

const html = (s: string) => renderToStaticMarkup(<EventMarkdown source={s} />);

describe("event markdown", () => {
  it("renders every supported syntax", () => {
    expect(html("**b**")).toContain("<strong>b</strong>");
    expect(html("*Event highlights*")).toContain("<strong>Event highlights</strong>");
    expect(html("_Rapid Chess_")).toContain("<em>Rapid Chess</em>");
    expect(html("~~s~~")).toContain("<del>s</del>");
    expect(html("`c`")).toContain("<code>c</code>");
    expect(html("```\nx\n```")).toContain("<pre><code>x</code></pre>");
    expect(html("> q")).toContain("<blockquote>q</blockquote>");
    expect(html("- a\n* b")).toContain("<ul><li>a</li><li>b</li></ul>");
    expect(html("1. a\n2. b")).toContain('<ol start="1"><li>a</li><li>b</li></ol>');
    expect(html("# H1")).toContain('<h3 class="md-h md-h1">H1</h3>');
    expect(html("## H2")).toContain("md-h2");
    expect(html("### H3")).toContain("md-h3");
  });

  it("single and double asterisks are both bold; nested and adjacent work", () => {
    expect(html("*x*")).toBe('<div class="md-content"><p><strong>x</strong></p></div>');
    expect(html("**x**")).toBe('<div class="md-content"><p><strong>x</strong></p></div>');
    expect(html("*bold _it_*")).toContain("<strong>bold <em>it</em></strong>");
    expect(html("*a*_b_~~c~~")).toContain("<strong>a</strong><em>b</em><del>c</del>");
  });

  it("leaves malformed markers literal", () => {
    expect(html("*open only")).toContain("*open only");
    expect(html("~~unclosed")).toContain("~~unclosed");
    expect(html("_ spaced _")).toContain("_ spaced _");
  });

  it("renders the reported description without visible markers", () => {
    const src = [
      "Heloooo 35",
      "# Summer Chess Championship 2026",
      "",
      "Join us for **two days** of *competitive* chess.",
      "",
      "## Schedule",
      "1. Registration",
      "2. Round 1",
      "",
      "- Bring ID",
      "* No phones",
      "",
      "> Fair play matters",
      "",
      "~~Old venue~~ `Hall B`",
    ].join("\n");
    const out = html(src);
    expect(out).toContain("<p>Heloooo 35</p>");
    expect(out.replace(/<[^>]+>/g, "")).not.toMatch(/\*\*|~~|^#|`/m);
    expect(out).toContain("<ol");
    expect(out).toContain("<ul>");
    expect(out).toContain("<blockquote>");
  });

  it("keeps escaped and unmatched markers literal", () => {
    expect(html("\\*not bold\\*")).toContain("*not bold*");
    expect(html("2 * 3 = 6")).toContain("2 * 3 = 6");
    expect(html("snake_case_name")).not.toContain("<em>");
  });

  it("keeps plain text paragraphs and line breaks", () => {
    expect(parseMarkdown("a\nb\n\nc")).toHaveLength(2);
    expect(html("a\nb")).toContain("a<br/>b");
  });

  it("escapes HTML instead of injecting it", () => {
    const out = html('<script>alert(1)</script><img src=x onerror="x">');
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
  });

  it("toolbar uses the standard markers", () => {
    expect(applyFormat("hi", 0, 2, "bold")).toEqual({ value: "**hi**", selStart: 2, selEnd: 4 });
    expect(applyFormat("", 0, 0, "strike")).toEqual({ value: "~~~~", selStart: 2, selEnd: 2 });
    expect(applyFormat("", 0, 0, "italic").value).toBe("__");
    expect(applyFormat("a\nb", 0, 3, "ol").value).toBe("1. a\n2. b");
  });
});

import { docToMarkdown, markdownToDoc } from "@/lib/markdown/editorDoc";

describe("live editor round trip", () => {
  const rt = (s: string) => docToMarkdown(markdownToDoc(s));
  it("normalizes bold and keeps structure", () => {
    expect(rt("*Event highlights*")).toBe("**Event highlights**");
    expect(rt("**a** _b_ ~~c~~ `d`")).toBe("**a** _b_ ~~c~~ `d`");
    expect(rt("# H\n\n- x\n- y\n\n1. a\n2. b\n\n> q\n\n```\ncode\n```")).toBe(
      "# H\n\n- x\n- y\n\n1. a\n2. b\n\n> q\n\n```\ncode\n```",
    );
    expect(rt("*bold _it_*")).toBe("**bold _it_**");
  });
  it("keeps plain text and literal markers identical when rendered", () => {
    const src = "Line one\nline two\n\n2 * 3 snake_case";
    expect(html(rt(src))).toBe(html(src));
  });
});
