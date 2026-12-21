import { afterEach, expect, it, vi } from "vitest";
import { entryBuildId, reportDeploymentEvent } from "@/lib/errors/deployment-diagnostics";

afterEach(() => vi.restoreAllMocks());
it("emits only allowlisted event, build entry and reason fields", () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  reportDeploymentEvent("recovery_blocked", "unsaved_input");
  expect(log).toHaveBeenCalledWith("[ChessManager deployment]", {
    event: "recovery_blocked",
    entry: entryBuildId,
    reason: "unsaved_input",
  });
  expect(entryBuildId).not.toContain("?");
  expect(entryBuildId).not.toContain("/");
});
