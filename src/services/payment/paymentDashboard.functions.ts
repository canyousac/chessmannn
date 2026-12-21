// Payments dashboard — server functions (Overview tab of the Payments page).
//
// Two reads, both scoped to the caller's organization through RLS on the
// authenticated client:
//
//   getPaymentsOverview     — one fixed-size aggregate: totals for the current
//                             and previous window, the per-day trend, the
//                             method breakdown, per-tournament / per-event
//                             collected totals, the latest refunds and the
//                             selector options. Payment volume changes the
//                             numbers, never the payload shape.
//   listOrgPaymentsPage     — one page of the transactions table, paginated,
//                             filtered and searched in the database. The
//                             client never loads full payment history.
//
// No new workflow: this file contains no writes. Decisions stay with
// organizer_decide_payment and the refund workflow.

import { createServerFn } from "@tanstack/react-start";

import {
  buildDashboardTrend,
  computeTotals,
  groupAmountsByMethod,
  paymentBucket,
  type DashboardBucket,
  type DashboardPaymentRow,
  type DashboardRefundRow,
  type DashboardTotals,
  type DashboardTrendPoint,
  type MethodSlice,
} from "@/lib/payment/dashboard";
import { organizerPaymentMethodLabel } from "@/lib/payment";
import {
  transactionContextIds,
  transactionContextName,
  type TransactionRegistrationContext,
} from "@/lib/payment/transaction-context";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCurrentOrganization } from "@/services/organization/organizations.functions";

const MIN_DAYS = 7;
const MAX_DAYS = 90;
export const ORG_PAYMENTS_PAGE_SIZES = [10, 25, 50] as const;
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;
const RECENT_REFUND_LIMIT = 5;
const SEARCH_MATCH_LIMIT = 200;

function clampDays(value: number | undefined): number {
  if (!Number.isFinite(value)) return 30;
  return Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(value as number)));
}

function dayIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

interface WindowBounds {
  days: number;
  currentFrom: string;
  currentTo: string;
  previousFrom: string;
}

function windowBounds(days: number): WindowBounds {
  const now = new Date();
  const todayMs = Date.parse(`${dayIso(now)}T00:00:00Z`);
  const currentFrom = new Date(todayMs - (days - 1) * 86_400_000);
  const previousFrom = new Date(todayMs - (2 * days - 1) * 86_400_000);
  return {
    days,
    currentFrom: dayIso(currentFrom),
    currentTo: dayIso(now),
    previousFrom: dayIso(previousFrom),
  };
}

function inWindow(iso: string, from: string, to: string): boolean {
  const key = iso.slice(0, 10);
  return key >= from && key <= to;
}

/** PostgREST `or()` is a mini-language; commas, parens and dots end a term. */
function sanitizeSearch(raw: string): string {
  return raw
    .replace(/[,().]/g, " ")
    .trim()
    .slice(0, 64);
}

// ---------------------------------------------------------------------------
// Overview aggregate
// ---------------------------------------------------------------------------

export interface DashboardTournamentTotal {
  id: string;
  name: string;
  slug: string;
  amount: number;
  count: number;
  refunds: number;
}

export interface DashboardEventTotal {
  id: string;
  name: string;
  amount: number;
  count: number;
  refunds: number;
}

export interface DashboardRecentRefund {
  id: string;
  playerName: string;
  tournamentName: string | null;
  amount: number;
  currency: string;
  status: string;
  createdAt: string;
}

export interface PaymentsOverview {
  range: { days: number; currentFrom: string; currentTo: string };
  /** Organization payment method active flag — the "Accepting payments" chip. */
  acceptingPayments: boolean;
  currency: string;
  totals: DashboardTotals;
  previous: DashboardTotals;
  trend: readonly DashboardTrendPoint[];
  methods: readonly MethodSlice[];
  tournaments: readonly DashboardTournamentTotal[];
  events: readonly DashboardEventTotal[];
  recentRefunds: readonly DashboardRecentRefund[];
  options: {
    tournaments: readonly { id: string; name: string; slug: string }[];
  };
}

interface PaymentDbRow {
  id: string;
  registration_id: string | null;
  tournament_id: string | null;
  status: string;
  amount: number | string;
  currency: string | null;
  method: string | null;
  provider: string | null;
  submitted_at: string;
}

interface RefundDbRow {
  id: string;
  registration_id: string | null;
  tournament_id: string | null;
  amount: number | string;
  currency: string | null;
  status: string;
  created_at: string;
}

interface TournamentDbRow {
  id: string;
  name: string;
  slug: string;
  event_id: string | null;
}

function toNumber(value: number | string | null | undefined): number {
  const n = typeof value === "string" ? Number(value) : (value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export const getPaymentsOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { days?: number; tournamentId?: string | null }) => ({
    days: clampDays(input?.days),
    tournamentId:
      typeof input?.tournamentId === "string" && input.tournamentId !== ""
        ? input.tournamentId
        : null,
  }))
  .handler(async ({ data, context }): Promise<PaymentsOverview> => {
    const supabase = context.supabase as unknown as import("@supabase/supabase-js").SupabaseClient;
    const organization = await getCurrentOrganization(context);
    const bounds = windowBounds(data.days);

    // A selected tournament narrows both reads to that tournament's rows.
    let paymentsQuery = supabase
      .from("registration_payments")
      .select(
        "id, registration_id, tournament_id, status, amount, currency, method, provider, submitted_at",
      )
      .eq("organization_id", organization.id)
      .gte("submitted_at", `${bounds.previousFrom}T00:00:00Z`);
    let refundsQuery = supabase
      .from("registration_payment_refunds")
      .select("id, registration_id, tournament_id, amount, currency, status, created_at")
      .eq("organization_id", organization.id)
      .gte("created_at", `${bounds.previousFrom}T00:00:00Z`);
    if (data.tournamentId) {
      paymentsQuery = paymentsQuery.eq("tournament_id", data.tournamentId);
      refundsQuery = refundsQuery.eq("tournament_id", data.tournamentId);
    }

    const [paymentsResult, refundsResult, tournamentsResult, eventsResult, methodResult] =
      await Promise.all([
        paymentsQuery,
        refundsQuery,
        supabase
          .from("tournaments")
          .select("id, name, slug, event_id")
          .eq("organization_id", organization.id),
        supabase.from("events").select("id, name").eq("organization_id", organization.id),
        supabase
          .from("organization_payment_methods")
          .select("active")
          .eq("organization_id", organization.id)
          .maybeSingle(),
      ]);

    if (paymentsResult.error) throw new Error(paymentsResult.error.message);
    if (refundsResult.error) throw new Error(refundsResult.error.message);
    if (tournamentsResult.error) throw new Error(tournamentsResult.error.message);
    if (eventsResult.error) throw new Error(eventsResult.error.message);
    // A missing settings row just means "not configured yet" — never fatal.

    const paymentRows = (paymentsResult.data ?? []) as unknown as PaymentDbRow[];
    const refundRows = (refundsResult.data ?? []) as unknown as RefundDbRow[];
    const tournaments = (tournamentsResult.data ?? []) as unknown as TournamentDbRow[];
    const events = (eventsResult.data ?? []) as unknown as { id: string; name: string }[];

    const toPayment = (row: PaymentDbRow): DashboardPaymentRow => ({
      status: row.status as DashboardPaymentRow["status"],
      amount: toNumber(row.amount),
      submittedAt: row.submitted_at,
      tournamentId: row.tournament_id,
      method: row.method,
      provider: row.provider,
    });
    const toRefund = (row: RefundDbRow): DashboardRefundRow => ({
      status: row.status,
      amount: toNumber(row.amount),
      createdAt: row.created_at,
      tournamentId: row.tournament_id,
    });

    const currentPayments = paymentRows.filter((row) =>
      inWindow(row.submitted_at, bounds.currentFrom, bounds.currentTo),
    );
    const previousPayments = paymentRows.filter((row) =>
      inWindow(row.submitted_at, bounds.previousFrom, bounds.currentFrom),
    );
    const currentRefunds = refundRows.filter((row) =>
      inWindow(row.created_at, bounds.currentFrom, bounds.currentTo),
    );
    const previousRefunds = refundRows.filter((row) =>
      inWindow(row.created_at, bounds.previousFrom, bounds.currentFrom),
    );

    const totals = computeTotals(currentPayments.map(toPayment), currentRefunds.map(toRefund));
    const previous = computeTotals(previousPayments.map(toPayment), previousRefunds.map(toRefund));
    const trend = buildDashboardTrend(
      currentPayments.map(toPayment),
      currentRefunds.map(toRefund),
      {
        days: bounds.days,
        today: bounds.currentTo,
      },
    );

    const methods = groupAmountsByMethod(currentPayments.map(toPayment), (row) =>
      organizerPaymentMethodLabel({
        provider: row.provider as never,
        method: row.method as never,
      }),
    );

    const tournamentById = new Map(tournaments.map((row) => [row.id, row]));
    const eventById = new Map(events.map((row) => [row.id, row]));

    // Resolve each payment/refund's display context through its registration
    // (event-level entries carry no tournament_id on the payment row).
    const contextRegistrationIds = [
      ...new Set(
        [...currentPayments, ...currentRefunds]
          .map((row) => row.registration_id)
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const registrationsById = new Map<
      string,
      TransactionRegistrationContext & { id: string; full_name: string }
    >();
    if (contextRegistrationIds.length > 0) {
      const { data: registrationRows, error: registrationError } = await supabase
        .from("registrations")
        .select(
          "id, full_name, tournament_id, event_id, registration_forms(tournament_id, event_id)",
        )
        .eq("organization_id", organization.id)
        .in("id", contextRegistrationIds);
      if (registrationError) throw new Error(registrationError.message);
      for (const row of (registrationRows ?? []) as unknown as (TransactionRegistrationContext & {
        id: string;
        full_name: string;
      })[]) {
        registrationsById.set(row.id, row);
      }
    }
    const resolveContext = (tournamentId: string | null, registrationId: string | null) => {
      const ids = transactionContextIds(
        tournamentId,
        registrationId ? registrationsById.get(registrationId) : undefined,
      );
      const tournament = ids.tournamentId ? tournamentById.get(ids.tournamentId) : undefined;
      const eventId = ids.eventId ?? tournament?.event_id ?? null;
      const event = eventId ? eventById.get(eventId) : undefined;
      return { tournament, event };
    };

    // Events tab: every event (its tournaments plus event-level entries).
    // Tournaments tab: standalone tournaments only.
    const byTournament = new Map<string, DashboardTournamentTotal>();
    const byEvent = new Map<string, DashboardEventTotal>();
    const bump = (key: "t" | "e", id: string, name: string, slug: string) => {
      if (key === "e") {
        const entry = byEvent.get(id) ?? { id, name, amount: 0, count: 0, refunds: 0 };
        byEvent.set(id, entry);
        return entry;
      }
      const entry = byTournament.get(id) ?? { id, name, slug, amount: 0, count: 0, refunds: 0 };
      byTournament.set(id, entry);
      return entry;
    };
    const targetFor = (tournamentId: string | null, registrationId: string | null) => {
      const { tournament, event } = resolveContext(tournamentId, registrationId);
      if (event) return bump("e", event.id, event.name, "");
      if (tournament) return bump("t", tournament.id, tournament.name, tournament.slug);
      return bump("t", "unscoped", "Unassigned", "");
    };
    for (const row of currentPayments) {
      if (paymentBucket(row.status as DashboardPaymentRow["status"]) !== "paid") continue;
      const entry = targetFor(row.tournament_id, row.registration_id);
      entry.amount += toNumber(row.amount);
      entry.count += 1;
    }
    for (const row of currentRefunds) {
      if (row.status !== "succeeded") continue;
      targetFor(row.tournament_id, row.registration_id).refunds += 1;
    }

    // Recent refunds: latest first, with player and event/tournament context.
    const recentRefundRows = [...currentRefunds]
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .slice(0, RECENT_REFUND_LIMIT);
    const refundContextName = (row: RefundDbRow): string | null => {
      const { tournament, event } = resolveContext(row.tournament_id, row.registration_id);
      return transactionContextName(event?.name ?? null, tournament?.name ?? null);
    };

    const currency =
      currentPayments.find((row) => typeof row.currency === "string")?.currency ?? "INR";

    return {
      range: {
        days: bounds.days,
        currentFrom: bounds.currentFrom,
        currentTo: bounds.currentTo,
      },
      acceptingPayments: Boolean(
        (methodResult.data as unknown as { active?: boolean } | null)?.active,
      ),
      currency,
      totals,
      previous,
      trend,
      methods,
      tournaments: Object.freeze(
        [...byTournament.values()]
          .map((entry) => ({ ...entry, amount: Math.round(entry.amount * 100) / 100 }))
          .sort((a, b) => b.amount - a.amount),
      ),
      events: Object.freeze(
        [...byEvent.values()]
          .map((entry) => ({ ...entry, amount: Math.round(entry.amount * 100) / 100 }))
          .sort((a, b) => b.amount - a.amount),
      ),
      recentRefunds: Object.freeze(
        recentRefundRows.map((row) => ({
          id: row.id,
          playerName: row.registration_id
            ? (registrationsById.get(row.registration_id)?.full_name ?? "Unknown player")
            : "Unknown player",
          tournamentName: refundContextName(row),
          amount: toNumber(row.amount),
          currency: row.currency ?? "INR",
          status: row.status,
          createdAt: row.created_at,
        })),
      ),
      options: {
        tournaments: Object.freeze(
          tournaments
            .map((row) => ({ id: row.id, name: row.name, slug: row.slug }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        ),
      },
    };
  });

// ---------------------------------------------------------------------------
// Transactions page
// ---------------------------------------------------------------------------

export type OrgPaymentStatusFilter = "all" | DashboardBucket;

export interface OrgPaymentRow {
  id: string;
  registrationId: string | null;
  /** Form owning the registration, for linking into the review workspace. */
  formId: string | null;
  registrationNumber: string | null;
  playerName: string;
  /** Linked player id, or the registration id for unlinked entries. */
  avatarSeed: string | null;
  avatarSlug: string | null;
  phone: string | null;
  tournamentName: string | null;
  tournamentSlug: string | null;
  amount: number;
  currency: string;
  methodLabel: string;
  status: string;
  bucket: DashboardBucket;
  submittedAt: string;
}

export interface OrgPaymentsPage {
  rows: readonly OrgPaymentRow[];
  total: number;
  page: number;
  pageSize: number;
}

export const listOrgPaymentsPage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      page?: number;
      pageSize?: number;
      status?: OrgPaymentStatusFilter;
      method?: string | null;
      tournamentId?: string | null;
      q?: string | null;
      days?: number;
    }) => ({
      page: Math.max(1, Math.round(input?.page ?? 1)),
      pageSize: (ORG_PAYMENTS_PAGE_SIZES as readonly number[]).includes(input?.pageSize ?? 0)
        ? (input.pageSize as number)
        : DEFAULT_PAGE_SIZE,
      status: (["all", "paid", "pending", "failed"] as const).includes(input?.status as never)
        ? (input.status as OrgPaymentStatusFilter)
        : "all",
      method: typeof input?.method === "string" && input.method !== "" ? input.method : null,
      tournamentId:
        typeof input?.tournamentId === "string" && input.tournamentId !== ""
          ? input.tournamentId
          : null,
      q: typeof input?.q === "string" ? sanitizeSearch(input.q) : "",
      days: clampDays(input?.days),
    }),
  )
  .handler(async ({ data, context }): Promise<OrgPaymentsPage> => {
    const supabase = context.supabase as unknown as import("@supabase/supabase-js").SupabaseClient;
    const organization = await getCurrentOrganization(context);
    const bounds = windowBounds(data.days);

    let query = supabase
      .from("registration_payments")
      .select(
        "id, registration_id, tournament_id, status, amount, currency, method, provider, submitted_at",
        { count: "exact" },
      )
      .eq("organization_id", organization.id)
      .gte("submitted_at", `${bounds.currentFrom}T00:00:00Z`);

    if (data.tournamentId) query = query.eq("tournament_id", data.tournamentId);
    if (data.method) query = query.eq("method", data.method);
    if (data.status === "paid") query = query.eq("status", "approved");
    else if (data.status === "failed") query = query.eq("status", "rejected");
    else if (data.status === "pending")
      query = query.in("status", ["submitted", "pending_verification"]);

    // Two-step search (same shape as the organizer inbox): match the
    // registration side first, then combine with the UTR match in one `or()`.
    if (data.q !== "") {
      const pattern = `%${data.q}%`;
      const { data: matches, error: matchError } = await supabase
        .from("registrations")
        .select("id")
        .eq("organization_id", organization.id)
        .or(
          `full_name.ilike.${pattern},phone.ilike.${pattern},registration_number.ilike.${pattern}`,
        )
        .limit(SEARCH_MATCH_LIMIT);
      if (matchError) throw new Error(matchError.message);
      const registrationIds = ((matches ?? []) as unknown as { id: string }[]).map((row) => row.id);
      const clauses = [`utr.ilike.${pattern}`];
      if (registrationIds.length > 0) {
        clauses.push(`registration_id.in.(${registrationIds.join(",")})`);
      }
      query = query.or(clauses.join(","));
    }

    const offset = (data.page - 1) * data.pageSize;
    const {
      data: rows,
      count,
      error,
    } = await query
      .order("submitted_at", { ascending: false })
      .range(offset, offset + data.pageSize - 1);
    if (error) throw new Error(error.message);

    const paymentRows = (rows ?? []) as unknown as PaymentDbRow[];
    const registrationIds = [
      ...new Set(
        paymentRows
          .map((row) => row.registration_id)
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const registrationsResult =
      registrationIds.length > 0
        ? await supabase
            .from("registrations")
            .select(
              "id, form_id, full_name, registration_number, phone, player_id, tournament_id, event_id, registration_forms(tournament_id, event_id)",
            )
            .eq("organization_id", organization.id)
            .in("id", registrationIds)
        : { data: [], error: null };
    if (registrationsResult.error) throw new Error(registrationsResult.error.message);

    const registrationsById = new Map(
      (
        (registrationsResult.data ?? []) as unknown as (TransactionRegistrationContext & {
          id: string;
          form_id: string | null;
          full_name: string;
          registration_number: string | null;
          phone: string | null;
          player_id: string | null;
        })[]
      ).map((row) => [row.id, row]),
    );
    const contexts = paymentRows.map((row) =>
      transactionContextIds(
        row.tournament_id,
        row.registration_id ? registrationsById.get(row.registration_id) : undefined,
      ),
    );
    const tournamentIds = [
      ...new Set(contexts.map((row) => row.tournamentId).filter((id): id is string => Boolean(id))),
    ];
    const tournamentsResult =
      tournamentIds.length > 0
        ? await supabase
            .from("tournaments")
            .select("id, name, slug, event_id")
            .eq("organization_id", organization.id)
            .in("id", tournamentIds)
        : { data: [], error: null };
    if (tournamentsResult.error) throw new Error(tournamentsResult.error.message);
    const tournamentsById = new Map(
      (
        (tournamentsResult.data ?? []) as unknown as {
          id: string;
          name: string;
          slug: string;
          event_id: string | null;
        }[]
      ).map((row) => [row.id, row]),
    );
    const eventIds = [
      ...new Set(
        [
          ...contexts.map((row) => row.eventId),
          ...[...tournamentsById.values()].map((row) => row.event_id),
        ].filter((id): id is string => Boolean(id)),
      ),
    ];
    const eventsResult =
      eventIds.length > 0
        ? await supabase
            .from("events")
            .select("id, name")
            .eq("organization_id", organization.id)
            .in("id", eventIds)
        : { data: [], error: null };
    if (eventsResult.error) throw new Error(eventsResult.error.message);
    const eventsById = new Map(
      ((eventsResult.data ?? []) as { id: string; name: string }[]).map((event) => [
        event.id,
        event.name,
      ]),
    );

    const playerIds = [
      ...new Set(
        [...registrationsById.values()]
          .map((row) => row.player_id)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const avatarByPlayerId = new Map<string, string | null>();
    if (playerIds.length > 0) {
      const { data: playerRows } = await supabase
        .from("players")
        .select("id, avatar_slug")
        .in("id", playerIds);
      for (const player of (playerRows ?? []) as { id: string; avatar_slug: string | null }[]) {
        avatarByPlayerId.set(player.id, player.avatar_slug);
      }
    }

    const pageRows: OrgPaymentRow[] = paymentRows.map((row) => {
      const registration = row.registration_id
        ? registrationsById.get(row.registration_id)
        : undefined;
      const ids = transactionContextIds(row.tournament_id, registration);
      const tournament = ids.tournamentId ? tournamentsById.get(ids.tournamentId) : undefined;
      const eventId = ids.eventId ?? tournament?.event_id;
      return {
        id: row.id,
        registrationId: row.registration_id,
        formId: registration?.form_id ?? null,
        registrationNumber: registration?.registration_number ?? null,
        playerName: registration?.full_name ?? "Unknown player",
        avatarSeed: registration?.player_id ?? row.registration_id,
        avatarSlug: registration?.player_id
          ? (avatarByPlayerId.get(registration.player_id) ?? null)
          : null,
        phone: registration?.phone ?? null,
        tournamentName: transactionContextName(
          eventId ? (eventsById.get(eventId) ?? null) : null,
          tournament?.name ?? null,
        ),
        tournamentSlug: tournament?.slug ?? null,
        amount: toNumber(row.amount),
        currency: row.currency ?? "INR",
        methodLabel: organizerPaymentMethodLabel({
          provider: row.provider as never,
          method: row.method as never,
        }),
        status: row.status,
        bucket: paymentBucket(row.status as DashboardPaymentRow["status"]),
        submittedAt: row.submitted_at,
      };
    });

    return {
      rows: Object.freeze(pageRows),
      total: count ?? pageRows.length,
      page: data.page,
      pageSize: data.pageSize,
    };
  });
