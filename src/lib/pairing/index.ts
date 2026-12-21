import { DutchSwissProvider } from "./dutch-swiss-provider";
import { PlaceholderProvider } from "./placeholder-provider";
import { RoundRobinProvider } from "./round-robin-provider";
import type { PairingProvider, PairingSystemId } from "./types";

export * from "./types";
export { PlaceholderProvider } from "./placeholder-provider";
export { DutchSwissProvider } from "./dutch-swiss-provider";
export { RoundRobinProvider } from "./round-robin-provider";

/**
 * Provider registry. Swiss tournaments resolve to the FIDE Dutch engine and
 * round robins to the Berger-table engine; only manual pairing falls back to
 * the deterministic placeholder. Swapping providers requires no UI change.
 */
const REGISTRY: Record<PairingSystemId, PairingProvider> = {
  dutch_swiss: DutchSwissProvider,
  round_robin: RoundRobinProvider,
  manual: PlaceholderProvider,
};

export function getPairingProvider(system: string): PairingProvider {
  return REGISTRY[system as PairingSystemId] ?? PlaceholderProvider;
}
