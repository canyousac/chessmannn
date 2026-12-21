import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("src/routes/reset-password.tsx", "utf8");
const fns = readFileSync("src/services/academy/academy.functions.ts", "utf8");

describe("password-setup completion wiring", () => {
  it("clears the requirement only after Auth accepts the new password, before sign-out", () => {
    const update = page.indexOf("supabase.auth.updateUser({ password })");
    const complete = page.indexOf("await completeRecoveryPasswordSetup()");
    const signOut = page.indexOf('signOut({ scope: "local" })');
    expect(update).toBeGreaterThan(0);
    expect(complete).toBeGreaterThan(update);
    expect(signOut).toBeGreaterThan(complete);
  });
  it("uses the existing self-only RPC behind a recovery-session gate", () => {
    const body = fns.slice(fns.indexOf("export const completeRecoveryPasswordSetup"));
    expect(body).toContain("requireSupabaseAuth");
    expect(body).toContain("isRecoveryAccessToken(token)");
    expect(body).toContain('"academy_complete_password_change"');
    expect(body).not.toContain("client.server");
  });
});
