import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  GENERIC_ERROR,
  USER_ERRORS,
  fieldLabel,
  logTechnicalError,
  toUserMessage,
} from "@/lib/errors/user-error";

/** Terminology that must never reach an organizer. */
const FORBIDDEN =
  /duplicate key|unique constraint|foreign key|check constraint|not-null|row-level security|permission denied|postgres|sqlstate|23505|23503|_slug_key|tournament_id|player_id|zod/i;

function expectSafe(message: string) {
  expect(message).not.toMatch(FORBIDDEN);
  expect(message.length).toBeGreaterThan(5);
}

describe("toUserMessage", () => {
  it("translates a duplicate tournament slug", () => {
    const message = toUserMessage({
      message: 'duplicate key value violates unique constraint "tournaments_slug_key"',
      code: "23505",
    });
    expect(message).toBe(USER_ERRORS.duplicateTournament);
    expectSafe(message);
  });

  it("translates a duplicate player row", () => {
    const message = toUserMessage({
      message: 'duplicate key value violates unique constraint "players_external_id_key"',
    });
    expectSafe(message);
    expect(message).toMatch(/already exists/i);
  });

  it("translates a duplicate registration", () => {
    const message = toUserMessage({
      message: 'duplicate key value violates unique constraint "registrations_player_key"',
    });
    expect(message).toBe(USER_ERRORS.duplicateRegistration);
  });

  it("translates a foreign key violation", () => {
    expect(toUserMessage({ code: "23503", message: "violates foreign key constraint" })).toBe(
      USER_ERRORS.foreignKey,
    );
  });

  it("translates a missing required column", () => {
    expect(
      toUserMessage({ message: 'null value in column "name" violates not-null constraint' }),
    ).toBe(USER_ERRORS.missingRequired);
  });

  it("translates permission / RLS errors", () => {
    expect(toUserMessage({ message: "new row violates row-level security policy for table" })).toBe(
      USER_ERRORS.permission,
    );
    expect(toUserMessage({ message: "permission denied for table tournaments" })).toBe(
      USER_ERRORS.permission,
    );
    expect(toUserMessage({ status: 403, message: "" })).toBe(USER_ERRORS.permission);
  });

  it("translates expired sessions", () => {
    expect(toUserMessage({ message: "JWT expired" })).toBe(USER_ERRORS.session);
    expect(toUserMessage({ status: 401, message: "" })).toBe(USER_ERRORS.session);
  });

  it("translates network and server failures", () => {
    expect(toUserMessage(new TypeError("Failed to fetch"))).toBe(USER_ERRORS.network);
    expect(toUserMessage({ status: 500, message: "" })).toBe(USER_ERRORS.network);
  });

  it("translates Zod validation issues into plain language", () => {
    const schema = z.object({
      registration_code: z.string().min(2, "Use 2–10 letters or numbers."),
    });
    const parsed = schema.safeParse({ registration_code: "" });
    const message = toUserMessage(parsed.success ? null : parsed.error);
    expectSafe(message);
    expect(message).toMatch(/Registration code/);
  });

  it("keeps business messages written for organizers", () => {
    const business = "This player is already enrolled in this tournament.";
    expect(toUserMessage(new Error(business))).toBe(business);
  });

  it("falls back for unknown or technical errors", () => {
    expect(toUserMessage(new Error("TypeError: x is undefined"))).toBe(GENERIC_ERROR);
    expect(toUserMessage(undefined)).toBe(GENERIC_ERROR);
    expect(toUserMessage({}, "We couldn't save your changes. Please try again.")).toBe(
      "We couldn't save your changes. Please try again.",
    );
  });

  it("uses the caller's fallback for an optimistic rollback failure", () => {
    const message = toUserMessage(
      { message: 'update on table "tournaments" violates check constraint' },
      "The tournament visibility could not be changed. Please try again.",
    );
    expectSafe(message);
  });
});

describe("fieldLabel", () => {
  it("never exposes internal column names", () => {
    expect(fieldLabel("registration_code")).toBe("Registration code");
    expect(fieldLabel("player_id")).toBe("Player");
    expect(fieldLabel("tournament_id")).toBe("Tournament");
    expect(fieldLabel("academy_id")).toBe("Academy");
    expect(fieldLabel("slug")).toBe("Tournament name");
  });
});

describe("logTechnicalError", () => {
  it("keeps the raw error available for developers", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const raw = new Error('duplicate key value violates unique constraint "tournaments_slug_key"');
    logTechnicalError("createTournament", raw);
    expect(spy).toHaveBeenCalledWith("[createTournament]", raw);
    spy.mockRestore();
  });
});
