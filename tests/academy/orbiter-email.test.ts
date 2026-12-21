import { describe, expect, it, vi } from "vitest";
import { orbiterEmailIdempotencyKey, renderOrbiterEmail } from "@/services/academy/orbiter-email";
import { sendResendEmail } from "@/lib/email/resend.server";

const base = {
  email: "ravi@example.com",
  academyName: "Unpuzzle Club",
  loginUrl: "https://chessmanager.in/auth",
  eventNames: ["Summer Festival"],
  tournamentNames: ["Blitz Open"],
};

describe("orbiter emails", () => {
  it("new account email uses secure password setup and never emails a password", () => {
    const mail = renderOrbiterEmail({
      ...base,
      kind: "credentials",
      temporaryPassword: "Abcdefgh2345",
    });
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain("ravi@example.com");
      expect(body).not.toContain("Abcdefgh2345");
      expect(body).toContain("Summer Festival");
      expect(body).toContain("Blitz Open");
      expect(body).toContain("https://chessmanager.in/auth");
      expect(body).toContain("Forgot password");
    }
  });

  it("existing account email never contains a password", () => {
    const mail = renderOrbiterEmail({ ...base, kind: "access", temporaryPassword: "Abcdefgh2345" });
    expect(mail.html).not.toContain("Abcdefgh2345");
    expect(mail.text).not.toContain("Abcdefgh2345");
    expect(mail.text).not.toMatch(/temporary password/i);
    expect(mail.text).toContain("Blitz Open");
  });

  it("new-account invitations need no password payload", () => {
    expect(renderOrbiterEmail({ ...base, kind: "credentials" }).text).toContain("Forgot password");
  });

  it("corrected contact notification does not imply account transfer", () => {
    const mail = renderOrbiterEmail({ ...base, kind: "corrected", contactOnly: true });
    expect(mail.text).toContain("contact address only");
    expect(mail.text).toContain("verified email-change process");
    expect(mail.text).not.toContain("Temporary password:");
  });

  it("escapes names into HTML", () => {
    const mail = renderOrbiterEmail({ ...base, kind: "access", tournamentNames: ["<b>x</b>"] });
    expect(mail.html).not.toContain("<b>x</b>");
  });

  it("idempotency key is stable across retries and order, and differs per variant", () => {
    const a = orbiterEmailIdempotencyKey("u1", "credentials", [
      { eventId: "e1" },
      { tournamentId: "t1" },
    ]);
    const b = orbiterEmailIdempotencyKey("u1", "credentials", [
      { tournamentId: "t1" },
      { eventId: "e1" },
    ]);
    expect(a).toBe(b);
    expect(
      orbiterEmailIdempotencyKey("u1", "access", [{ eventId: "e1" }, { tournamentId: "t1" }]),
    ).not.toBe(a);
  });
});

describe("resend transport", () => {
  const msg = { to: "a@b.co", subject: "s", html: "h", text: "t", idempotencyKey: "k1" };
  const env = { RESEND_API_KEY: "re_x", RESEND_FROM_EMAIL: "CM <n@x.co>" };

  it("reports not_configured without a key and never calls the provider", async () => {
    const fetch = vi.fn();
    expect((await sendResendEmail(msg, { fetch, env: {} })).status).toBe("not_configured");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("accepted only when the provider returns a message id; sends idempotency key", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "m1" }), { status: 200 }));
    expect(await sendResendEmail(msg, { fetch, env })).toEqual({
      status: "accepted",
      messageId: "m1",
    });
    const init = fetch.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("k1");
  });

  it("reports failure on provider rejection and network errors", async () => {
    const rejected = vi.fn(
      async () => new Response(JSON.stringify({ message: "bad" }), { status: 403 }),
    );
    expect((await sendResendEmail(msg, { fetch: rejected, env })).status).toBe("failed");
    const down = vi.fn(async () => {
      throw new Error("net");
    });
    expect((await sendResendEmail(msg, { fetch: down, env })).status).toBe("failed");
    const noId = vi.fn(async () => new Response("{}", { status: 200 }));
    expect((await sendResendEmail(msg, { fetch: noId, env })).status).toBe("failed");
  });
});

import { newlyGrantedTargets } from "@/services/academy/orbiter-email";

describe("new assignment notice for an existing Arbiter", () => {
  it("announces only a newly granted standalone tournament", () => {
    expect(
      newlyGrantedTargets(
        [{ tournamentId: "t1" }],
        [{ tournamentId: "t1" }, { tournamentId: "t2" }],
      ),
    ).toEqual([{ tournamentId: "t2" }]);
  });
  it("sends nothing when the save grants no new access", () => {
    expect(
      newlyGrantedTargets(
        [{ tournamentId: "t1" }, { eventId: "e1" }],
        [{ eventId: "e1" }, { tournamentId: "t1" }],
      ),
    ).toEqual([]);
  });
  it("lists several new targets once, without duplicates", () => {
    expect(
      newlyGrantedTargets(
        [],
        [{ tournamentId: "t2" }, { tournamentId: "t3" }, { tournamentId: "t2" }, { eventId: "e9" }],
      ),
    ).toEqual([{ tournamentId: "t2" }, { tournamentId: "t3" }, { eventId: "e9" }]);
  });
  it("a tournament grant does not count as its parent event", () => {
    expect(newlyGrantedTargets([{ tournamentId: "t1" }], [{ eventId: "e1" }])).toEqual([
      { eventId: "e1" },
    ]);
  });
  it("added notice names the tournament, links to sign in, and never carries a password", () => {
    const mail = renderOrbiterEmail({
      ...base,
      kind: "added",
      eventNames: [],
      tournamentNames: ["Rapid Cup"],
      temporaryPassword: "Abcdefgh2345",
    });
    expect(mail.subject).toMatch(/New Arbiter access/);
    expect(mail.text).toContain("Rapid Cup");
    expect(mail.text).toMatch(/additional/);
    expect(mail.text).toContain("https://chessmanager.in/auth");
    expect(mail.text).not.toContain("Abcdefgh2345");
    expect(mail.text).not.toMatch(/temporary password/i);
  });
});
