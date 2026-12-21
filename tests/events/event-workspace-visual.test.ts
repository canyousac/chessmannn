import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

describe("event workspace visual language", () => {
  const event = read("src/routes/_authenticated/events.$id.tsx");
  const players = read("src/components/events/EventPlayerWorkspace.tsx");
  const share = read("src/components/tournaments/SharePublicPageButton.tsx");

  it("uses public-results-style pill tabs and spacious table rows", () => {
    expect(event).toContain("<CenterTabBar");
    expect(read("src/components/registration/center/CenterShell.tsx")).toContain(
      "data-[state=active]:bg-foreground",
    );
    expect(event).toContain("rounded-[24px]");
    expect(event).toContain("h-[76px]");
  });

  it("provides a dedicated compact tournament layout on mobile", () => {
    expect(event).toContain("divide-y divide-hairline sm:hidden");
    expect(event).toContain("<MapPin");
    expect(event).toContain("<CalendarDays");
  });

  it("carries the same visual rhythm into Players", () => {
    expect(players).toContain("text-2xl font-medium tracking-normal");
    expect(players).toContain("rounded-full bg-foreground");
  });

  it("blurs offline and missing share panels without changing ShareCard", () => {
    expect(share).toContain("backdrop-blur-2xl");
    expect(share).toContain("border-border/60");
    expect(share).toContain("<ShareCard");
  });
});
