/**
 * Pure Arbiter access email content (no I/O). Passwords are never rendered:
 *  - "credentials": legacy new-account variant — secure password setup.
 *  - "access": an EXISTING account — access notice, never any credential.
 *  - "added": an existing Arbiter gained ADDITIONAL events/tournaments; lists
 *    only the newly granted ones, never any credential.
 */

import { emailList, emailParagraph, renderEmailShell } from "./orbiter-email-layout";

export type OrbiterEmailKind = "credentials" | "access" | "added" | "corrected" | "setup";

export interface OrbiterEmailInput {
  kind: OrbiterEmailKind;
  email: string;
  displayName?: string | null;
  academyName: string;
  loginUrl: string;
  /** Legacy input accepted for compatibility, but never rendered. */
  temporaryPassword?: string | null;
  contactOnly?: boolean;
  needsPasswordSetup?: boolean;
  eventNames: string[];
  tournamentNames: string[];
  /** "setup" only: single-use, expiring Auth recovery link. Never a password. */
  setupUrl?: string | null;
  /** "setup" only: the unchanged Auth sign-in email to use afterwards. */
  signInEmail?: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Public shape returned to the admin UI. */
export interface OrbiterEmailDelivery {
  status: "accepted" | "failed" | "not_configured";
  kind: OrbiterEmailKind;
  error?: string;
  messageId?: string;
  /** Present for contact corrections: how initial setup status was judged. */
  setupStatus?: "pending" | "complete" | "unknown";
  /** Setup invitations only: whether the Auth sign-in email now equals the contact. */
  signInEmailUpdated?: boolean;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const listHtml = (title: string, names: string[]) =>
  emailList(escapeHtml(title), names.map(escapeHtml));

const listText = (title: string, names: string[]) =>
  names.length === 0 ? "" : `\n${title}:\n${names.map((n) => `  - ${n}`).join("\n")}\n`;

export function renderOrbiterEmail(input: OrbiterEmailInput): RenderedEmail {
  if (input.kind === "setup") return renderSetupEmail(input);
  const isNew = input.kind === "credentials";
  const greeting = input.displayName?.trim() ? `Hi ${input.displayName.trim()},` : "Hi,";
  const isAdded = input.kind === "added";
  const subject = isNew
    ? "Your ChessManager Arbiter access"
    : isAdded
      ? "New Arbiter access granted in ChessManager"
      : input.kind === "corrected"
        ? "Your ChessManager Arbiter contact details were corrected"
        : "Arbiter access assigned in ChessManager";
  const intro = isNew
    ? `${input.academyName} has created a ChessManager Arbiter account for you.`
    : isAdded
      ? `${input.academyName} has granted you Arbiter access to additional events or tournaments. Your existing access is unchanged.`
      : input.kind === "corrected"
        ? `${input.academyName} has corrected your Arbiter contact details. Your existing assignments and account ownership are unchanged.`
        : `${input.academyName} has assigned you Arbiter access on your existing ChessManager account.`;
  const scope =
    "Your access is restricted to the events and tournaments below, with the permissions the academy granted.";
  const signIn = input.contactOnly
    ? "This is your contact address only. Your existing sign-in account and access ownership have not changed. Sign in with your verified ChessManager account. To change your sign-in email, use the account's verified email-change process; if you cannot sign in, contact the organizer to verify your identity."
    : isNew || input.needsPasswordSetup
      ? "Open ChessManager and use Forgot password with this email address to set your password securely. No password is included in this email."
      : "Sign in with your existing ChessManager email and password. Your password has not been changed.";

  const heading = isNew
    ? "Your Arbiter Access"
    : isAdded
      ? "New Arbiter Access"
      : input.kind === "corrected"
        ? "Contact Details Corrected"
        : "Arbiter Access Assigned";

  const html = renderEmailShell({
    title: escapeHtml(subject),
    preheader: escapeHtml(intro),
    eyebrow: "Arbiter&nbsp;access",
    heading,
    bodyHtml:
      emailParagraph(escapeHtml(greeting)) +
      emailParagraph(escapeHtml(intro)) +
      emailParagraph(escapeHtml(signIn), true) +
      emailParagraph(`Contact email: ${escapeHtml(input.email)}`, true) +
      listHtml("Events", input.eventNames) +
      listHtml("Standalone tournaments", input.tournamentNames) +
      emailParagraph(escapeHtml(scope), true),
    ctaLabel: "Sign&nbsp;in&nbsp;to&nbsp;ChessManager",
    ctaUrl: escapeHtml(input.loginUrl),
    noteTitle: "Security notice",
    noteHtml: `chessmanager.in will never ask for your password by email. For access or sign-in help, contact ${escapeHtml(input.academyName)}, the organizer who granted your access. If you did not expect this email, you can ignore it.`,
    footerReason: `You&rsquo;re receiving this email because ${escapeHtml(input.academyName)} gave you Arbiter access on chessmanager.in.`,
  });

  const text = [
    greeting,
    "",
    intro,
    signIn,
    `\nContact email: ${input.email}`,
    listText("Events", input.eventNames) +
      listText("Standalone tournaments", input.tournamentNames),
    scope,
    "",
    `Sign in: ${input.loginUrl}`,
    `For access or sign-in help, contact ${input.academyName}, the organizer who granted your access.`,
  ].join("\n");

  return { subject, html, text };
}

/**
 * Stable per user + variant + granted targets, so a retry or a repeated
 * request de-duplicates at the provider. Never includes the password.
 */
export function orbiterEmailIdempotencyKey(
  userId: string,
  kind: OrbiterEmailKind,
  targets: { eventId?: string | null; tournamentId?: string | null }[],
): string {
  const parts = targets
    .map((t) => (t.eventId ? `e:${t.eventId}` : t.tournamentId ? `t:${t.tournamentId}` : ""))
    .filter(Boolean)
    .sort();
  let hash = 2166136261;
  for (const char of parts.join("|")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `orbiter-${kind}:${userId}:${hash.toString(36)}`;
}

export interface AccessTarget {
  eventId?: string | null;
  tournamentId?: string | null;
}

/**
 * Targets in `saved` the Arbiter did NOT already hold through a live grant
 * before the save. Only these are announced; unchanged or permission-only
 * edits produce an empty list (no email). Event and tournament grants are
 * compared separately: a tournament grant never counts as its parent event.
 */
export function newlyGrantedTargets(
  liveBefore: readonly AccessTarget[],
  saved: readonly AccessTarget[],
): AccessTarget[] {
  const key = (t: AccessTarget) =>
    t.eventId ? `e:${t.eventId}` : t.tournamentId ? `t:${t.tournamentId}` : "";
  const held = new Set(liveBefore.map(key));
  const seen = new Set<string>();
  const result: AccessTarget[] = [];
  for (const t of saved) {
    const k = key(t);
    if (!k || held.has(k) || seen.has(k)) continue;
    seen.add(k);
    result.push(t.eventId ? { eventId: t.eventId } : { tournamentId: t.tournamentId ?? null });
  }
  return result;
}

/** Fresh setup invitation to a corrected contact address (initial setup still pending). */
function renderSetupEmail(input: OrbiterEmailInput): RenderedEmail {
  if (!input.setupUrl || !input.signInEmail) throw new Error("Setup link is required.");
  const greeting = input.displayName?.trim() ? `Hi ${input.displayName.trim()},` : "Hi,";
  const subject = "Set up your ChessManager Arbiter account";
  const intro = `${input.academyName} has given you Arbiter access in ChessManager and corrected your contact email. Your account is ready for you to choose a password.`;
  const steps = `Use the button below to choose your password. The link works once and expires soon. Afterwards, sign in with this account email: ${input.signInEmail}`;
  const addresses =
    input.signInEmail === input.email
      ? `Your sign-in email is now this corrected address: ${input.signInEmail}`
      : `Contact email (where this message was sent): ${input.email}. Sign-in email (use this to sign in): ${input.signInEmail}. These are different; your sign-in email has not been changed.`;
  const scope =
    "Your access is restricted to the events and tournaments below, with the permissions the academy granted.";
  const html = renderEmailShell({
    title: escapeHtml(subject),
    preheader: escapeHtml(`${input.academyName} gave you Arbiter access. Choose your password.`),
    eyebrow: "Arbiter&nbsp;access",
    heading: "Set Up Your Account",
    bodyHtml:
      emailParagraph(escapeHtml(greeting)) +
      emailParagraph(escapeHtml(intro)) +
      emailParagraph(escapeHtml(steps), true) +
      emailParagraph(`<strong>${escapeHtml(addresses)}</strong>`) +
      listHtml("Events", input.eventNames) +
      listHtml("Standalone tournaments", input.tournamentNames) +
      emailParagraph(escapeHtml(scope), true),
    ctaLabel: "Choose&nbsp;your&nbsp;password",
    ctaUrl: escapeHtml(input.setupUrl),
    noteTitle: "Security notice",
    noteHtml: `No password is included in this email. If the link has expired, ask ${escapeHtml(input.academyName)} to resend it, or use Forgot password at ${escapeHtml(input.loginUrl)} with ${escapeHtml(input.signInEmail)}. If you did not expect this email, you can ignore it.`,
    footerReason: `You&rsquo;re receiving this email because ${escapeHtml(input.academyName)} gave you Arbiter access on chessmanager.in.`,
  });
  const text = [
    greeting,
    "",
    intro,
    steps,
    addresses,
    listText("Events", input.eventNames) +
      listText("Standalone tournaments", input.tournamentNames),
    scope,
    "",
    `Choose your password: ${input.setupUrl}`,
    `If the link has expired, ask ${input.academyName} to resend it, or use Forgot password at ${input.loginUrl} with ${input.signInEmail}.`,
    "No password is included in this email.",
  ].join("\n");
  return { subject, html, text };
}
