// Phase 5.4 — server-side resolution of the app's public base URL.
//
// Notification payloads carry absolute links (e.g. the registration tracking
// URL). The host is never hardcoded: it comes from configuration, or from the
// platform-provided deployment host as a fallback.

import { getRequestHeader, getRequestUrl } from "@tanstack/react-start/server";

import { paymentUploadPath, registrationStatusPath } from "@/lib/registration/public-link";

function normalizeBase(value: string | undefined | null): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withScheme.replace(/\/+$/, "");
}

function isSafeHost(host: string): boolean {
  // Reject empty, multi-value (`a, b`) and structurally invalid hosts.
  return /^[a-z0-9.-]+(:\d+)?$/i.test(host);
}

/**
 * Origin of the trusted incoming server request, or `null` when there is no
 * request context (build/prerender/tests) or the host cannot be trusted.
 *
 * Only the platform-provided forwarded host/proto headers and the request URL
 * are consulted — never a query parameter, a body field or `Referer`. Only
 * https origins are returned, so a public URL never silently degrades to http.
 */
export function resolveRequestOrigin(): string | null {
  let host: string | null = null;
  let proto: string | null = null;
  try {
    const forwardedHost = getRequestHeader("x-forwarded-host");
    const plainHost = getRequestHeader("host");
    host = (forwardedHost ?? plainHost ?? "").split(",")[0]?.trim() || null;
    proto = (getRequestHeader("x-forwarded-proto") ?? "").split(",")[0]?.trim() || null;
    if (!host || !proto) {
      const url = getRequestUrl();
      host = host ?? url.host;
      proto = proto ?? url.protocol.replace(/:$/, "");
    }
  } catch {
    return null;
  }
  if (!host || !isSafeHost(host)) return null;
  if ((proto ?? "").toLowerCase() !== "https") return null;
  return `https://${host}`;
}

/**
 * Public origin of the app, or `null` when it cannot be safely determined.
 *
 * Precedence: an explicit `APP_BASE_URL` (or the other configured overrides)
 * wins; otherwise the origin is derived from the trusted incoming request, so
 * the current deployment host works without any configuration.
 */
export function resolveAppBaseUrl(): string | null {
  return (
    normalizeBase(process.env["APP_BASE_URL"]) ??
    normalizeBase(process.env["VITE_APP_BASE_URL"]) ??
    normalizeBase(process.env["VERCEL_PROJECT_PRODUCTION_URL"]) ??
    normalizeBase(process.env["VERCEL_URL"]) ??
    resolveRequestOrigin()
  );
}

/**
 * Absolute registration tracking URL for a registration's public token.
 * Returns `null` when no base URL is configured, so the notification payload
 * simply omits the link instead of shipping a broken one.
 */
export function buildRegistrationTrackingUrl(token: string | null | undefined): string | null {
  if (!token) return null;
  const base = resolveAppBaseUrl();
  return base ? `${base}${registrationStatusPath(token)}` : null;
}

/**
 * Absolute link that reopens the registration at the payment step, so a
 * re-upload request points at the upload screen rather than the status page.
 */
export function buildPaymentUploadUrl(
  formToken: string | null | undefined,
  registrationToken: string | null | undefined,
): string | null {
  if (!formToken || !registrationToken) return null;
  const base = resolveAppBaseUrl();
  return base ? `${base}${paymentUploadPath(formToken, registrationToken)}` : null;
}
