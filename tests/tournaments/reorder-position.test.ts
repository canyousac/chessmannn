// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  documentTop,
  edgeScrollStep,
  fingerOffset,
} from "@/components/tournaments/reorder-position";

describe("Tournament reorder coordinates", () => {
  it("keeps the held card under a stationary finger as previous cards fold up", () => {
    expect(fingerOffset(300, 300, 600, 380, 0)).toBe(220);
  });
  it("adds actual edge scroll to the held card's offset", () => {
    expect(fingerOffset(320, 300, 600, 380, 12)).toBe(252);
  });
  it("follows pointer movement when the page cannot scroll", () => {
    expect(fingerOffset(340, 300, 600, 600, 0)).toBe(40);
  });
  it("scrolls 12px per frame within 80px of either edge, and not in the middle", () => {
    expect(edgeScrollStep(79, 0, 800)).toBe(-12);
    expect(edgeScrollStep(721, 0, 800)).toBe(12);
    expect(edgeScrollStep(400, 0, 800)).toBe(0);
  });
  it("measures layout across offset parents without including transforms", () => {
    const parent = document.createElement("div");
    const row = document.createElement("div");
    Object.defineProperty(row, "offsetTop", { value: 120 });
    Object.defineProperty(row, "offsetParent", { value: parent });
    Object.defineProperty(parent, "offsetTop", { value: 240 });
    row.style.transform = "translateY(90px)";
    expect(documentTop(row)).toBe(360);
  });
});
