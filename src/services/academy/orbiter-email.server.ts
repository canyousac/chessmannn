import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveAppBaseUrl } from "@/lib/notifications/app-base-url.server";
import { sendResendEmail } from "@/lib/email/resend.server";
import {
  orbiterEmailIdempotencyKey,
  renderOrbiterEmail,
  type OrbiterEmailDelivery,
  type OrbiterEmailKind,
} from "./orbiter-email";

interface Target {
  eventId?: string | null;
  tournamentId?: string | null;
}

/** Names come from the academy's own records (caller RLS), never from the client. */
async function resolveTargetNames(
  supabase: SupabaseClient,
  academyId: string,
  targets: Target[],
): Promise<{ eventNames: string[]; tournamentNames: string[] }> {
  const eventIds = targets.map((t) => t.eventId).filter((id): id is string => Boolean(id));
  const tournamentIds = targets
    .map((t) => t.tournamentId)
    .filter((id): id is string => Boolean(id));
  const [events, tournaments] = await Promise.all([
    eventIds.length
      ? supabase.from("events").select("name").eq("organization_id", academyId).in("id", eventIds)
      : Promise.resolve({ data: [] as { name: string }[] }),
    tournamentIds.length
      ? supabase
          .from("tournaments")
          .select("name")
          .eq("organization_id", academyId)
          .in("id", tournamentIds)
      : Promise.resolve({ data: [] as { name: string }[] }),
  ]);
  if (("error" in events && events.error) || ("error" in tournaments && tournaments.error)) {
    throw new Error("Could not resolve assigned event or tournament names.");
  }
  const names = (rows: unknown) =>
    ((rows as { name: string | null }[] | null) ?? [])
      .map((r) => r.name ?? "")
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
  return { eventNames: names(events.data), tournamentNames: names(tournaments.data) };
}

export async function deliverOrbiterEmail(input: {
  supabase: SupabaseClient;
  academyId: string;
  academyName: string;
  userId: string;
  email: string;
  displayName: string | null;
  kind: OrbiterEmailKind;
  temporaryPassword: string | null;
  targets: Target[];
  idempotencyKey?: string;
  contactOnly?: boolean;
  needsPasswordSetup?: boolean;
  setupUrl?: string | null;
  signInEmail?: string | null;
}): Promise<OrbiterEmailDelivery> {
  try {
    const { eventNames, tournamentNames } = await resolveTargetNames(
      input.supabase,
      input.academyId,
      input.targets,
    );
    const base = resolveAppBaseUrl() ?? "https://chessmanager.in";
    const rendered = renderOrbiterEmail({
      kind: input.kind,
      email: input.email,
      displayName: input.displayName,
      academyName: input.academyName,
      loginUrl: `${base}/auth`,
      contactOnly: input.contactOnly,
      needsPasswordSetup: input.needsPasswordSetup,
      setupUrl: input.setupUrl ?? null,
      signInEmail: input.signInEmail ?? null,
      temporaryPassword: input.kind === "credentials" ? input.temporaryPassword : null,
      eventNames,
      tournamentNames,
    });
    const outcome = await sendResendEmail({
      to: input.email,
      ...rendered,
      idempotencyKey:
        input.idempotencyKey ?? orbiterEmailIdempotencyKey(input.userId, input.kind, input.targets),
    });
    return outcome.status === "accepted"
      ? { status: "accepted", kind: input.kind, messageId: outcome.messageId }
      : { status: outcome.status, kind: input.kind, error: outcome.error };
  } catch {
    return { status: "failed", kind: input.kind, error: "The email could not be prepared." };
  }
}
