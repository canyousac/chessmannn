// Phase 5.8 — persistence for verified WhatsApp delivery-status webhooks.
//
// Server-only. Writes provider statuses through the SECURITY DEFINER RPC
// `whatsapp_record_delivery_status`, which correlates on the WAMID and is
// idempotent (unique (wamid, provider_status)). The existing outbox rows,
// the application DeliveryStatus enum and the send pipeline are untouched.

import type { WhatsAppStatusUpdate } from "@/lib/notifications/whatsapp/webhook";

export interface WhatsAppStatusRpcClient {
  rpc(
    fn: string,
    params: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface RecordedStatus {
  wamid: string;
  status: string;
  inserted: boolean;
  correlated: boolean;
}

export interface RecordStatusesResult {
  received: number;
  recorded: RecordedStatus[];
  failures: number;
}

/**
 * Persists each status update. Never throws: a storage failure must not make
 * Meta retry forever, and the route answers 200 regardless.
 */
export async function recordWhatsAppStatuses(
  client: WhatsAppStatusRpcClient,
  updates: readonly WhatsAppStatusUpdate[],
): Promise<RecordStatusesResult> {
  const recorded: RecordedStatus[] = [];
  let failures = 0;

  for (const update of updates) {
    try {
      const { data, error } = await client.rpc("whatsapp_record_delivery_status", {
        _wamid: update.wamid,
        _provider_status: update.status,
        _recipient_id: update.recipientId,
        _status_at: update.statusAt,
        _error_code: update.errorCode,
        _error_title: update.errorTitle,
        _error_message: update.errorMessage,
        _error_details: update.errorDetails,
        _conversation_id: update.conversationId,
        _pricing_category: update.pricingCategory,
      });

      if (error) {
        failures += 1;
        continue;
      }

      const row = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
      recorded.push({
        wamid: update.wamid,
        status: update.status,
        inserted: row["inserted"] === true,
        correlated: typeof row["delivery_id"] === "string",
      });
    } catch {
      failures += 1;
    }
  }

  return { received: updates.length, recorded, failures };
}
