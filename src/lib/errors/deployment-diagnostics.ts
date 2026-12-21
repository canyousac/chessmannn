/** Only allowlisted fields: never send URLs, error text, sessions or user data. */
export type DeploymentEvent =
  | "asset_failure"
  | "recovery_reload"
  | "recovery_blocked"
  | "recovery_entry_loaded"
  | "route_failure";

export const entryBuildId = import.meta.url.split("?")[0].split("/").pop() ?? "unknown";

export function reportDeploymentEvent(
  event: DeploymentEvent,
  reason?: "already_attempted" | "storage_unavailable" | "unsaved_input" | "offline",
) {
  console.info("[ChessManager deployment]", {
    event,
    entry: entryBuildId,
    ...(reason ? { reason } : {}),
  });
}
