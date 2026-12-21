import { describe, expect, it } from "vitest";
import {
  addField,
  fromDescriptors,
  toDescriptors,
  updateFieldConfig,
} from "@/lib/registration/builder";
import { validateRegistrationAnswers } from "@/lib/registration/validation";
import { playerInputSchema } from "@/services/player/players.schema";
import type { RegistrationFieldDescriptor } from "@/lib/registration/fieldTypes";

const group: RegistrationFieldDescriptor = {
  key: "ids",
  label: "Player Federation IDs",
  type: "player_federation_ids",
  required: false,
};
const ids = { fide_id: "577037219", aicf_id: "AICF/1234", ksca_id: "KSCA-1234" };

describe("separate federation identifiers", () => {
  it("saves and restores edited field configuration", () => {
    const added = addField([], "player_federation_ids");
    const edited = updateFieldConfig(added.fields, added.added.id, {
      requiredIds: { fide_id: true },
    });
    const saved = JSON.parse(JSON.stringify(toDescriptors(edited)));
    const restored = fromDescriptors(saved);
    expect(restored[0]?.config.requiredIds).toEqual({ fide_id: true });
    expect(restored[0]?.required).toBe(false);
  });
  it("keeps all three submitted identifiers in separate properties", () => {
    const result = validateRegistrationAnswers([group], { ids });
    expect(result.ok && result.answers.ids).toEqual(ids);
  });
  it("defaults all identifiers to optional", () => {
    expect(validateRegistrationAnswers([group], {}).ok).toBe(true);
    expect(
      validateRegistrationAnswers([group], { ids: { fide_id: "", aicf_id: "", ksca_id: "" } }).ok,
    ).toBe(true);
  });
  it.each(["fide_id", "aicf_id", "ksca_id"] as const)("requires only the configured %s", (key) => {
    const field = { ...group, config: { requiredIds: { [key]: true } } };
    const missing = validateRegistrationAnswers([field], {});
    expect(missing.ok).toBe(false);
    expect(missing.issues[0]?.path).toBe(`ids.${key}`);
    expect(validateRegistrationAnswers([field], { ids: { [key]: ids[key] } }).ok).toBe(true);
  });
  it("requires at least one ID for a required group", () => {
    expect(validateRegistrationAnswers([{ ...group, required: true }], { ids: {} }).ok).toBe(false);
    expect(
      validateRegistrationAnswers([{ ...group, required: true }], { ids: { ksca_id: ids.ksca_id } })
        .ok,
    ).toBe(true);
  });
  it("rejects unrelated fields inside the public group", () => {
    expect(
      validateRegistrationAnswers([group], { ids: { ...ids, organization_id: "other" } }).ok,
    ).toBe(false);
    expect(validateRegistrationAnswers([group], { ids, player_id: "other" }).ok).toBe(false);
  });
  it("validates manual creation without replacing External ID", () => {
    const player = playerInputSchema.parse({ name: "Player", external_id: "CFC-456", ...ids });
    expect(player.external_id).toBe("CFC-456");
    expect(player.fide_id).toBe("577037219");
    expect(player.aicf_id).toBe("AICF/1234");
    expect(player.ksca_id).toBe("KSCA-1234");
    expect(playerInputSchema.safeParse({ name: "Player", fide_id: "AICF-123" }).success).toBe(
      false,
    );
  });
  it("supports existing forms and players without identifiers", () => {
    expect(playerInputSchema.parse({ name: "Existing" }).fide_id).toBeUndefined();
    expect(
      validateRegistrationAnswers(
        [{ key: "full_name", label: "Name", type: "text", required: true }],
        { full_name: "Existing" },
      ).ok,
    ).toBe(true);
  });
  it("persists organizer-required KSCA configuration without requiring FIDE or AICF", () => {
    const added = addField([], "player_federation_ids");
    const edited = updateFieldConfig(added.fields, added.added.id, {
      requiredIds: { ksca_id: true },
    });
    const saved = JSON.parse(JSON.stringify(toDescriptors(edited)));
    const restored = toDescriptors(fromDescriptors(saved));
    expect(restored[0]?.config?.requiredIds).toEqual({ ksca_id: true });
    expect(validateRegistrationAnswers(restored, {}).ok).toBe(false);
    const key = restored[0]?.key;
    if (!key) throw new Error("Missing restored federation field");
    const result = validateRegistrationAnswers(restored, { [key]: { ksca_id: "KSCA-1234" } });
    expect(result.ok).toBe(true);
    expect(result.answers[key]).toEqual({ ksca_id: "KSCA-1234" });
  });
});
