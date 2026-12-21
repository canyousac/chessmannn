import { z } from "zod";
import { FIDE_ID_PATTERN, MANUAL_ID_PATTERN } from "@/lib/player-lookup/query";

export const FEDERATION_IDS = ["fide_id", "aicf_id", "ksca_id"] as const;
export type FederationIdKey = (typeof FEDERATION_IDS)[number];
export const FEDERATION_ID_LABELS = {
  fide_id: "FIDE ID",
  aicf_id: "AICF ID",
  ksca_id: "KSCA ID",
} as const;

export function identifierSchema(key: FederationIdKey) {
  return z
    .string()
    .trim()
    .max(key === "fide_id" ? 10 : 30)
    .regex(
      key === "fide_id" ? FIDE_ID_PATTERN : MANUAL_ID_PATTERN,
      key === "fide_id"
        ? "FIDE ID must be a positive number of up to 10 digits"
        : `${FEDERATION_ID_LABELS[key]} must contain 3–30 letters, digits, / or -`,
    );
}

export const nullableIdentifier = (key: FederationIdKey) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? null : value),
    identifierSchema(key).nullable().optional(),
  );

export function federationIdsSchema(required: Partial<Record<FederationIdKey, boolean>> = {}) {
  return z
    .object({
      fide_id: nullableIdentifier("fide_id"),
      aicf_id: nullableIdentifier("aicf_id"),
      ksca_id: nullableIdentifier("ksca_id"),
    })
    .strict()
    .superRefine((value, ctx) => {
      for (const key of FEDERATION_IDS) {
        if (required[key] && !value[key]) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `${FEDERATION_ID_LABELS[key]} is required`,
          });
        }
      }
    });
}
