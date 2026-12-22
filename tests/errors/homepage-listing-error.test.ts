import { describe, expect, it } from "vitest";
import { homepageListingErrorMessage } from "@/services/academy/homepageListing-errors";

describe("homepageListingErrorMessage", () => {
  it("identifies a missing RPC or mismatched function signature", () => {
    expect(
      homepageListingErrorMessage({ code: "PGRST202", message: "function not found" }),
    ).toMatch(/function or signature/i);
    expect(homepageListingErrorMessage({ code: "42883", message: "undefined function" })).toMatch(
      /function or signature/i,
    );
  });

  it("identifies missing tables and columns separately", () => {
    expect(homepageListingErrorMessage({ code: "42P01", message: "relation missing" })).toMatch(
      /table is missing/i,
    );
    expect(homepageListingErrorMessage({ code: "PGRST204", message: "column missing" })).toMatch(
      /column.*missing/i,
    );
  });

  it("reports request failures by their specific authentication, association, or duplicate reason", () => {
    expect(homepageListingErrorMessage({ code: "42501", message: "not_authenticated" })).toMatch(
      /session could not be verified/i,
    );
    expect(
      homepageListingErrorMessage({ code: "42501", message: "no_active_academy_membership" }),
    ).toMatch(/active membership/i);
    expect(
      homepageListingErrorMessage({ code: "42501", message: "insufficient_academy_permission" }),
    ).toMatch(/role does not have permission/i);
    expect(
      homepageListingErrorMessage({
        code: "42501",
        message: "tournament_belongs_to_another_academy",
      }),
    ).toMatch(/belongs to another academy/i);
    expect(
      homepageListingErrorMessage({ code: "P0001", message: "tournament_not_eligible" }),
    ).toMatch(/valid organization association/i);
    expect(
      homepageListingErrorMessage({ code: "P0001", message: "active_submission_exists" }),
    ).toMatch(/already exists/i);
  });

  it("keeps admin authorization errors separate", () => {
    expect(
      homepageListingErrorMessage({ code: "42501", message: "forbidden" }, undefined, "admin"),
    ).toMatch(/administrator access/i);
  });

  it("reports grant and RLS denials without exposing raw SQL details", () => {
    const message = homepageListingErrorMessage({
      code: "42501",
      message: 'permission denied for function "admin_homepage_listings"',
    });
    expect(message).toMatch(/RPC execute grants, and RLS policies/i);
    expect(message).not.toContain("admin_homepage_listings");
  });

  it("flags session/project mismatch and invalid server configuration", () => {
    expect(homepageListingErrorMessage({ statusCode: 401, message: "Unauthorized" })).toMatch(
      /browser and server Supabase URLs/i,
    );
    expect(homepageListingErrorMessage(new Error("supabaseUrl is required"))).toMatch(
      /SUPABASE_URL/i,
    );
  });

  it("keeps unexpected technical details out of user-facing messages", () => {
    expect(
      homepageListingErrorMessage(
        new Error('column "private_internal_value" does not exist'),
        "Could not load homepage visibility.",
      ),
    ).toBe("Could not load homepage visibility.");
  });
});
