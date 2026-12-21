/**
 * Server-only Resend transport. Reads RESEND_API_KEY / RESEND_FROM_EMAIL inside
 * the call (never at module scope) and never throws: callers branch on the
 * returned outcome. "accepted" means Resend accepted the message for delivery —
 * it is NOT proof the message reached the inbox.
 *
 * Never log request bodies here: they can contain temporary credentials.
 */

export type EmailSendOutcome =
  | { status: "accepted"; messageId: string }
  | { status: "failed"; error: string }
  | { status: "not_configured"; error: string };

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend de-duplicates identical sends with the same key for 24 hours. */
  idempotencyKey: string;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export async function sendResendEmail(
  message: EmailMessage,
  deps: { fetch?: FetchLike; env?: Record<string, string | undefined> } = {},
): Promise<EmailSendOutcome> {
  const env = deps.env ?? process.env;
  const apiKey = env["RESEND_API_KEY"]?.trim();
  const from = env["RESEND_FROM_EMAIL"]?.trim();
  if (!apiKey || !from) {
    return {
      status: "not_configured",
      error: "Email sending is not configured (RESEND_API_KEY and RESEND_FROM_EMAIL are required).",
    };
  }
  const doFetch = deps.fetch ?? ((input, init) => fetch(input, init));
  try {
    const response = await doFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": message.idempotencyKey,
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });
    if (!response.ok) {
      let detail = "";
      try {
        const body = (await response.json()) as { message?: unknown };
        if (typeof body.message === "string") detail = body.message;
      } catch {
        /* non-JSON error body */
      }
      // Status + provider message only; the request body is never logged.
      console.error(`[email] Resend rejected the message [${response.status}] ${detail}`);
      return {
        status: "failed",
        error: `The email provider rejected the message (${response.status})${detail ? `: ${detail}` : ""}.`,
      };
    }
    const body = (await response.json().catch(() => null)) as { id?: unknown } | null;
    if (!body || typeof body.id !== "string" || body.id === "") {
      return { status: "failed", error: "The email provider did not confirm the message." };
    }
    return { status: "accepted", messageId: body.id };
  } catch (error) {
    console.error("[email] Resend request failed", error instanceof Error ? error.name : "error");
    return { status: "failed", error: "Could not reach the email provider." };
  }
}
