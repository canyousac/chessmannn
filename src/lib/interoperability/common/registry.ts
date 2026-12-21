/**
 * Format registry. Adding a federation format later (TRFX, USCF, ECF) means
 * writing a provider and registering it here — no service changes (ADR-0026).
 */

import type { InteropFormat, TournamentFormatProvider } from "./types";
import { trfProvider } from "../trf";
import { jsonProvider } from "../json";
import { csvProvider } from "../csv";

const PROVIDERS: readonly TournamentFormatProvider[] = [trfProvider, jsonProvider, csvProvider];

const BY_FORMAT = new Map<InteropFormat, TournamentFormatProvider>(
  PROVIDERS.map((p) => [p.format, p]),
);

export function listProviders(): readonly TournamentFormatProvider[] {
  return PROVIDERS;
}

export function getProvider(format: InteropFormat): TournamentFormatProvider {
  const provider = BY_FORMAT.get(format);
  if (!provider) throw new Error(`Unsupported interoperability format: ${format}`);
  return provider;
}

export function isSupportedFormat(value: string): value is InteropFormat {
  return BY_FORMAT.has(value as InteropFormat);
}

export function importableFormats(): InteropFormat[] {
  return PROVIDERS.filter((p) => p.capabilities.import).map((p) => p.format);
}

export function exportableFormats(): InteropFormat[] {
  return PROVIDERS.filter((p) => p.capabilities.export).map((p) => p.format);
}

/** Best-effort format guess from a filename, used by the import UI. */
export function detectFormatFromFilename(filename: string): InteropFormat | null {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (ext === "trf" || ext === "txt") return "trf";
  if (ext === "json") return "json";
  if (ext === "csv") return "csv";
  return null;
}
