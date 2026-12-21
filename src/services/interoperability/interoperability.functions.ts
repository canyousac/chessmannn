/**
 * Interoperability server functions (Phase 16.3, ADR-0026).
 *
 * Export reads the caller's own tournament under RLS and renders it through
 * the format registry. Import and validate are pure text operations: they
 * parse, validate and report — persistence is a separate, explicit step.
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getProvider, snapshotToCanonical } from "@/lib/interoperability";
import type {
  CanonicalTournament,
  ExportOutcome,
  ImportOutcome,
  ValidationReport,
} from "@/lib/interoperability";
import { documentInputSchema, exportRequestSchema } from "./interop.schema";
import { loadOrganizerSnapshot } from "./interop.repo";
import type { SnapshotClient } from "./interop.repo";

export const exportTournamentDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => exportRequestSchema.parse(data))
  .handler(async ({ data, context }): Promise<ExportOutcome> => {
    const snapshot = await loadOrganizerSnapshot(
      context.supabase as unknown as SnapshotClient,
      data.slug,
    );
    const document = snapshotToCanonical(snapshot);
    return getProvider(data.format).export(document, {
      datasets: data.datasets,
      filenameStem: data.filenameStem ?? snapshot.tournament.slug,
    });
  });

/** Canonical document for the caller's tournament, without rendering a file. */
export const getCanonicalDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => exportRequestSchema.pick({ slug: true }).parse(data))
  .handler(async ({ data, context }): Promise<CanonicalTournament> => {
    const snapshot = await loadOrganizerSnapshot(
      context.supabase as unknown as SnapshotClient,
      data.slug,
    );
    return snapshotToCanonical(snapshot);
  });

export const validateTournamentDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => documentInputSchema.parse(data))
  .handler(async ({ data }): Promise<ValidationReport> =>
    getProvider(data.format).validate(data.content),
  );

export const importTournamentDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => documentInputSchema.parse(data))
  .handler(async ({ data }): Promise<ImportOutcome> =>
    getProvider(data.format).import(data.content),
  );
