import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { playerTournamentPath } from "@/lib/online/player-link";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const route = read("src/routes/_authenticated/tournaments_.$slug.play.tsx");
const gate =
  read("src/routes/_authenticated/route.tsx") + read("src/components/workspace/WorkspaceShell.tsx");
const organizer =
  read("src/routes/_authenticated/tournaments.$slug.tsx") +
  read("src/components/workspace/TournamentDashboard.tsx");
const button = read("src/components/online/SharePlayerLinkButton.tsx");

describe("Player share link", () => {
  it("uses a stable slug-based path", () => {
    expect(playerTournamentPath("spring-open")).toBe("/tournaments/spring-open/play");
    expect(playerTournamentPath("a b")).toBe("/tournaments/a%20b/play");
  });

  it("player route loads the tournament server-side by slug only", () => {
    expect(route).toContain('createFileRoute("/_authenticated/tournaments_/$slug/play")');
    expect(route).toContain("getT({ data: { slug } })");
    expect(route).not.toMatch(/useSearch|externalId|gameId|access_token/);
  });

  it("unauthenticated users go to sign-in and return to the link", () => {
    expect(gate).toContain('redirect({ to: "/auth", search: { redirect: location.href } })');
  });

  it("authenticated player gets the existing lobby (connect / authorize / join / waiting states)", () => {
    expect(route).toContain("<OnlineTournamentLobby tournamentId={tournament.id} slug={slug} />");
  });

  it("exposes no organizer controls or private data", () => {
    expect(route).not.toMatch(/Provisioning|ParticipantAccess|OnlineReadiness|canManage|academy/i);
  });

  it("offline tournaments do not enter the online flow", () => {
    expect(route).toContain('tournament.mode !== "online"');
  });

  it("missing slug keeps the existing not-found message", () => {
    expect(route).toContain("We couldn&apos;t find this tournament.");
  });

  it("organizer sees Share player link, separate from Share public page", () => {
    expect(organizer).toContain("{canManage ? <SharePlayerLinkButton slug={slug} /> : null}");
    expect(organizer).toContain("SharePublicPageButton");
    expect(button).toContain("Share player link");
    expect(button).toContain('toast.success("Player link copied")');
  });
});
