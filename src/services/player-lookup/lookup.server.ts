// Server-side provider adapters for player identifier lookup. Each adapter
// maps its source into the shared PlayerLookupResult contract.

import type { SupabaseClient } from "@supabase/supabase-js";
import { classifyQuery } from "@/lib/player-lookup/query";
import { fideProfileUrl } from "@/lib/player-lookup/fide-list";
import {
  PROVIDERS,
  type IdentifierProvider,
  type PlayerLookupResponse,
  type PlayerLookupResult,
} from "@/lib/player-lookup/types";

export const MAX_RESULTS = 10;

export interface ProviderAdapter {
  search(query: string): Promise<PlayerLookupResponse>;
}

interface FideRow {
  fide_id: number | string;
  name: string;
  federation: string | null;
  sex: string | null;
  title: string | null;
  std_rating: number | null;
  rapid_rating: number | null;
  blitz_rating: number | null;
  birth_year: number | null;
  list_period: string | null;
}

export function mapFideRow(row: FideRow): PlayerLookupResult {
  const id = String(row.fide_id);
  return {
    provider: "fide",
    externalId: id,
    name: row.name,
    federation: row.federation,
    title: row.title,
    sex: row.sex,
    birthYear: row.birth_year,
    ratings: { standard: row.std_rating, rapid: row.rapid_rating, blitz: row.blitz_rating },
    sourceUrl: fideProfileUrl(id),
    sourceLabel: "FIDE rating list",
    verification: "verified",
    lastVerifiedAt: row.list_period,
  };
}

const FIDE_COLUMNS =
  "fide_id, name, federation, sex, title, std_rating, rapid_rating, blitz_rating, birth_year, list_period";

/** Table missing (migration not applied) or not exposed yet. */
function isMissingSource(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "PGRST204";
}

export function fideAdapter(supabase: SupabaseClient): ProviderAdapter {
  return {
    async search(query) {
      const q = classifyQuery("fide", query);
      if (q.kind === "too_short") return { status: "ok", results: [] };
      if (q.kind === "invalid") return { status: "invalid", message: q.message };

      let builder = supabase.from("fide_rating_list").select(FIDE_COLUMNS).limit(MAX_RESULTS);
      if (q.kind === "id") {
        builder = builder.eq("fide_id", Number(q.value));
      } else {
        for (const token of q.tokens) {
          // Escape LIKE wildcards; tokens are already letters/'/- only.
          builder = builder.ilike("name", `%${token.replace(/[%_\\]/g, "")}%`);
        }
        builder = builder.order("std_rating", { ascending: false, nullsFirst: false });
      }
      const { data, error } = await builder;
      if (error) {
        if (isMissingSource(error.code)) {
          return {
            status: "unavailable",
            message: "FIDE lookup is not set up yet. Enter the FIDE ID manually.",
          };
        }
        console.error("[player-lookup] fide query failed:", error.message);
        return { status: "error", message: "FIDE lookup failed. Try again." };
      }
      const rows = (data ?? []) as FideRow[];
      if (rows.length > 0) return { status: "ok", results: rows.map(mapFideRow) };
      // Empty result: say which list was searched so "not found" is not read
      // as "does not exist internationally". Unknown scope stays null.
      let coverage: "IND" | "ALL" | null = null;
      try {
        const { data: scope, error: scopeError } = await supabase.rpc("fide_active_list_scope");
        if (!scopeError && (scope === "IND" || scope === "ALL")) coverage = scope;
      } catch {
        coverage = null; // scope migration not applied: plain "no match" message
      }
      return { status: "ok", results: [], coverage };
    },
  };
}

/** Adapter for providers without an authorized lookup source. */
export function unavailableAdapter(provider: IdentifierProvider): ProviderAdapter {
  return {
    async search() {
      return {
        status: "unavailable",
        message: PROVIDERS[provider].unavailableMessage ?? "Lookup is not available.",
      };
    },
  };
}

export function adapterFor(
  provider: IdentifierProvider,
  supabase: SupabaseClient,
): ProviderAdapter {
  switch (provider) {
    case "fide":
      return fideAdapter(supabase);
    case "aicf":
    case "ksca":
      return unavailableAdapter(provider);
  }
}

// --- Light per-isolate rate limit (best-effort; protects the DB from bursts).
const WINDOW_MS = 10_000;
const MAX_PER_WINDOW = 30;
const hits = new Map<string, number[]>();

export function rateLimited(key: string, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > MAX_PER_WINDOW;
}
