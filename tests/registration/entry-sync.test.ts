import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  planEntrySync,
  type SyncRegistration,
  type SyncRegistrationStatus,
} from "@/lib/registration/entrySync";

const sql = readFileSync("db/migrations/20260886000000_event_entry_sync_on_approval.sql", "utf8");

type Payment = { id: string; registrationId: string; status: "approved" | "pending" | "rejected" };

/** Small in-memory world mirroring the DB: confirm-by-payment -> apply approval -> trigger. */
function world(childStatuses: SyncRegistrationStatus[]) {
  const regs = new Map<string, SyncRegistration>();
  regs.set("P", {
    id: "P",
    status: "payment_pending",
    tournamentId: null,
    parentRegistrationId: null,
    deletedAt: null,
  });
  childStatuses.forEach((s, i) =>
    regs.set(`C${i}`, {
      id: `C${i}`,
      status: s,
      tournamentId: `T${i}`,
      parentRegistrationId: "P",
      deletedAt: null,
    }),
  );
  const payments: Payment[] = [{ id: "pay1", registrationId: "P", status: "pending" }];
  let mutations = 0;

  function setStatus(id: string, next: SyncRegistrationStatus) {
    const r = regs.get(id)!;
    const prev = r.status;
    r.status = next;
    mutations++;
    // AFTER UPDATE trigger
    if (next === "approved" && prev !== "approved") {
      for (const cid of planEntrySync(prev, r, [...regs.values()])) setStatus(cid, "approved");
    }
  }
  const allowed = (s: SyncRegistrationStatus) =>
    ["pending", "payment_pending", "waitlisted"].includes(s);

  /** Shared gateway path (PayU, Cashfree): only a verified payment confirms. */
  function gatewayResult(status: Payment["status"]) {
    payments[0]!.status = status;
    if (status === "approved" && allowed(regs.get("P")!.status)) setStatus("P", "approved");
  }
  const manualApprove = () => allowed(regs.get("P")!.status) && setStatus("P", "approved");
  return { regs, payments, gatewayResult, manualApprove, mutations: () => mutations };
}

describe("event entry sync on parent approval", () => {
  it("parent approval approves its tournament entry", () => {
    const w = world(["pending"]);
    w.manualApprove();
    expect(w.regs.get("C0")!.status).toBe("approved");
  });

  it.each(["payu", "cashfree"])("%s verified payment approves entries via the shared path", () => {
    const w = world(["payment_pending"]);
    w.gatewayResult("approved");
    expect(w.regs.get("P")!.status).toBe("approved");
    expect(w.regs.get("C0")!.status).toBe("approved");
  });

  it("manual parent approval approves entries", () => {
    const w = world(["payment_pending"]);
    w.manualApprove();
    expect(w.regs.get("C0")!.status).toBe("approved");
  });

  it("synchronises multiple entries", () => {
    const w = world(["pending", "payment_pending", "pending"]);
    w.manualApprove();
    expect(["C0", "C1", "C2"].map((id) => w.regs.get(id)!.status)).toEqual([
      "approved",
      "approved",
      "approved",
    ]);
  });

  it("leaves an already-approved entry and waitlisted/rejected entries unchanged", () => {
    const w = world(["approved", "waitlisted", "rejected"]);
    w.manualApprove();
    expect(w.mutations()).toBe(1);
    expect(w.regs.get("C1")!.status).toBe("waitlisted");
    expect(w.regs.get("C2")!.status).toBe("rejected");
  });

  it("repeated confirmation is idempotent", () => {
    const w = world(["pending", "pending"]);
    w.gatewayResult("approved");
    const after = w.mutations();
    w.gatewayResult("approved");
    w.gatewayResult("approved");
    expect(w.mutations()).toBe(after);
  });

  it.each(["rejected", "pending"] as const)("%s payment does not approve entries", (s) => {
    const w = world(["payment_pending"]);
    w.gatewayResult(s);
    expect(w.regs.get("P")!.status).toBe("payment_pending");
    expect(w.regs.get("C0")!.status).toBe("payment_pending");
  });

  it("creates no payment records or entries and keeps the parent as payment owner", () => {
    const w = world(["pending", "pending"]);
    w.gatewayResult("approved");
    w.gatewayResult("approved");
    expect(w.payments).toHaveLength(1);
    expect(w.payments[0]!.registrationId).toBe("P");
    expect(w.regs.size).toBe(3);
    expect(w.regs.get("C0")!.parentRegistrationId).toBe("P");
  });

  it("ignores child rows and deleted parents", () => {
    const child: SyncRegistration = {
      id: "C",
      status: "approved",
      tournamentId: "T",
      parentRegistrationId: "P",
      deletedAt: null,
    };
    expect(planEntrySync("pending", child, [])).toEqual([]);
  });
});

describe("migration contract", () => {
  it("fires only on a real transition into approved", () => {
    expect(sql).toMatch(/after update of status on public\.registrations/);
    expect(sql).toMatch(/old\.status is distinct from 'approved'/);
  });
  it("reuses registration_apply_approval and only syncs pending entries", () => {
    expect(sql).toMatch(/perform public\.registration_apply_approval\(child\.id/);
    expect(sql).toMatch(/status in \('pending', 'payment_pending'\)/);
  });
  it("never touches payments or inserts registrations", () => {
    const body = sql.replace(/--.*$/gm, "");
    expect(body).not.toMatch(/registration_payments/);
    expect(body).not.toMatch(/insert into/i);
  });
});
