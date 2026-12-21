/**
 * Registration workspace header: mobile actions align right, and the
 * "Event · Name" line styles the target name brighter and makes it a link
 * (matching the tournaments-list reference).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const header = read("src/components/registration/workspace/RegistrationWorkspaceHeader.tsx");
const layout = read("src/routes/_authenticated/registrations.$formId.tsx");
const shell = read("src/components/registration/center/CenterShell.tsx");

describe("registration workspace header alignment", () => {
  it("right-aligns the actions row on mobile too", () => {
    expect(header).toContain("[&>div:last-child]:justify-end");
    expect(header).not.toContain("justify-start");
  });
});

describe("clickable target line", () => {
  it("renders the event/tournament name as a link in both layouts", () => {
    expect(layout).toContain('to="/events/$id"');
    expect(layout).toContain('to="/tournaments/$slug"');
    expect(layout).toMatch(/description=\{targetDescription\}/g);
  });

  it("styles the target name brighter than the muted label", () => {
    expect(layout).toContain("text-text-muted");
    expect(layout).toContain("text-text-primary hover:underline");
  });

  it("lets the shared title row accept a rich description", () => {
    expect(shell).toContain("description?: ReactNode");
  });
});
