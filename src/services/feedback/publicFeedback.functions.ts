// Public, anonymous feedback surfaces.
//
// Every read and write goes through the tightly scoped SECURITY DEFINER RPCs
// from migration 20261020000100 (fixed search_path, revoked from public,
// granted to anon). There are no anon SELECT policies on the feedback tables,
// so unpublished forms and private responses can never leak through the Data
// API. Eligibility is enforced inside the RPCs — the UI only reflects it.

import { createServerFn } from "@tanstack/react-start";
import { anonClient } from "@/services/events/loadPublicEvent.server";
import type { FeedbackDisplayOptions, FeedbackField } from "@/lib/feedback/fields";
import {
  feedbackInvitationSchema,
  publicFeedbackFormSchema,
  submitFeedbackSchema,
} from "./feedbackForms.schema";

export interface PublicFeedbackInvitation {
  available: boolean;
  token?: string;
  title?: string;
}

/**
 * Whether a public event/tournament page should offer the feedback card.
 * Returns { available: false } for closed forms and targets whose
 * lifecycle has not finished — never throws for a missing form.
 */
export const getPublicFeedbackInvitation = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => feedbackInvitationSchema.parse(data))
  .handler(async ({ data }): Promise<PublicFeedbackInvitation> => {
    const supabase = anonClient();
    const { data: result, error } = await supabase.rpc("public_feedback_invitation", {
      _kind: data.kind,
      _slug: data.slug,
    });
    if (error) return { available: false };
    return result as PublicFeedbackInvitation;
  });

export interface PublicFeedbackForm {
  token: string;
  title: string;
  description: string | null;
  thank_you_message: string | null;
  is_anonymous: boolean;
  fields: FeedbackField[];
  /** Present once migration 20261021000000 is applied; defaults otherwise. */
  display_options?: Partial<FeedbackDisplayOptions> | null;
}

/** The published form definition for its public token, or null when closed. */
export const getPublicFeedbackForm = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => publicFeedbackFormSchema.parse(data))
  .handler(async ({ data }): Promise<PublicFeedbackForm | null> => {
    const supabase = anonClient();
    const { data: result, error } = await supabase.rpc("public_get_feedback_form", {
      _token: data.token,
    });
    if (error || !result) return null;
    // The RPC does not echo the token; submissions need it.
    return { ...(result as Omit<PublicFeedbackForm, "token">), token: data.token };
  });

/**
 * The published form for an event/tournament slug, so shared links can name
 * the target instead of exposing the token. Resolves the token through the
 * invitation RPC, then reads the form through the same token RPC.
 */
export const getPublicFeedbackFormBySlug = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => feedbackInvitationSchema.parse(data))
  .handler(async ({ data }): Promise<PublicFeedbackForm | null> => {
    const supabase = anonClient();
    const { data: invitation, error } = await supabase.rpc("public_feedback_invitation", {
      _kind: data.kind,
      _slug: data.slug,
    });
    const token = (invitation as PublicFeedbackInvitation | null)?.token;
    if (error || !token) return null;
    const { data: result, error: formError } = await supabase.rpc("public_get_feedback_form", {
      _token: token,
    });
    if (formError || !result) return null;
    return { ...(result as Omit<PublicFeedbackForm, "token">), token };
  });

export interface SubmitFeedbackResult {
  ok: boolean;
  /** True when the same respondent already submitted (idempotent retry). */
  duplicate?: boolean;
  error?: string;
}

/**
 * Validates the answers against the live form inside the RPC
 * (required fields, per-type checks, unknown keys rejected) and stores the
 * submission. Dedupe is idempotent: a repeat submit with the same
 * respondent/client token returns the existing submission instead of failing.
 */
export const submitFeedbackResponse = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => submitFeedbackSchema.parse(data))
  .handler(async ({ data }): Promise<SubmitFeedbackResult> => {
    const supabase = anonClient();
    const { data: result, error } = await supabase.rpc("public_submit_feedback", {
      _token: data.token,
      _answers: data.answers,
      _client_token: data.clientToken ?? null,
    });
    if (error) return { ok: false, error: error.message };
    // The RPC returns submission_id/duplicate, not the UI's `ok` flag.
    // Both a fresh save and an idempotent retry confirm a stored response.
    const saved = result as { submission_id?: string | null; duplicate?: boolean } | null;
    if (!saved?.submission_id) {
      return { ok: false, error: "Could not confirm your feedback was saved. Please try again." };
    }
    return { ok: true, duplicate: saved.duplicate === true };
  });
