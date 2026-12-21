// WhatsApp opt-out persistence + suppression gate (server-only).
//
// Writes go through the SECURITY DEFINER RPC `whatsapp_record_opt_out`
// (idempotent preference upsert + append-only audit event). Reads go through
// `whatsapp_contact_opted_out`, which is org-scoped.
//
// Logging discipline: never log tokens, secrets or message bodies beyond the
// matched opt-out command.

import type { DetectedOptOut } from "@/lib/notifications/whatsapp/optOut";

export interface WhatsAppOptOutRpcClient {
  rpc(
    fn: string,
    params: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface RecordOptOutsResult {
  detected: number;
  recorded: number;
  failures: number;
}

/**
 * Persists every detected opt-out. Never throws: a storage failure must not
 * make Meta retry forever.
 */
export async function recordWhatsAppOptOuts(
  client: WhatsAppOptOutRpcClient,
  optOuts: readonly DetectedOptOut[],
): Promise<RecordOptOutsResult> {
  let recorded = 0;
  let failures = 0;

  for (const optOut of optOuts) {
    console.info("[WhatsApp opt-out] command detected", {
      keyword: optOut.matchedKeyword,
      phoneNumberId: optOut.phoneNumberId,
      digits: optOut.contactPhoneNumber.length,
      countryCode: optOut.contactPhoneNumber.slice(0, 2),
    });
    try {
      const { error } = await client.rpc("whatsapp_record_opt_out", {
        _phone_number_id: optOut.phoneNumberId,
        _contact_phone_number: optOut.contactPhoneNumber,
        _matched_keyword: optOut.matchedKeyword,
        _message_text: optOut.messageText,
      });
      if (error) {
        failures += 1;
        console.error("[WhatsApp opt-out] preference update failed", { reason: error.message });
        continue;
      }
      recorded += 1;
      console.info("[WhatsApp opt-out] contact preference updated", {
        keyword: optOut.matchedKeyword,
      });
    } catch {
      failures += 1;
    }
  }

  return { detected: optOuts.length, recorded, failures };
}

/**
 * The suppression gate. Fail-CLOSED is not applied to infrastructure errors
 * (an outage must not silently block every send). Strictly org-scoped: only an
 * OPTED_OUT row for THIS organization + business number suppresses a send;
 * unattributed opt-outs never leak across tenants.
 */
export async function isWhatsAppContactOptedOut(
  client: WhatsAppOptOutRpcClient,
  organizationId: string,
  whatsappPhoneNumberId: string,
  contactPhoneNumber: string,
): Promise<boolean> {
  try {
    const { data, error } = await client.rpc("whatsapp_contact_opted_out", {
      _organization_id: organizationId,
      _phone_number_id: whatsappPhoneNumberId,
      _contact_phone_number: contactPhoneNumber,
    });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/** Minimal structural view of the PostgREST query builder used below. */
interface OptOutRowsFilter extends PromiseLike<{ data: unknown[] | null; error: unknown }> {
  eq(column: string, value: unknown): OptOutRowsFilter;
  in(column: string, values: readonly unknown[]): OptOutRowsFilter;
  order(column: string, options: { ascending: boolean }): OptOutRowsFilter;
}

export interface WhatsAppOptOutQueryClient {
  from(table: string): { select(columns: string): OptOutRowsFilter };
}

export interface ScreenedRecipient {
  phone: string;
  /** Keyword that caused the opt-out ("STOP", "UNSUBSCRIBE", …) when known. */
  matchedKeyword: string | null;
}

export interface ScreenRecipientsResult {
  eligible: string[];
  excluded: ScreenedRecipient[];
}

/** PostgREST `in(...)` lists must stay short enough for a URL. */
const SCREEN_CHUNK = 200;

/**
 * CHECK 1 (batched) — import-time filter for a whole uploaded list.
 *
 * Reads the SAME org-scoped preference rows as `whatsapp_contact_opted_out`,
 * but in one query per 200 numbers instead of one per number, and enriches
 * each exclusion with the matched keyword from the existing audit table so the
 * organizer sees a human reason. Strictly scoped to
 * (organization_id, whatsapp_phone_number_id, contact_phone_number) — a null
 * organization row can never match because organization_id is filtered by
 * equality. Read-only; no schema change.
 */
export async function screenOptedOutRecipients(
  client: WhatsAppOptOutQueryClient,
  organizationId: string,
  whatsappPhoneNumberId: string,
  recipients: readonly string[],
): Promise<ScreenRecipientsResult> {
  const unique = [...new Set(recipients)];
  if (unique.length === 0 || !organizationId || !whatsappPhoneNumberId) {
    return { eligible: [...unique], excluded: [] };
  }

  const optedOut = new Set<string>();
  const keywords = new Map<string, string>();

  for (let index = 0; index < unique.length; index += SCREEN_CHUNK) {
    const chunk = unique.slice(index, index + SCREEN_CHUNK);

    const prefs = await client
      .from("whatsapp_contact_preferences")
      .select("contact_phone_number, consent_status, opted_out_at")
      .eq("organization_id", organizationId)
      .eq("whatsapp_phone_number_id", whatsappPhoneNumberId)
      .in("contact_phone_number", chunk);

    if (prefs.error) {
      // Infrastructure failure must not silently block a campaign: the
      // mandatory pre-send gate still runs for every recipient.
      console.error("[WhatsApp opt-out] import screen failed", { chunk: chunk.length });
      continue;
    }

    for (const row of (prefs.data ?? []) as Record<string, unknown>[]) {
      const phone = String(row["contact_phone_number"] ?? "");
      if (row["consent_status"] === "OPTED_OUT" || row["opted_out_at"]) optedOut.add(phone);
    }

    const hits = chunk.filter((phone) => optedOut.has(phone));
    if (hits.length === 0) continue;

    const events = await client
      .from("whatsapp_opt_out_events")
      .select("contact_phone_number, matched_keyword, created_at")
      .eq("organization_id", organizationId)
      .eq("whatsapp_phone_number_id", whatsappPhoneNumberId)
      .in("contact_phone_number", hits)
      .order("created_at", { ascending: false });

    if (events.error) continue;
    for (const row of (events.data ?? []) as Record<string, unknown>[]) {
      const phone = String(row["contact_phone_number"] ?? "");
      const keyword = row["matched_keyword"] ? String(row["matched_keyword"]) : "";
      if (phone && keyword && !keywords.has(phone)) keywords.set(phone, keyword.toUpperCase());
    }
  }

  return {
    eligible: unique.filter((phone) => !optedOut.has(phone)),
    excluded: unique
      .filter((phone) => optedOut.has(phone))
      .map((phone) => ({ phone, matchedKeyword: keywords.get(phone) ?? null })),
  };
}

/**
 * CHECK 1 — import-time filter. Returns the eligible recipients plus the
 * numbers excluded because they opted out. Shared by any future bulk upload.
 */
export async function filterOptedOutRecipients(
  client: WhatsAppOptOutRpcClient,
  organizationId: string,
  whatsappPhoneNumberId: string,
  recipients: readonly string[],
): Promise<{ eligible: string[]; excluded: string[] }> {
  const eligible: string[] = [];
  const excluded: string[] = [];
  for (const phone of recipients) {
    if (await isWhatsAppContactOptedOut(client, organizationId, whatsappPhoneNumberId, phone)) {
      excluded.push(phone);
    } else {
      eligible.push(phone);
    }
  }
  return { eligible, excluded };
}
