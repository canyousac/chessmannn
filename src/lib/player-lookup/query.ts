// Pure query classification/validation shared by client and server.

import { PROVIDERS, type IdentifierProvider } from "./types";

export type ClassifiedQuery =
  | { kind: "id"; value: string }
  | { kind: "name"; value: string; tokens: string[] }
  | { kind: "invalid"; message: string }
  | { kind: "too_short" };

/** FIDE IDs are positive integers (currently up to 9 digits). */
export const FIDE_ID_PATTERN = /^[1-9][0-9]{0,9}$/;

/** Manual IDs for AICF/KSCA: letters, digits, slash, dash; no spaces. */
export const MANUAL_ID_PATTERN = /^[A-Za-z0-9/-]{3,30}$/;

export function isValidIdentifier(provider: IdentifierProvider, value: string): boolean {
  const v = value.trim();
  if (provider === "fide") return FIDE_ID_PATTERN.test(v);
  return MANUAL_ID_PATTERN.test(v);
}

export function classifyQuery(provider: IdentifierProvider, raw: string): ClassifiedQuery {
  const info = PROVIDERS[provider];
  const value = raw.trim().replace(/\s+/g, " ");
  if (value.length < info.minQueryLength) return { kind: "too_short" };
  if (/^\d+$/.test(value)) {
    if (provider === "fide" && !FIDE_ID_PATTERN.test(value)) {
      return { kind: "invalid", message: "FIDE IDs are numbers up to 10 digits." };
    }
    return { kind: "id", value };
  }
  if (!info.supportsNameSearch) {
    return { kind: "invalid", message: `Enter a ${info.label}.` };
  }
  // Name search: letters (any script), spaces, dots, apostrophes, hyphens, commas.
  if (!/^[\p{L}][\p{L} .,'-]*$/u.test(value)) {
    return { kind: "invalid", message: "Use a numeric ID or letters for a name." };
  }
  const tokens = value
    .toLowerCase()
    .split(/[\s,]+/)
    .map((t) => t.replace(/[^\p{L}'-]/gu, ""))
    .filter((t) => t.length > 0)
    .slice(0, 4);
  if (tokens.length === 0 || tokens.join("").length < info.minQueryLength) {
    return { kind: "too_short" };
  }
  return { kind: "name", value, tokens };
}
