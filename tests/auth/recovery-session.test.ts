// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthChangeEvent, Session, SupabaseClient } from "@supabase/supabase-js";
import { readRecoveryEvidence, trackRecoverySession } from "@/lib/auth/recovery-session";

let notify: ((event: AuthChangeEvent, session: Session | null) => void) | undefined;
const session = {
  access_token: `header.${btoa(JSON.stringify({ session_id: "recovery-session" }))}.signature`,
  user: { id: "recovery-user" },
} as Session;
beforeEach(() => {
  window.sessionStorage.clear();
  const client = {
    auth: {
      onAuthStateChange: vi.fn((callback) => {
        notify = callback;
      }),
    },
  };
  trackRecoverySession(client as unknown as SupabaseClient);
});
describe("early SDK recovery evidence", () => {
  it("captures PASSWORD_RECOVERY before page mount without storing tokens", () => {
    notify?.("PASSWORD_RECOVERY", session);
    expect(readRecoveryEvidence()?.sessionId).toBe("recovery-session");
    expect(readRecoveryEvidence()?.userId).toBe("recovery-user");
    expect(window.sessionStorage.getItem("chessmanager.password-recovery")).not.toContain(
      session.access_token,
    );
  });
  it("does not accept initial or ordinary signed-in sessions", () => {
    notify?.("INITIAL_SESSION", session);
    expect(readRecoveryEvidence()).toBeNull();
    notify?.("SIGNED_IN", session);
    expect(readRecoveryEvidence()).toBeNull();
  });
  it("keeps refresh evidence but clears it when another session signs in or out", () => {
    notify?.("PASSWORD_RECOVERY", session);
    notify?.("TOKEN_REFRESHED", session);
    expect(readRecoveryEvidence()).not.toBeNull();
    notify?.("SIGNED_IN", session);
    expect(readRecoveryEvidence()).toBeNull();
    notify?.("PASSWORD_RECOVERY", session);
    notify?.("SIGNED_OUT", null);
    expect(readRecoveryEvidence()).toBeNull();
  });
  it("rejects malformed stored evidence", () => {
    window.sessionStorage.setItem("chessmanager.password-recovery", "not-json");
    expect(readRecoveryEvidence()).toBeNull();
  });
});
