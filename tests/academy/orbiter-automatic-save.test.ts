import { describe, expect, it, vi } from "vitest";
import { saveOrbiterDetailsWithExistingAccount } from "@/services/academy/orbiter-details";

const input = {
  userId: "22222222-2222-4222-8222-222222222222",
  email: "Coach@Example.com",
  displayName: "Coach",
};
const conflict = { conflict: "existing_account" as const, email: "coach@example.com" };

describe("single-action Arbiter Save", () => {
  it("links the normalized existing account immediately after saving, without another action", async () => {
    const save = vi.fn(async () => conflict);
    const link = vi.fn(async () => ({ ok: true, message: "Access saved" }));
    expect(await saveOrbiterDetailsWithExistingAccount(input, save, link)).toEqual({
      message: "Access saved",
      emailDelivery: undefined,
    });
    expect(save).toHaveBeenCalledExactlyOnceWith(input);
    expect(link).toHaveBeenCalledExactlyOnceWith({
      userId: input.userId,
      email: "coach@example.com",
    });
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(link.mock.invocationCallOrder[0] ?? 0);
  });

  it("saves a brand-new email without linking any account", async () => {
    const link = vi.fn();
    await saveOrbiterDetailsWithExistingAccount(input, async () => ({ conflict: null }), link);
    expect(link).not.toHaveBeenCalled();
  });

  it.each(["Ambiguous account", "Forbidden", "Invitation conflict"])(
    "does not attempt a link when the server rejects Save: %s",
    async (message) => {
      const link = vi.fn();
      await expect(
        saveOrbiterDetailsWithExistingAccount(
          input,
          async () => {
            throw new Error(message);
          },
          link,
        ),
      ).rejects.toThrow(message);
      expect(link).not.toHaveBeenCalled();
    },
  );

  it.each(["Already an academy owner", "Account no longer exists", "Account cannot be identified"])(
    "fails rather than reporting a successful Save for unsafe link outcome: %s",
    async (message) => {
      await expect(
        saveOrbiterDetailsWithExistingAccount(
          input,
          async () => conflict,
          async () => ({ ok: false, message }),
        ),
      ).rejects.toThrow(message);
    },
  );

  it("preserves successful access and reports access notification failure separately", async () => {
    const emailDelivery = {
      status: "failed" as const,
      kind: "added" as const,
      error: "Mail unavailable",
    };
    const result = await saveOrbiterDetailsWithExistingAccount(
      input,
      async () => conflict,
      async () => ({ ok: true, message: "Access saved", emailDelivery }),
    );
    expect(result.message).toBe("Access saved");
    expect(result.emailDelivery).toEqual(emailDelivery);
    expect(result.emailDelivery?.kind).toBe("added");
  });

  it("waits for account linking before resolving Save", async () => {
    let complete: ((result: { ok: boolean; message: string }) => void) | undefined;
    const deferred = new Promise<{ ok: boolean; message: string }>((resolve) => {
      complete = resolve;
    });
    const link = vi.fn(() => deferred);
    let settled = false;
    const saving = saveOrbiterDetailsWithExistingAccount(input, async () => conflict, link).then(
      (result) => {
        settled = true;
        return result;
      },
    );
    await vi.waitFor(() => expect(link).toHaveBeenCalledTimes(1));
    expect(settled).toBe(false);
    if (!complete) throw new Error("Missing deferred resolver");
    complete({ ok: true, message: "Access saved" });
    await saving;
    expect(settled).toBe(true);
  });
});
