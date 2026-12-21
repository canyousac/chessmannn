import {
  IMPLEMENTED_PLAYOFF_TYPES,
  PLAYOFF_TYPES,
  PLAYOFF_TYPE_LABELS,
  type PlayoffType,
} from "./playoffs.types";

/**
 * Playoff provider capability registry (Phase 14.3.1).
 *
 * Capacity is a PROPERTY OF THE CONFIGURED PROVIDER, never a hard-coded rule
 * inside the requirement evaluation. Adding a provider — or widening an
 * existing one — is a data change here; no evaluation, repository or UI code
 * needs to be touched.
 */
export interface PlayoffProviderCapabilities {
  provider: PlayoffType;
  label: string;
  /** Smallest field the provider can build a draw for. */
  minPlayers: number;
  /** Largest field the provider can build a draw for. */
  maxPlayers: number;
  /** False while the provider exists in the schema but has no draw engine yet. */
  supportsAutomaticDraft: boolean;
}

const CAPABILITIES: Record<PlayoffType, PlayoffProviderCapabilities> = {
  single_elimination: {
    provider: "single_elimination",
    label: PLAYOFF_TYPE_LABELS.single_elimination,
    minPlayers: 2,
    maxPlayers: 8,
    supportsAutomaticDraft: true,
  },
  double_elimination: {
    provider: "double_elimination",
    label: PLAYOFF_TYPE_LABELS.double_elimination,
    minPlayers: 2,
    maxPlayers: 16,
    supportsAutomaticDraft: false,
  },
  round_robin: {
    provider: "round_robin",
    label: PLAYOFF_TYPE_LABELS.round_robin,
    minPlayers: 3,
    maxPlayers: 10,
    supportsAutomaticDraft: false,
  },
  armageddon: {
    provider: "armageddon",
    label: PLAYOFF_TYPE_LABELS.armageddon,
    minPlayers: 2,
    maxPlayers: 2,
    supportsAutomaticDraft: false,
  },
};

/** Provider used when a tournament has no playoff configured yet. */
export const DEFAULT_PLAYOFF_PROVIDER: PlayoffType = IMPLEMENTED_PLAYOFF_TYPES[0];

export function getPlayoffProvider(provider?: PlayoffType | null): PlayoffProviderCapabilities {
  return (
    CAPABILITIES[provider ?? DEFAULT_PLAYOFF_PROVIDER] ?? CAPABILITIES[DEFAULT_PLAYOFF_PROVIDER]
  );
}

/** Every provider, in declaration order — used by the configuration review UI. */
export function listPlayoffProviders(): PlayoffProviderCapabilities[] {
  return PLAYOFF_TYPES.map((t) => CAPABILITIES[t]);
}

/** Providers that can actually draft the given field size right now. */
export function providersSupporting(playerCount: number): PlayoffProviderCapabilities[] {
  return listPlayoffProviders().filter(
    (p) => p.supportsAutomaticDraft && playerCount >= p.minPlayers && playerCount <= p.maxPlayers,
  );
}
