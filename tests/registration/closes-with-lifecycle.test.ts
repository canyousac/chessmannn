import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveCapacity } from "@/lib/registration/capacity";
import {
  effectiveFormStatus,
  resolveRegistrationAvailability,
} from "@/lib/registration/availability";

const cap = resolveCapacity({
  capacity: null,
  approved: 0,
  pending: 0,
  waitlisted: 0,
  waitlistEnabled: false,
});
const future = new Date(Date.now() + 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();
const state = (o: { closesAt?: string | null; tournamentStatus?: string; eventStatus?: string }) =>
  resolveRegistrationAvailability({ formStatus: "published", capacity: cap, ...o });

describe("registration closes with tournament/event lifecycle", () => {
  it("active tournament + before close date → open", () =>
    expect(state({ tournamentStatus: "running", closesAt: future }).state).toBe("open"));
  it("active tournament + after close date → closed", () => {
    const r = state({ tournamentStatus: "running", closesAt: past });
    expect(r.state).toBe("closed");
    expect(r.reason).toBe("Registrations are closed");
  });
  it("completed tournament + future close date → closed", () =>
    expect(state({ tournamentStatus: "finished", closesAt: future }).reason).toBe(
      "Registrations are closed",
    ));
  it("archived tournament + future close date → closed", () =>
    expect(state({ tournamentStatus: "archived", closesAt: future }).state).toBe("closed"));
  it("active event + before close date → open", () =>
    expect(state({ eventStatus: "running", closesAt: future }).state).toBe("open"));
  it("completed event + future close date → closed", () =>
    expect(state({ eventStatus: "completed", closesAt: future }).state).toBe("closed"));
  it("no close date: lifecycle alone decides", () => {
    expect(state({ tournamentStatus: "registration" }).state).toBe("open");
    expect(state({ tournamentStatus: "finished" }).state).toBe("closed");
  });
  it("organizer list shows Closed for an effectively closed published form", () => {
    const base = {
      formStatus: "published" as const,
      closesAt: null,
      tournamentStatus: null,
      eventStatus: null,
    };
    expect(effectiveFormStatus(base)).toBe("published");
    expect(effectiveFormStatus({ ...base, tournamentStatus: "finished" })).toBe("closed");
    expect(effectiveFormStatus({ ...base, eventStatus: "completed" })).toBe("closed");
    expect(effectiveFormStatus({ ...base, closesAt: past })).toBe("closed");
  });
});

describe("server rejects submissions after the effective close", () => {
  const sql = readFileSync(
    "db/migrations/20260889000000_registration_closes_with_lifecycle.sql",
    "utf8",
  );
  it("tournament form submission refuses finished/archived tournaments and ended events", () => {
    expect(sql).toContain("if found and t.status in ('finished', 'archived') then");
    expect(sql).toContain("if found and ev.status in ('completed', 'archived') then");
    expect(sql).toContain("now() > f.closes_at");
  });
  it("event form submission refuses completed/archived events", () =>
    expect(sql).toContain("if ev.status in ('completed', 'archived') then"));
  it("existing registrations are never deleted when a form closes", () => {
    expect(sql).not.toMatch(/delete\s+from\s+public\.registrations/i);
  });
});
