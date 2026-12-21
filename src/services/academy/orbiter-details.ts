import { z } from "zod";
import { normalizeEmail } from "./orbiter-management";
import type { OrbiterEmailDelivery } from "./orbiter-email";

/** Contact details never identify or reassign an Auth account. */
export const orbiterDetailsSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().transform(normalizeEmail).pipe(z.email().max(254)),
  displayName: z.string().trim().max(120).nullable(),
});

/** Admin-authorized link of an Arbiter's access to an existing account on Save. */
export const linkExistingAccountSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().transform(normalizeEmail).pipe(z.email().max(254)),
});

export interface OrbiterContact {
  user_id: string;
  email: string;
  display_name: string | null;
  revision: number;
}

/** Conflict kinds reported by academy_update_orbiter_details (Postgres HINT). */
export type DetailsConflict =
  | "existing_account"
  | "existing_record"
  | "contact_conflict"
  | "pending_invite"
  | "ambiguous_identity";

export function classifyDetailsConflict(hint: string | null | undefined): DetailsConflict | null {
  switch (hint) {
    case "existing_account":
    case "existing_record":
    case "contact_conflict":
    case "pending_invite":
    case "ambiguous_identity":
      return hint;
    default:
      return null;
  }
}

/** Only an existing account offers the explicit "give that account access" step. */
export function canOfferExistingAccountLink(conflict: DetailsConflict | null): boolean {
  return conflict === "existing_account";
}

type DetailsSaveInput = { userId: string; email: string; displayName: string | null };
type DetailsSaveResult =
  | { conflict: "existing_account"; email: string }
  | { conflict: null; associated?: boolean; emailDelivery?: OrbiterEmailDelivery };
type AccountLinkResult = { ok: boolean; message: string; emailDelivery?: OrbiterEmailDelivery };

/** One pending Save action; each call retains its independent server authorization. */
export async function saveOrbiterDetailsWithExistingAccount(
  input: DetailsSaveInput,
  saveDetails: (input: DetailsSaveInput) => Promise<DetailsSaveResult>,
  linkAccount: (input: { userId: string; email: string }) => Promise<AccountLinkResult>,
) {
  const result = await saveDetails(input);
  if (result.conflict === "existing_account") {
    const linked = await linkAccount({ userId: input.userId, email: result.email });
    if (!linked.ok) throw new Error(linked.message);
    return { message: linked.message, emailDelivery: linked.emailDelivery };
  }
  return {
    message: result.associated
      ? "Arbiter details saved. Existing account associated; access history and sign-in credentials preserved."
      : "Arbiter details saved. Sign-in account and access unchanged.",
    emailDelivery: result.emailDelivery,
  };
}

export type LinkExistingAccountResult =
  | { state: "linked"; userId: string; added: number; skipped: number; staffRole?: string | null }
  | { state: "existing_record"; userId: string; recordId: string }
  | { state: "already_staff"; userId: string; role: string }
  | { state: "same_account"; userId: string }
  | { state: "no_account" };

/** Organizer-facing outcome text; never reveals more than the admin already asked about. */
export function describeLinkResult(result: LinkExistingAccountResult): {
  ok: boolean;
  message: string;
} {
  switch (result.state) {
    case "linked":
      if (result.staffRole)
        return {
          ok: true,
          message: `Arbiter details saved and linked to the existing account. Its ${result.staffRole} role here is unchanged.`,
        };
      return {
        ok: true,
        message:
          result.added === 0
            ? "That account is now an Arbiter here. It already had all of these assignments."
            : `Access given to the existing account (${result.added} assignment${
                result.added === 1 ? "" : "s"
              } added). Their sign-in email, password and other roles are unchanged.`,
      };
    case "already_staff":
      return {
        ok: false,
        message: `That account is already ${
          result.role === "owner"
            ? "the owner"
            : `a${result.role === "admin" ? "n" : ""} ${result.role}`
        } of this academy and has full access. Nothing was changed.`,
      };
    case "existing_record":
      return {
        ok: false,
        message:
          "That account already has its own Arbiter record in this academy. Open that Arbiter to change its assignments. Nothing was changed.",
      };
    case "same_account":
      return { ok: true, message: "This is already the Arbiter's own sign-in email." };
    case "no_account":
      return {
        ok: false,
        message: "No account uses this email any more. Save the details again instead.",
      };
  }
}
