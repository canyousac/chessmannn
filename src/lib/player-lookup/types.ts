// Common contract for chess player identifier lookups (FIDE, AICF, KSCA).
// Provider-specific mapping lives in server adapters; the UI only sees this.

export const IDENTIFIER_PROVIDERS = ["fide", "aicf", "ksca"] as const;
export type IdentifierProvider = (typeof IDENTIFIER_PROVIDERS)[number];

export type VerificationStatus = "verified" | "manual";

export interface PlayerLookupResult {
  provider: IdentifierProvider;
  externalId: string;
  name: string;
  federation: string | null;
  title: string | null;
  sex: string | null;
  birthYear: number | null;
  ratings: { standard: number | null; rapid: number | null; blitz: number | null };
  sourceUrl: string | null;
  /** Human label of the authoritative source, e.g. "FIDE rating list". */
  sourceLabel: string;
  verification: "verified";
  /** ISO date the source data was published/imported (rating-list period). */
  lastVerifiedAt: string | null;
}

export type PlayerLookupResponse =
  | {
      status: "ok";
      results: PlayerLookupResult[];
      /** FIDE only: scope of the imported list ("IND" = India-only), when known. */
      coverage?: "IND" | "ALL" | null;
    }
  | { status: "invalid"; message: string }
  | { status: "unavailable"; message: string }
  | { status: "rate_limited"; message: string }
  | { status: "error"; message: string };

export interface ProviderInfo {
  provider: IdentifierProvider;
  label: string;
  /** True only when an authorized data source is wired up. */
  supportsLookup: boolean;
  supportsNameSearch: boolean;
  minQueryLength: number;
  placeholder: string;
  /** Shown when lookup is not available for this provider. */
  unavailableMessage: string | null;
}

export const PROVIDERS: Record<IdentifierProvider, ProviderInfo> = {
  fide: {
    provider: "fide",
    label: "FIDE ID",
    supportsLookup: true,
    supportsNameSearch: true,
    minQueryLength: 3,
    placeholder: "FIDE ID or player name",
    unavailableMessage: null,
  },
  aicf: {
    provider: "aicf",
    label: "AICF ID",
    supportsLookup: false,
    supportsNameSearch: false,
    minQueryLength: 3,
    placeholder: "e.g. 12345KAR2023",
    unavailableMessage:
      "Automatic AICF verification is unavailable. Enter the AICF ID manually; it is not verified.",
  },
  ksca: {
    provider: "ksca",
    label: "KSCA ID",
    supportsLookup: false,
    supportsNameSearch: false,
    minQueryLength: 3,
    placeholder: "Your KSCA ID",
    unavailableMessage:
      "Automatic KSCA verification is unavailable. Enter the KSCA ID manually; it is not verified.",
  },
};

/** Registration-form field keys that map to a smart identifier field. */
const FIELD_KEY_PROVIDER: Record<string, IdentifierProvider> = {
  fide_id: "fide",
  aicf_id: "aicf",
  ksca_id: "ksca",
};

export function providerForFieldKey(key: string): IdentifierProvider | null {
  return FIELD_KEY_PROVIDER[key] ?? null;
}
