import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(
  resolve(process.cwd(), "src/components/tournaments/mobile/MobileTournamentsList.tsx"),
  "utf8",
);

describe("mobile tournaments list", () => {
  it("shows events and standalone tournaments in one newest-first list", () => {
    expect(source).not.toContain('label="Events"');
    expect(source).not.toContain('label="Standalone tournaments"');
    expect(source).toContain("<MobileEventCard");
    expect(source).toContain("b.createdAt.localeCompare(a.createdAt)");
    expect(source).not.toContain("Event · Event");
  });

  it("keeps owner inside the compact filter control, not as a standalone row", () => {
    expect(source).toContain('label="Owner"');
    expect(source).toContain("showOwnership");
    expect(source).toContain("onOwnershipChange");
  });
});

describe("mobile new event dialog", () => {
  const routeSource = readFileSync(
    resolve(process.cwd(), "src/components/workspace/TournamentsPage.tsx"),
    "utf8",
  );
  const mobileBranch = routeSource.slice(
    routeSource.indexOf("if (isMobile)"),
    routeSource.indexOf("if (isMobile)") +
      routeSource.slice(routeSource.indexOf("if (isMobile)")).indexOf("return (\n    <div"),
  );

  it("opens the event form from the mobile header button", () => {
    expect(mobileBranch).toContain(
      "onNewEvent={canManage ? () => setOpenEventForm(true) : undefined}",
    );
  });

  it("passes the owner scope into the mobile list instead of a standalone row", () => {
    expect(mobileBranch).toContain("showOwnership={hasAssigned}");
    expect(mobileBranch).toContain("ownership={ownership}");
    expect(mobileBranch).toContain("onOwnershipChange={setOwnership}");
    expect(mobileBranch).not.toContain("{ownershipControl}");
  });

  it("mounts EventFormDialog inside the mobile branch", () => {
    expect(mobileBranch).toContain("<EventFormDialog");
    expect(mobileBranch).toContain("open={openEventForm}");
  });
});
