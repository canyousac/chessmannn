// Phase 5.3 — resolves the delivery log the shared notification service uses.
//
// Server functions and browser code both publish through the same container, so
// the default log is chosen here: the durable Supabase outbox whenever the
// environment exposes a Supabase URL + publishable key, and the in-memory log
// otherwise (unit tests, tooling). No workflow, publisher or service code knows
// which one it got.

import { createClient } from "@supabase/supabase-js";

import { InMemoryDeliveryLog, type NotificationDeliveryLog } from "./delivery";
import { SupabaseNotificationDeliveryLog, type NotificationRpcClient } from "./supabaseDeliveryLog";

function readEnv(name: string): string {
  const fromProcess =
    typeof process !== "undefined" && process.env ? (process.env[name] ?? "") : "";
  if (fromProcess) return fromProcess;
  const meta = import.meta.env as unknown as Record<string, string | undefined>;
  return meta[name] ?? "";
}

function resolveCredentials(): { url: string; key: string } | null {
  const url = readEnv("SUPABASE_URL") || readEnv("VITE_SUPABASE_URL");
  const key =
    readEnv("SUPABASE_PUBLISHABLE_KEY") ||
    readEnv("VITE_SUPABASE_PUBLISHABLE_KEY") ||
    readEnv("VITE_SUPABASE_ANON_KEY");
  return url && key ? { url, key } : null;
}

/** Builds the outbox RPC client, or null when Supabase is not configured. */
export function createDefaultNotificationRpcClient(): NotificationRpcClient | null {
  const credentials = resolveCredentials();
  if (!credentials) return null;

  return createClient(credentials.url, credentials.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as unknown as NotificationRpcClient;
}

/** The delivery log used by the shared service when nothing else is injected. */
export function createDefaultDeliveryLog(): NotificationDeliveryLog {
  const client = createDefaultNotificationRpcClient();
  return client ? new SupabaseNotificationDeliveryLog({ client }) : new InMemoryDeliveryLog();
}
