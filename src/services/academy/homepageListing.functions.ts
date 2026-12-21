import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logTechnicalError } from "@/lib/errors/user-error";
import { homepageListingErrorMessage } from "./homepageListing-errors";

export type HomepageSubmissionStatus =
  "pending" | "changes_requested" | "rejected" | "approved" | "withdrawn" | "expired";
export type HomepagePublicationState = "unpublished" | "scheduled" | "published";
export type HomepageAdminBucket =
  "pending" | "changes_requested" | "approved" | "scheduled" | "published" | "rejected" | "expired";

export interface HomepageSubmission {
  id: string;
  target_type?: "tournament" | "event";
  tournament_id: string | null;
  event_id?: string | null;
  can_manage_request?: boolean;
  status: HomepageSubmissionStatus;
  publication_state: HomepagePublicationState;
  requested_at: string;
  reviewed_at: string | null;
  rejection_reason: string | null;
  display_from: string | null;
  display_until: string | null;
  published_at: string | null;
  withdrawn_at: string | null;
  history: { action: string; occurred_at: string; reason?: string | null }[];
}

export interface HomepageAdminListing extends Omit<HomepageSubmission, "history"> {
  target_type?: "tournament" | "event";
  academy_id: string;
  admin_notes: string | null;
  tournament_name?: string | null;
  target_name?: string | null;
  event_id?: string | null;
  slug: string;
  pairing_system?: string | null;
  num_rounds?: number | null;
  tournament_status?: string | null;
  target_status?: string | null;
  is_public: boolean;
  start_date: string | null;
  end_date: string | null;
  venue: string | null;
  city: string | null;
  academy_name: string;
  academy_logo: string | null;
  registration_available: boolean;
  section_count?: number;
  sections?: { name: string; category: string | null }[];
  banner_url?: string | null;
  total_count: number;
}

interface RpcFailure {
  code?: string;
  message: string;
  details?: string;
  hint?: string;
}

interface RpcResult<T> {
  data: T | null;
  error: RpcFailure | null;
}

async function rpc<T>(client: unknown, name: string, args: Record<string, unknown>): Promise<T> {
  const invoke = (
    client as {
      rpc: (functionName: string, parameters: Record<string, unknown>) => Promise<RpcResult<T>>;
    }
  ).rpc;
  const { data, error } = await invoke.call(client, name, args);
  if (error) {
    logTechnicalError(`homepage-listing.${name}`, error);
    const audience = name.startsWith("admin_") ? "admin" : "academy";
    throw new Error(homepageListingErrorMessage(error, undefined, audience));
  }
  return data as T;
}

const tournamentIdSchema = z.object({ tournamentId: z.guid() });
const eventIdSchema = z.object({ eventId: z.guid() });
const submissionIdSchema = z.object({ submissionId: z.guid() });
const adminBucketSchema = z.object({
  bucket: z.enum([
    "pending",
    "changes_requested",
    "approved",
    "scheduled",
    "published",
    "rejected",
    "expired",
  ]),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).max(100_000).default(0),
});

export const getAcademyHomepageSubmission = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<HomepageSubmission | null> => {
    const rows = await rpc<HomepageSubmission[]>(context.supabase, "academy_homepage_submission", {
      _tournament_id: data.tournamentId,
    });
    return rows[0] ?? null;
  });

export const getAcademyEventHomepageSubmission = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<HomepageSubmission | null> => {
    const rows = await rpc<HomepageSubmission[]>(
      context.supabase,
      "academy_event_homepage_submission",
      {
        _event_id: data.eventId,
      },
    );
    return rows[0] ?? null;
  });

export const requestEventHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => eventIdSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<string>(context.supabase, "academy_request_event_homepage_listing", {
      _event_id: data.eventId,
    }),
  );

export const resubmitEventHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => submissionIdSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<null>(context.supabase, "academy_resubmit_event_homepage_listing", {
      _submission_id: data.submissionId,
    }),
  );

export const withdrawEventHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => submissionIdSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<null>(context.supabase, "academy_withdraw_event_homepage_listing", {
      _submission_id: data.submissionId,
    }),
  );

export const requestHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => tournamentIdSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<string>(context.supabase, "academy_request_homepage_listing", {
      _tournament_id: data.tournamentId,
    }),
  );

export const resubmitHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => submissionIdSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<null>(context.supabase, "academy_resubmit_homepage_listing", {
      _submission_id: data.submissionId,
    }),
  );

export const withdrawHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => submissionIdSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<null>(context.supabase, "academy_withdraw_homepage_listing", {
      _submission_id: data.submissionId,
    }),
  );

export const listAdminHomepageListingsCombined = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => adminBucketSchema.parse(data))
  .handler(async ({ data, context }): Promise<HomepageAdminListing[]> => {
    const args = { _bucket: data.bucket, _limit: data.limit, _offset: data.offset };
    try {
      return await rpc<HomepageAdminListing[]>(
        context.supabase,
        "admin_homepage_listings_combined",
        args,
      );
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !error.message.includes("cannot find the expected homepage-listing function or signature")
      ) {
        throw error;
      }
      const legacy = await rpc<HomepageAdminListing[]>(
        context.supabase,
        "admin_homepage_listings",
        args,
      );
      return legacy.map((listing) => ({
        ...listing,
        target_type: "tournament",
        target_name: listing.tournament_name,
        target_status: listing.tournament_status,
      }));
    }
  });

export const listAdminHomepageListings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => adminBucketSchema.parse(data))
  .handler(async ({ data, context }): Promise<HomepageAdminListing[]> =>
    rpc<HomepageAdminListing[]>(context.supabase, "admin_homepage_listings", {
      _bucket: data.bucket,
      _limit: data.limit,
      _offset: data.offset,
    }),
  );

const reviewInputSchema = z.object({
  submissionId: z.guid(),
  decision: z.enum(["changes_requested", "rejected", "approved"]),
  reason: z.string().trim().max(2000).optional().default(""),
  adminNotes: z.string().trim().max(4000).optional().default(""),
});

export const reviewHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => reviewInputSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<null>(context.supabase, "admin_review_homepage_listing", {
      _submission_id: data.submissionId,
      _decision: data.decision,
      _reason: data.reason || null,
      _admin_notes: data.adminNotes || null,
    }),
  );

const publicationInputSchema = z
  .object({
    submissionId: z.guid(),
    action: z.enum(["publish", "schedule", "unpublish"]),
    displayFrom: z.iso.datetime({ offset: true }).nullable().optional().default(null),
    displayUntil: z.iso.datetime({ offset: true }).nullable().optional().default(null),
  })
  .refine(
    (value) =>
      value.action !== "schedule" ||
      (value.displayFrom !== null && value.displayFrom !== undefined),
    { message: "Choose a scheduled publication date.", path: ["displayFrom"] },
  );

export const reviewEventHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => reviewInputSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<null>(context.supabase, "admin_review_event_homepage_listing", {
      _submission_id: data.submissionId,
      _decision: data.decision,
      _reason: data.reason || null,
      _admin_notes: data.adminNotes || null,
    }),
  );

export const publishEventHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => publicationInputSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<null>(context.supabase, "admin_publish_event_homepage_listing", {
      _submission_id: data.submissionId,
      _action: data.action,
      _display_from: data.displayFrom,
      _display_until: data.displayUntil,
    }),
  );

export const getAdminEventHomepageListingHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => submissionIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<HomepageReviewHistoryEntry[]> =>
    rpc<HomepageReviewHistoryEntry[]>(context.supabase, "admin_event_homepage_listing_history", {
      _submission_id: data.submissionId,
    }),
  );

export const publishHomepageListing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => publicationInputSchema.parse(data))
  .handler(async ({ data, context }) =>
    rpc<null>(context.supabase, "admin_publish_homepage_listing", {
      _submission_id: data.submissionId,
      _action: data.action,
      _display_from: data.displayFrom,
      _display_until: data.displayUntil,
    }),
  );

export interface HomepageReviewHistoryEntry {
  id: string;
  action: string;
  actor_user_id: string | null;
  actor_name: string | null;
  occurred_at: string;
  metadata: {
    reason?: string | null;
    display_from?: string | null;
    display_until?: string | null;
    tournament_status?: string | null;
  };
}

export const getAdminHomepageListingHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => submissionIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<HomepageReviewHistoryEntry[]> =>
    rpc<HomepageReviewHistoryEntry[]>(context.supabase, "admin_homepage_listing_history", {
      _submission_id: data.submissionId,
    }),
  );
