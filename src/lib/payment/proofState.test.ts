import { describe, expect, it } from "vitest";
import { hasSubmittedProof, isProofAwaitingReview } from "./proofState";

describe("hasSubmittedProof", () => {
  it("is false with no payment row", () => {
    expect(hasSubmittedProof(null)).toBe(false);
  });
  it("is true once proof awaits verification", () => {
    expect(hasSubmittedProof({ status: "pending_verification", hasScreenshot: true })).toBe(true);
  });
  it("is true for approved and rejected proof", () => {
    expect(hasSubmittedProof({ status: "approved", hasScreenshot: true })).toBe(true);
    expect(hasSubmittedProof({ status: "rejected", hasScreenshot: true })).toBe(true);
  });
  it("is false when the organizer asked for a re-upload", () => {
    expect(hasSubmittedProof({ status: "submitted", hasScreenshot: false })).toBe(false);
  });
});

describe("isProofAwaitingReview", () => {
  it("only matches pending verification with a screenshot", () => {
    expect(isProofAwaitingReview({ status: "pending_verification", hasScreenshot: true })).toBe(
      true,
    );
    expect(isProofAwaitingReview({ status: "approved", hasScreenshot: true })).toBe(false);
  });
});
