import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendCurrentOrbiterNotice } from "@/services/academy/orbiter-notifications.server";

const mocks = vi.hoisted(() => ({
  deliver: vi.fn(),
  finish: vi.fn(),
  auth: vi.fn(),
  link: vi.fn(),
  update: vi.fn(),
  audit: { data: [] as unknown[], error: null as unknown },
  others: { data: [] as unknown[], error: null as unknown },
}));
vi.mock("@/services/academy/orbiter-email.server", () => ({ deliverOrbiterEmail: mocks.deliver }));
vi.mock("@/integrations/supabase/client.server", () => ({
  getSupabaseAdmin: () => ({
    rpc: mocks.finish,
    auth: {
      admin: { getUserById: mocks.auth, generateLink: mocks.link, updateUserById: mocks.update },
    },
    from(table: string) {
      const result = table === "academy_audit_log" ? mocks.audit : mocks.others;
      const b = {
        select: () => b,
        eq: () => b,
        neq: () => b,
        limit: () => b,
        then: (resolve: (value: typeof result) => void) => resolve(result),
      };
      return b;
    },
  }),
}));

function client(role = "orbiter", status = "active") {
  const rpc = vi.fn(async (_name: string, _params: unknown) => ({
    data: {
      allowed: true,
      attemptId: "attempt-1",
      email: "corrected@example.com",
      displayName: "Ravi",
    },
    error: null,
  }));
  const tables: string[] = [];
  const supabase = {
    rpc,
    from(table: string) {
      tables.push(table);
      const result =
        table === "academy_arbiter_records"
          ? { data: null, error: { code: "PGRST205" } }
          : table === "organization_members"
            ? { data: { role, status, must_change_password: true }, error: null }
            : {
                data: [
                  { event_id: "event-1", tournament_id: null, status: "active", expires_at: null },
                  {
                    event_id: null,
                    tournament_id: "revoked-1",
                    status: "revoked",
                    expires_at: null,
                  },
                  {
                    event_id: null,
                    tournament_id: "expired-1",
                    status: "active",
                    expires_at: "2020-01-01",
                  },
                ],
                error: null,
              };
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => result,
        then: (resolve: (value: typeof result) => void) => resolve(result),
      };
      return builder;
    },
  } as unknown as SupabaseClient;
  return { supabase, rpc, tables };
}
const membership = { academyId: "academy-1", academyName: "Chess Club" };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.audit = { data: [], error: null };
  mocks.others = { data: [], error: null };
  mocks.auth.mockResolvedValue({
    data: {
      user: {
        email: "old@example.com",
        last_sign_in_at: "2026-01-01T00:00:00Z",
        identities: [{ provider: "email" }],
      },
    },
    error: null,
  });
  mocks.update.mockImplementation(async (id: string, attrs: { email: string }) => ({
    data: { user: { id, email: attrs.email } },
    error: null,
  }));
  mocks.link.mockResolvedValue({
    data: { properties: { action_link: "https://auth.example/verify?t=1" } },
    error: null,
  });
  mocks.finish.mockResolvedValue({ error: null });
  mocks.deliver.mockResolvedValue({
    status: "accepted",
    kind: "corrected",
    messageId: "message-1",
  });
});
describe("current arbiter notifications", () => {
  it("sends only to corrected contact, with verified ownership notice and current live grants", async () => {
    const { supabase } = client();
    await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
    expect(mocks.deliver).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "corrected@example.com",
        contactOnly: true,
        temporaryPassword: null,
        targets: [{ eventId: "event-1", tournamentId: null }],
        idempotencyKey: "orbiter-notice:attempt-1",
      }),
    );
    expect(mocks.finish).toHaveBeenCalledWith(
      "academy_finish_orbiter_email",
      expect.objectContaining({ _status: "accepted", _message_id: "message-1" }),
    );
  });
  it("records email failure without changing access or accounts", async () => {
    mocks.deliver.mockResolvedValue({ status: "failed", kind: "access", error: "offline" });
    const { supabase, rpc, tables } = client();
    expect((await sendCurrentOrbiterNotice(supabase, membership, "user-1")).status).toBe("failed");
    expect(rpc.mock.calls.map((call) => call[0])).toEqual(["academy_begin_orbiter_email"]);
    expect(tables).toEqual([
      "academy_arbiter_records",
      "organization_members",
      "orbiter_tournament_access",
    ]);
    expect(mocks.finish).toHaveBeenCalledWith(
      "academy_finish_orbiter_email",
      expect.objectContaining({ _status: "failed" }),
    );
  });
  it("rejects non-arbiter and removed targets before reserving or sending", async () => {
    for (const [role, status] of [
      ["admin", "active"],
      ["orbiter", "removed"],
    ]) {
      const { supabase, rpc } = client(role, status);
      await expect(sendCurrentOrbiterNotice(supabase, membership, "user-1")).rejects.toThrow(
        /not active/,
      );
      expect(rpc).not.toHaveBeenCalled();
    }
    expect(mocks.deliver).not.toHaveBeenCalled();
  });

  it("pending setup: sends a fresh setup link only to the corrected address", async () => {
    mocks.auth.mockResolvedValue({
      data: {
        user: {
          email: "old@example.com",
          last_sign_in_at: null,
          identities: [{ provider: "email" }],
        },
      },
      error: null,
    });
    const { supabase } = client();
    const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
    expect(out.setupStatus).toBe("pending");
    expect(mocks.link).toHaveBeenCalledWith(
      expect.objectContaining({ type: "recovery", email: "corrected@example.com" }),
    );
    const call = mocks.deliver.mock.calls[0][0];
    expect(call).toMatchObject({
      kind: "setup",
      email: "corrected@example.com",
      signInEmail: "corrected@example.com",
      setupUrl: "https://auth.example/verify?t=1",
      temporaryPassword: null,
    });
    expect(mocks.update).toHaveBeenCalledWith("user-1", {
      email: "corrected@example.com",
      email_confirm: true,
    });
    expect(out.signInEmailUpdated).toBe(true);
  });
  it("pending setup: link failure is recorded as failed and nothing is sent", async () => {
    mocks.auth.mockResolvedValue({
      data: { user: { email: "old@example.com", last_sign_in_at: null, identities: [] } },
      error: null,
    });
    mocks.link.mockResolvedValue({ data: null, error: { message: "rate limited" } });
    const { supabase } = client();
    const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
    expect(out.status).toBe("failed");
    expect(mocks.deliver).not.toHaveBeenCalled();
    expect(mocks.finish).toHaveBeenCalledWith(
      "academy_finish_orbiter_email",
      expect.objectContaining({ _status: "failed" }),
    );
  });
  it("completed setup: correction never sends a setup link", async () => {
    mocks.audit = { data: [{ id: "a" }], error: null };
    const { supabase } = client();
    const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
    expect(out.setupStatus).toBe("complete");
    expect(mocks.link).not.toHaveBeenCalled();
    expect(mocks.deliver.mock.calls[0][0].kind).toBe("corrected");
  });
  it("unknown setup (unreadable audit): no setup link, status reported", async () => {
    mocks.auth.mockResolvedValue({
      data: { user: { email: "old@example.com", last_sign_in_at: null, identities: [] } },
      error: null,
    });
    mocks.audit = { data: [], error: { code: "42501" } };
    const { supabase } = client();
    const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
    expect(out.setupStatus).toBe("unknown");
    expect(mocks.link).not.toHaveBeenCalled();
    expect(mocks.deliver.mock.calls[0][0]).toMatchObject({
      kind: "corrected",
      needsPasswordSetup: false,
    });
  });
  it("duplicate send blocked by the reservation guard sends nothing", async () => {
    const { supabase, rpc } = client();
    rpc.mockResolvedValueOnce({
      data: { allowed: false, error: "Recently sent" },
      error: null,
    } as never);
    const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
    expect(out.status).toBe("failed");
    expect(mocks.deliver).not.toHaveBeenCalled();
    expect(mocks.link).not.toHaveBeenCalled();
  });

  describe("setup link binding and replacement", () => {
    const neverUsed = {
      data: { user: { email: "old@example.com", last_sign_in_at: null, identities: [] } },
      error: null,
    };
    it("updates the SAME Auth user (by ID) and binds the link to the corrected email", async () => {
      mocks.auth.mockResolvedValue(neverUsed);
      const { supabase } = client();
      await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      expect(mocks.auth).toHaveBeenCalledWith("user-1");
      expect(mocks.update.mock.calls[0][0]).toBe("user-1");
      expect(mocks.link.mock.calls[0][0]).toEqual({
        type: "recovery",
        email: "corrected@example.com",
        options: { redirectTo: "https://chessmanager.in/reset-password" },
      });
      expect(JSON.stringify(mocks.link.mock.calls)).not.toContain("old@example.com");
      expect(mocks.update.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.link.mock.invocationCallOrder[0],
      );
    });
    it("rejects an address already used by another account: nothing sent", async () => {
      mocks.auth.mockResolvedValue(neverUsed);
      mocks.update.mockResolvedValue({
        data: { user: null },
        error: { message: "A user with this email address has already been registered" },
      });
      const { supabase } = client();
      const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      expect(out).toMatchObject({ status: "failed", signInEmailUpdated: false });
      expect(out.error).toMatch(/another account/);
      expect(mocks.link).not.toHaveBeenCalled();
      expect(mocks.deliver).not.toHaveBeenCalled();
      expect(mocks.finish).toHaveBeenCalledWith(
        "academy_finish_orbiter_email",
        expect.objectContaining({ _status: "failed" }),
      );
    });
    it("failed Auth update: no misleading setup email", async () => {
      mocks.auth.mockResolvedValue(neverUsed);
      mocks.update.mockResolvedValue({ data: { user: null }, error: { message: "network" } });
      const { supabase } = client();
      const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      expect(out).toMatchObject({ status: "failed", signInEmailUpdated: false });
      expect(mocks.deliver).not.toHaveBeenCalled();
    });
    it("Auth update returning a different user or email is treated as failure", async () => {
      mocks.auth.mockResolvedValue(neverUsed);
      mocks.update.mockResolvedValue({
        data: { user: { id: "someone-else", email: "corrected@example.com" } },
        error: null,
      });
      const { supabase } = client();
      const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      expect(out.status).toBe("failed");
      expect(mocks.link).not.toHaveBeenCalled();
    });
    it("partial failure: email updated but link failed is reported, nothing sent", async () => {
      mocks.auth.mockResolvedValue(neverUsed);
      mocks.link.mockResolvedValue({ data: null, error: { message: "x" } });
      const { supabase } = client();
      const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      expect(out).toMatchObject({ status: "failed", signInEmailUpdated: true });
      expect(out.error).toContain("corrected@example.com");
      expect(mocks.deliver).not.toHaveBeenCalled();
    });
    it("established and unknown accounts never get their sign-in email changed", async () => {
      const { supabase } = client();
      await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      mocks.audit = { data: [{ id: "a" }], error: null };
      await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.link).not.toHaveBeenCalled();
    });
    it("a replacement link gets a new provider key so the newer link is delivered", async () => {
      mocks.auth.mockResolvedValue(neverUsed);
      const { supabase } = client();
      await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      mocks.link.mockResolvedValue({
        data: { properties: { action_link: "https://auth.example/verify?t=2" } },
        error: null,
      });
      await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      const [a, b] = mocks.deliver.mock.calls.map((c) => c[0].idempotencyKey as string);
      expect(a.startsWith("orbiter-setup:attempt-1:")).toBe(true);
      expect(a).not.toBe(b);
    });
    it("never sends a setup link when the contact equals the sign-in email", async () => {
      mocks.auth.mockResolvedValue({
        data: { user: { email: "corrected@example.com", last_sign_in_at: null, identities: [] } },
        error: null,
      });
      const { supabase } = client();
      await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      expect(mocks.link).not.toHaveBeenCalled();
      expect(mocks.deliver.mock.calls[0][0].kind).toBe("corrected");
    });
    it("fails without sending when the Auth account cannot be read", async () => {
      mocks.auth.mockResolvedValue({ data: { user: null }, error: { message: "x" } });
      const { supabase } = client();
      const out = await sendCurrentOrbiterNotice(supabase, membership, "user-1", "corrected");
      expect(out.status).toBe("failed");
      expect(mocks.link).not.toHaveBeenCalled();
      expect(mocks.deliver).not.toHaveBeenCalled();
    });
  });
});
