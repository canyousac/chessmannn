// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClubAvatar } from "@/components/clubs/ClubAvatar";

const svg = (id: string | null, name = "Club") =>
  render(<ClubAvatar clubId={id} name={name} />).container.innerHTML.replace(
    /id="[^"]*"|url\(#[^)]*\)|mask="[^"]*"/g,
    "",
  );

describe("ClubAvatar", () => {
  it("renders an svg with a label", () => {
    const { container, getByRole } = render(<ClubAvatar clubId="a1" name="Delhi Knights" />);
    expect(container.querySelector("svg")).not.toBeNull();
    expect(getByRole("img", { name: "Avatar for Delhi Knights" })).toBeTruthy();
  });
  it("is deterministic, id-seeded and rename-safe", () => {
    expect(svg("a1", "Old")).toBe(svg("a1", "New").replace("New", "Old"));
    expect(svg("a1")).not.toBe(svg("b2-different"));
  });
  it("falls back to an initial without an id", () => {
    const { container } = render(<ClubAvatar clubId={null} name="Chennai" />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.textContent).toBe("C");
  });
});

describe("ClubAvatar configuration", () => {
  it("always uses beam and the fixed five-colour palette", async () => {
    const cfg = await import("@/components/clubs/club-avatar-config");
    expect(cfg.CLUB_AVATAR_VARIANT).toBe("beam");
    expect(cfg.CLUB_AVATAR_COLORS).toEqual(["#2F6FEB", "#0F9D8A", "#F2B544", "#E5604D", "#1E2A44"]);
    const { container } = render(<ClubAvatar clubId="x" name="X" />);
    expect(container.querySelector("[data-variant='beam']")?.getAttribute("data-seed")).toBe("x");
    const fills = [...container.querySelectorAll("[fill]")].map((n) =>
      n.getAttribute("fill")?.toUpperCase(),
    );
    expect(fills.some((f) => cfg.CLUB_AVATAR_COLORS.includes(f ?? ""))).toBe(true);
  });
});

describe("club surfaces use the shared avatar", () => {
  it("is wired into lists, header, pickers and club links", async () => {
    const fs = await import("node:fs");
    for (const f of [
      "src/routes/_authenticated/clubs.index.tsx",
      "src/routes/_authenticated/clubs.$id.tsx",
      "src/components/clubs/mobile/MobileClubsList.tsx",
      "src/components/clubs/mobile/MobileClubDetail.tsx",
      "src/components/clubs/ClubLink.tsx",
      "src/components/clubs/PlayerPicker.tsx",
      "src/components/players/PlayerFormDialog.tsx",
      "src/routes/_authenticated/players.tsx",
      "src/components/tournaments/AddFromClubDialog.tsx",
    ]) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, f).toContain("<ClubAvatar");
      expect(src, f).not.toContain("boring-avatars");
    }
  });
});
