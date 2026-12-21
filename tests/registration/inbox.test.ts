// Phase 2.5 — organizer registration inbox derivations.
//
// The engines these helpers delegate to (status machine, capacity, waitlist,
// duplicate scorer) have their own suites; these tests cover the inbox layer:
// query clamping, badges, priority, timeline, duplicate report parsing, bulk
// planning, capacity summary and CSV export.

import { describe, expect, it } from "vitest";

import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  TAB_STATUSES,
  availableActions,
  buildTimeline,
  canEditAnswers,
  decorateRows,
  deriveBadges,
  deriveWaitlistView,
  duplicateReportFromEvents,
  hasActiveFilters,
  isInboxTab,
  normalizeInboxQuery,
  parseDuplicateReport,
  planBulkTransition,
  registrationReference,
  rowPriority,
  searchPattern,
  sortByAttention,
  summarizeCapacity,
  tabForStatus,
  timelineLabel,
  toCsv,
  type InboxRow,
} from "@/lib/registration/inbox";
import type { RegistrationEventRow } from "@/services/registration/registration.types";

const NOW = Date.parse("2026-08-03T12:00:00.000Z");

function row(overrides: Partial<InboxRow> = {}): InboxRow {
  return {
    id: "r1",
    sequence: 1,
    registration_number: null,
    full_name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "+91 90000 00001",
    status: "pending",
    source: "public",
    rating: 1800,
    federation: "IND",
    club: "Analytical CC",
    submitted_at: "2026-08-03T09:00:00.000Z",
    reviewed_at: null,
    updated_at: "2026-08-03T09:00:00.000Z",
    duplicate_score: null,
    duplicate_confidence: null,
    edited: false,
    waitlist_position: null,
    ...overrides,
  };
}

function event(overrides: Partial<RegistrationEventRow> = {}): RegistrationEventRow {
  return {
    id: "e1",
    registration_id: "r1",
    organization_id: "o1",
    event_type: "submitted",
    from_status: null,
    to_status: "pending",
    actor_id: null,
    payload: {},
    created_at: "2026-08-03T09:00:00.000Z",
    ...overrides,
  };
}

describe("tabs", () => {
  it("maps every status to exactly one tab", () => {
    const seen = new Set<string>();
    for (const statuses of Object.values(TAB_STATUSES)) {
      for (const status of statuses) {
        expect(seen.has(status)).toBe(false);
        seen.add(status);
      }
    }
    expect(seen.size).toBe(8);
  });

  it("resolves the tab for a status", () => {
    expect(tabForStatus("pending")).toBe("inbox");
    expect(tabForStatus("checked_in")).toBe("approved");
    expect(tabForStatus("waitlisted")).toBe("waitlist");
    expect(tabForStatus("withdrawn")).toBe("rejected");
    expect(isInboxTab("nope")).toBe(false);
  });
});

describe("normalizeInboxQuery", () => {
  it("defaults an empty query", () => {
    const query = normalizeInboxQuery();
    expect(query).toMatchObject({
      tab: "inbox",
      q: "",
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      sort: "submitted_at",
      direction: "desc",
      offset: 0,
    });
    expect(query.statuses).toEqual(TAB_STATUSES.inbox);
    expect(hasActiveFilters(query)).toBe(false);
  });

  it("clamps pagination and rejects unknown sorts", () => {
    const query = normalizeInboxQuery({ page: -5, pageSize: 5000, sort: "answers" });
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(MAX_PAGE_SIZE);
    expect(query.sort).toBe("submitted_at");
  });

  it("computes the offset from the clamped page", () => {
    expect(normalizeInboxQuery({ page: 3, pageSize: 20 }).offset).toBe(40);
  });

  it("keeps statuses inside the tab and falls back when none match", () => {
    expect(normalizeInboxQuery({ tab: "waitlist", statuses: ["approved"] }).statuses).toEqual(
      TAB_STATUSES.waitlist,
    );
    expect(
      normalizeInboxQuery({ tab: "rejected", statuses: ["rejected", "approved"] }).statuses,
    ).toEqual(["rejected"]);
  });

  it("orders and clamps the rating range", () => {
    const query = normalizeInboxQuery({ ratingMin: 2600, ratingMax: 1200 });
    expect(query.ratingMin).toBe(1200);
    expect(query.ratingMax).toBe(2600);
    expect(normalizeInboxQuery({ ratingMax: 99999 }).ratingMax).toBe(4000);
  });

  it("drops unparseable dates and invalid sources", () => {
    const query = normalizeInboxQuery({
      submittedFrom: "not-a-date",
      submittedTo: "2026-08-01",
      sources: ["public", "hacker"],
    });
    expect(query.submittedFrom).toBeNull();
    expect(query.submittedTo).toBe("2026-08-01");
    expect(query.sources).toEqual(["public"]);
  });

  it("reports active filters", () => {
    expect(hasActiveFilters(normalizeInboxQuery({ q: "ada" }))).toBe(true);
    expect(hasActiveFilters(normalizeInboxQuery({ duplicatesOnly: true }))).toBe(true);
  });

  it("strips pattern metacharacters from search terms", () => {
    expect(searchPattern("a%_,(b)")).toBe("%ab%");
  });
});

describe("deriveBadges", () => {
  it("flags a recent unreviewed submission as new", () => {
    expect(deriveBadges(row(), { now: NOW })).toContain("new");
  });

  it("does not flag reviewed or stale rows as new", () => {
    expect(
      deriveBadges(row({ reviewed_at: "2026-08-03T10:00:00.000Z" }), { now: NOW }),
    ).not.toContain("new");
    expect(
      deriveBadges(row({ submitted_at: "2026-07-01T09:00:00.000Z" }), { now: NOW }),
    ).not.toContain("new");
  });

  it("flags duplicates, waitlisted, edited and missing contact details", () => {
    expect(deriveBadges(row({ duplicate_score: 0.9 }), { now: NOW })).toContain("duplicate");
    expect(deriveBadges(row({ status: "waitlisted" }), { now: NOW })).toContain("waitlisted");
    expect(deriveBadges(row({ edited: true }), { now: NOW })).toContain("edited");
    expect(deriveBadges(row({ email: null, phone: null }), { now: NOW })).toContain("incomplete");
  });

  it("ranks duplicates above everything else", () => {
    const duplicate = rowPriority(deriveBadges(row({ duplicate_score: 0.8 }), { now: NOW }));
    const plain = rowPriority(deriveBadges(row(), { now: NOW }));
    expect(duplicate).toBeGreaterThan(plain);
  });
});

describe("decorateRows / sortByAttention", () => {
  it("lifts rows needing attention while staying deterministic", () => {
    const rows = decorateRows(
      [
        row({ id: "a", sequence: 1 }),
        row({ id: "b", sequence: 2, duplicate_score: 0.7 }),
        row({ id: "c", sequence: 3, email: null, phone: null }),
      ],
      { now: NOW },
    );
    expect(sortByAttention(rows).map((item) => item.id)).toEqual(["b", "c", "a"]);
    expect(sortByAttention(rows)).toEqual(sortByAttention(rows));
  });

  it("falls back to the immutable sequence for the display reference", () => {
    expect(registrationReference({ registration_number: null, sequence: 12 })).toBe("#12");
    expect(registrationReference({ registration_number: "REG-7", sequence: 12 })).toBe("REG-7");
  });
});

describe("summarizeCapacity", () => {
  const counts = { pending: 2, approved: 6, waitlisted: 3, rejected: 1, total: 12 };

  it("delegates to the capacity resolver", () => {
    const summary = summarizeCapacity({ counts, capacity: 10 });
    expect(summary.remaining).toBe(2);
    expect(summary.isFull).toBe(false);
    expect(summary.promotions).toBe(2);
  });

  it("reports unlimited capacity", () => {
    const summary = summarizeCapacity({ counts, capacity: null });
    expect(summary.isUnlimited).toBe(true);
    expect(summary.remaining).toBeNull();
    expect(summary.promotions).toBe(3);
  });

  it("reports a full form with no promotions", () => {
    const summary = summarizeCapacity({ counts: { ...counts, approved: 8 }, capacity: 10 });
    expect(summary.isFull).toBe(true);
    expect(summary.promotions).toBe(0);
  });
});

describe("deriveWaitlistView", () => {
  it("derives FIFO positions and promotion candidates", () => {
    const view = deriveWaitlistView(
      [
        { id: "a", sequence: 1, status: "approved" },
        { id: "w2", sequence: 3, status: "waitlisted" },
        { id: "w1", sequence: 2, status: "waitlisted" },
      ],
      2,
    );
    expect(view.positions.get("w1")).toBe(1);
    expect(view.positions.get("w2")).toBe(2);
    expect(view.seatsAvailable).toBe(1);
    expect([...view.promotionCandidates]).toEqual(["w1"]);
  });

  it("offers no promotion while the form is full", () => {
    const view = deriveWaitlistView(
      [
        { id: "a", sequence: 1, status: "approved" },
        { id: "b", sequence: 2, status: "pending" },
        { id: "w1", sequence: 3, status: "waitlisted" },
      ],
      2,
    );
    expect(view.promotionCandidates.size).toBe(0);
  });
});

describe("buildTimeline", () => {
  it("renders events oldest first with human labels", () => {
    const timeline = buildTimeline([
      event({ id: "e3", event_type: "approved", created_at: "2026-08-03T11:00:00.000Z" }),
      event({ id: "e1", event_type: "submitted" }),
      event({ id: "e2", event_type: "edited", created_at: "2026-08-03T10:00:00.000Z" }),
    ]);
    expect(timeline.map((item) => item.label)).toEqual(["Submitted", "Edited", "Approved"]);
  });

  it("surfaces notes, duplicate confidence and changed keys", () => {
    const timeline = buildTimeline([
      event({ id: "a", event_type: "rejected", payload: { note: "Wrong section" } }),
      event({
        id: "b",
        event_type: "duplicate_detected",
        created_at: "2026-08-03T09:30:00.000Z",
        payload: { highestConfidence: "high" },
      }),
      event({
        id: "c",
        event_type: "edited",
        created_at: "2026-08-03T09:45:00.000Z",
        payload: { changed: ["rating"] },
      }),
    ]);
    expect(timeline.map((item) => item.detail)).toEqual([
      "Wrong section",
      "Confidence: high",
      "Changed: rating",
    ]);
  });

  it("labels reserved future event types", () => {
    expect(timelineLabel("payment_verified")).toBe("Payment verified");
    expect(timelineLabel("checked_in")).toBe("Checked in");
    expect(timelineLabel("some_new_thing")).toBe("Some new thing");
  });
});

describe("duplicate report", () => {
  it("parses the stored report and sorts matches by score", () => {
    const report = parseDuplicateReport({
      decision: "warn",
      highestConfidence: "high",
      matches: [
        { candidateId: "b", score: 0.4, confidence: "medium", reason: "Matches on phone" },
        { candidateId: "a", score: 0.9, confidence: "high", reason: "Matches on email, name" },
      ],
    });
    expect(report?.score).toBe(0.9);
    expect(report?.matches.map((match) => match.candidateId)).toEqual(["a", "b"]);
  });

  it("returns null for empty or malformed payloads", () => {
    expect(parseDuplicateReport(null)).toBeNull();
    expect(parseDuplicateReport({ matches: [] })).toBeNull();
    expect(parseDuplicateReport({ matches: [{ score: 1 }] })).toBeNull();
  });

  it("reads the latest report off the event trail", () => {
    const report = duplicateReportFromEvents([
      event({ id: "s" }),
      event({
        id: "d",
        event_type: "duplicate_detected",
        payload: {
          highestConfidence: "exact",
          matches: [
            { candidateId: "x", score: 1, confidence: "exact", reason: "Matches on email" },
          ],
        },
      }),
    ]);
    expect(report?.highestConfidence).toBe("exact");
  });
});

describe("actions", () => {
  it("offers only Phase 2 transitions from the status machine", () => {
    const actions = availableActions("pending").map((action) => action.to);
    expect(actions).toContain("approved");
    expect(actions).toContain("waitlisted");
    expect(actions).toContain("rejected");
    expect(actions).not.toContain("payment_pending");
  });

  it("requires a note for rejection only", () => {
    const actions = availableActions("pending");
    expect(actions.find((action) => action.to === "rejected")?.requiresNote).toBe(true);
    expect(actions.find((action) => action.to === "approved")?.requiresNote).toBe(false);
  });

  it("offers nothing from a terminal status", () => {
    expect(availableActions("withdrawn")).toHaveLength(0);
    expect(availableActions("cancelled")).toHaveLength(0);
  });

  it("allows editing only before a decision", () => {
    expect(canEditAnswers("pending")).toBe(true);
    expect(canEditAnswers("waitlisted")).toBe(true);
    expect(canEditAnswers("approved")).toBe(false);
    expect(canEditAnswers("rejected")).toBe(false);
  });
});

describe("planBulkTransition", () => {
  it("splits a selection into applicable and skipped rows", () => {
    const plan = planBulkTransition(
      [
        { id: "a", status: "pending" },
        { id: "b", status: "waitlisted" },
        { id: "c", status: "withdrawn" },
        { id: "d", status: "approved" },
      ],
      "approved",
    );
    expect(plan.applicable).toEqual(["a", "b"]);
    expect(plan.skipped.map((entry) => entry.id)).toEqual(["c", "d"]);
    expect(plan.skipped[1]?.reason).toContain("already approved");
  });
});

describe("toCsv", () => {
  it("exports a deterministic header and escapes separators", () => {
    const csv = toCsv([row({ full_name: 'Ada "Countess", Lovelace' })]);
    const [header, first] = csv.split("\n");
    expect(header).toBe(
      "registration_number,sequence,full_name,email,phone,rating,federation,club,status,source,submitted_at",
    );
    expect(first).toContain('"Ada ""Countess"", Lovelace"');
  });
});
