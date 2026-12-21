import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Typography regression test.
 *
 * Source of truth: Apple Human Interface Guidelines — Typography
 * https://developer.apple.com/design/human-interface-guidelines/typography
 *
 * The eleven canonical iOS text styles (Large size) must exist exactly once
 * each in src/styles.css with Apple's documented size / line height / weight.
 */

const css = readFileSync("src/styles.css", "utf8");

// [utility, font-size rem, line-height rem, weight]
const APPLE_STYLES: Array<[string, string, string, string]> = [
  ["type-large-title", "2.125rem", "2.5625rem", "400"],
  ["type-title-1", "1.75rem", "2.125rem", "400"],
  ["type-title-2", "1.375rem", "1.75rem", "400"],
  ["type-title-3", "1.25rem", "1.5625rem", "400"],
  ["type-headline", "1.0625rem", "1.375rem", "600"],
  ["type-body", "1.0625rem", "1.375rem", "400"],
  ["type-callout", "1rem", "1.3125rem", "400"],
  ["type-subheadline", "0.9375rem", "1.25rem", "400"],
  ["type-footnote", "0.8125rem", "1.125rem", "400"],
  ["type-caption-1", "0.75rem", "1rem", "400"],
  ["type-caption-2", "0.6875rem", "0.8125rem", "400"],
];

function blockFor(name: string): string {
  const marker = `@utility ${name} {`;
  const start = css.indexOf(marker);
  expect(start, `missing @utility ${name}`).toBeGreaterThan(-1);
  const end = css.indexOf("}", start);
  return css.slice(start + marker.length, end);
}

describe("Apple typography styles", () => {
  it.each(APPLE_STYLES)("%s matches Apple's specification", (name, size, leading, weight) => {
    const block = blockFor(name);
    expect(block).toMatch(new RegExp(`font-size:\\s*${size.replace(".", "\\.")};`));
    expect(block).toMatch(new RegExp(`line-height:\\s*${leading.replace(".", "\\.")};`));
    expect(block).toMatch(new RegExp(`font-weight:\\s*${weight};`));
  });

  it.each(APPLE_STYLES)("%s is defined exactly once", (name) => {
    const occurrences = css.split(`@utility ${name} {`).length - 1;
    expect(occurrences).toBe(1);
  });

  it("defines all eleven canonical Apple styles", () => {
    const defined = [...css.matchAll(/@utility (type-[a-z0-9-]+) \{/g)].map((m) => m[1]);
    for (const [name] of APPLE_STYLES) {
      expect(defined).toContain(name);
    }
  });
});
