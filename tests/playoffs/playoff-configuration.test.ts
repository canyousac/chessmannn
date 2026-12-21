import { describe, expect, it } from "vitest";
import { validatePlayoffConfiguration } from "@/services/playoffs/playoff-configuration";
import {
  getPlayoffProvider,
  listPlayoffProviders,
  providersSupporting,
} from "@/services/playoffs/playoff-providers";

describe("playoff provider registry", () => {
  it("defaults to single elimination", () => {
    expect(getPlayoffProvider().provider).toBe("single_elimination");
    expect(getPlayoffProvider(null).maxPlayers).toBe(8);
  });

  it("lists every provider with capacity metadata", () => {
    const all = listPlayoffProviders();
    expect(all.length).toBeGreaterThan(1);
    for (const p of all) {
      expect(p.minPlayers).toBeGreaterThan(1);
      expect(p.maxPlayers).toBeGreaterThanOrEqual(p.minPlayers);
    }
  });

  it("only reports draftable providers as supporting a field size", () => {
    expect(providersSupporting(4).map((p) => p.provider)).toEqual(["single_elimination"]);
    expect(providersSupporting(12)).toEqual([]);
  });
});

describe("validatePlayoffConfiguration", () => {
  it("is valid when no playoff is required", () => {
    const v = validatePlayoffConfiguration({ qualifiedPlayerCount: 0 });
    expect(v.valid).toBe(true);
    expect(v.reason).toBeNull();
  });

  it("is valid inside the provider capacity", () => {
    expect(validatePlayoffConfiguration({ qualifiedPlayerCount: 8 }).valid).toBe(true);
  });

  it("is invalid above the provider capacity, with a configuration reason", () => {
    const v = validatePlayoffConfiguration({ qualifiedPlayerCount: 12 });
    expect(v.valid).toBe(false);
    expect(v.reason).toContain("12 players qualified");
    expect(v.recommendedAction).toContain("Review the playoff configuration");
  });

  it("is invalid below the provider minimum", () => {
    const v = validatePlayoffConfiguration({ qualifiedPlayerCount: 1 });
    expect(v.valid).toBe(false);
    expect(v.reason).toContain("at least 2");
  });

  it("is invalid for providers without a draw engine", () => {
    const v = validatePlayoffConfiguration({
      provider: "double_elimination",
      qualifiedPlayerCount: 4,
    });
    expect(v.valid).toBe(false);
    expect(v.supportsAutomaticDraft).toBe(false);
  });
});
