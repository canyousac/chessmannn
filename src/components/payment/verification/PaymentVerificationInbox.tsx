// Phase 3.5 — the organizer payment workspace (ADR-0028 §6).
//
// Tabs, search, filters, sorting and pagination are all server-side: the client
// never loads the full payment history. Decisions go through `decidePayment` /
// `bulkDecidePayments`, which reuse the Phase 3.1 payment state machine — there
// is no second workflow and nothing is approved automatically.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { DecisionDialog } from "./DecisionDialog";
import { PaymentBulkBar } from "./PaymentBulkBar";
import { EMPTY_PAYMENT_FILTERS, PaymentFilters, type PaymentFilterState } from "./PaymentFilters";
import { PaymentRefundSection } from "./PaymentRefundSection";
import { PaymentReviewPanel } from "./PaymentReviewPanel";
import { PaymentTable } from "./PaymentTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useOrganization } from "@/hooks/useOrganization";
import { Skeleton } from "@/components/ui/skeleton";

import {
  CENTER_STACK,
  CenterFilterChips,
  CenterSection,
} from "@/components/registration/center/CenterSection";

import {
  ORGANIZER_INBOX_VIEWS,
  ORGANIZER_INBOX_VIEW_LABELS,
  ORGANIZER_METHOD_FILTERS,
  ORGANIZER_METHOD_FILTER_LABELS,
  VERIFICATION_PAGE_SIZE,
  organizerPaymentInboxBucket,
  type OrganizerInboxView,
  type OrganizerMethodFilter,
  type PaymentDecision,
  type VerificationSortField,
} from "@/lib/payment";
import {
  bulkDecidePayments,
  decidePayment,
  getPaymentReview,
  listPaymentInbox,
  savePaymentReview,
} from "@/services/payment/paymentVerification.functions";

const SORT_LABELS: Readonly<Record<VerificationSortField, string>> = Object.freeze({
  submitted_at: "Submission time",
  amount: "Amount",
  registration_number: "Registration number",
});

export interface PaymentVerificationInboxProps {
  tournamentId: string;
  /** Prefills the search box — used by the cross-navigation from the Inbox. */
  initialQuery?: string;
  /** Jump back to the registration behind a payment row. */
  onOpenRegistration?: (reference: string) => void;
}

interface PendingBulk {
  ids: readonly string[];
  decision: PaymentDecision;
}

export function PaymentVerificationInbox({
  tournamentId,
  initialQuery = "",
  onOpenRegistration,
}: PaymentVerificationInboxProps) {
  const qc = useQueryClient();
  // Phase 8.5 — refund authority is UX only: the SQL workflow re-checks the
  // caller's organization admin membership on every attempt.
  const { organization } = useOrganization();
  const canRefund = organization?.role === "owner" || organization?.role === "admin";
  const list = useServerFn(listPaymentInbox);
  const detailFn = useServerFn(getPaymentReview);
  const decideFn = useServerFn(decidePayment);
  const bulkDecideFn = useServerFn(bulkDecidePayments);
  const saveReviewFn = useServerFn(savePaymentReview);

  // Phase 7.5 — organizer views replace raw status tabs, so a Cashfree payment
  // is never listed under "Manual verification" or "Needs re-upload".
  const [view, setView] = useState<OrganizerInboxView>("all");
  const [methodFilter, setMethodFilter] = useState<OrganizerMethodFilter>("all");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<VerificationSortField>("submitted_at");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [filters, setFilters] = useState<PaymentFilterState>({
    ...EMPTY_PAYMENT_FILTERS,
    q: initialQuery,
  });
  const [debouncedQ, setDebouncedQ] = useState(initialQuery);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [decision, setDecision] = useState<PaymentDecision | null>(null);
  const [bulk, setBulk] = useState<PendingBulk | null>(null);

  useEffect(() => {
    if (initialQuery === "") return;
    setFilters((prev) => ({ ...prev, q: initialQuery }));
    setPage(1);
  }, [initialQuery]);

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQ(filters.q.trim()), 300);
    return () => clearTimeout(handle);
  }, [filters.q]);

  const request = useMemo(() => {
    return {
      tournament_id: tournamentId,
      view,
      method: methodFilter,
      page,
      pageSize: VERIFICATION_PAGE_SIZE,
      sort,
      direction,
      ...(debouncedQ !== "" ? { q: debouncedQ } : {}),
      ...(filters.from !== "" ? { submittedFrom: filters.from } : {}),
      ...(filters.to !== "" ? { submittedTo: `${filters.to}T23:59:59.999Z` } : {}),
    };
  }, [tournamentId, view, methodFilter, page, sort, direction, debouncedQ, filters]);

  const inbox = useQuery({
    queryKey: ["payment-inbox", request],
    queryFn: () => list({ data: request }),
  });

  // Cross-navigation from Registrations ("Review payment"): the row may sit in
  // any organizer view, so look it up once across every status/method ("all")
  // and derive its view from the shared classification rule. Read-only lookup;
  // no workflow change.
  const locate = useQuery({
    queryKey: ["payment-locate", tournamentId, initialQuery],
    enabled: initialQuery !== "",
    queryFn: async () => {
      const found = await list({
        data: {
          tournament_id: tournamentId,
          view: "all",
          page: 1,
          pageSize: 5,
          q: initialQuery,
        },
      });
      const match = found.rows[0];
      if (!match) return null;
      return {
        view: organizerPaymentInboxBucket({ status: match.status, method: match.method }),
        id: match.id,
      };
    },
  });

  const locatedFor = useRef<string | null>(null);
  useEffect(() => {
    const found = locate.data;
    if (!found || locatedFor.current === initialQuery) return;
    locatedFor.current = initialQuery;
    setView(found.view);
    setPage(1);
    setActiveId(found.id);
  }, [locate.data, initialQuery]);

  const review = useQuery({
    queryKey: ["payment-review", activeId],
    queryFn: () => detailFn({ data: { payment_id: activeId as string } }),
    enabled: activeId !== null,
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["payment-inbox"] });
    void qc.invalidateQueries({ queryKey: ["payment-review"] });
    // Phase 4.2: approving a payment also confirms the registration, so the
    // registration surfaces must not keep showing the pre-approval state.
    void qc.invalidateQueries({ queryKey: ["registration-inbox"] });
    void qc.invalidateQueries({ queryKey: ["registration-detail"] });
    void qc.invalidateQueries({ queryKey: ["registration-confirmation"] });
    void qc.invalidateQueries({ queryKey: ["registrations"] });
  };

  const decideOne = useMutation({
    mutationFn: (input: { id: string; decision: PaymentDecision; note: string | null }) =>
      decideFn({ data: { payment_id: input.id, decision: input.decision, note: input.note } }),
    onSuccess: () => {
      toast.success("Payment updated");
      setDecision(null);
      refresh();
    },
    onError: (error: unknown) => toastError(error, "Could not update the payment"),
  });

  const decideMany = useMutation({
    mutationFn: (input: PendingBulk & { note: string | null }) =>
      bulkDecideFn({
        data: { payment_ids: [...input.ids], decision: input.decision, note: input.note },
      }),
    onSuccess: (result) => {
      if (result.failed.length > 0) {
        toast.warning(`${result.succeeded.length} updated, ${result.failed.length} skipped`);
      } else {
        toast.success(`${result.succeeded.length} payments updated`);
      }
      setBulk(null);
      setSelected(new Set());
      refresh();
    },
    onError: (error: unknown) =>
      toastError(error, "We couldn't update all of the selected items. Please try again."),
  });

  const saveReview = useMutation({
    mutationFn: (input: { notes: string | null }) =>
      saveReviewFn({
        data: { payment_id: activeId as string, internal_notes: input.notes },
      }),
    onSuccess: () => {
      toast.success("Notes saved");
      refresh();
    },
    onError: (error: unknown) => toastError(error, "Could not save the notes"),
  });

  const rows = inbox.data?.rows ?? [];
  const total = inbox.data?.total ?? 0;
  const counts = inbox.data?.counts;
  const pageCount = Math.max(1, Math.ceil(total / VERIFICATION_PAGE_SIZE));
  const pending = decideOne.isPending || decideMany.isPending || saveReview.isPending;

  // Phase 7.4 — manual rows only. Gateway payments are verified by the
  // provider; Phase 7.2 remains the server-side boundary.
  const selectableIds = rows.filter((row) => !row.isGateway).map((row) => row.id);

  const toggle = (id: string) => {
    if (rows.some((row) => row.id === id && row.isGateway)) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () =>
    setSelected((current) =>
      selectableIds.length > 0 && selectableIds.every((id) => current.has(id))
        ? new Set()
        : new Set(selectableIds),
    );

  return (
    <div className={CENTER_STACK}>
      <CenterSection
        title="Payments"
        description="Verify manual payment proofs. Cashfree payments are confirmed by the provider."
      >
        <CenterFilterChips
          label="Payment views"
          value={view}
          chips={ORGANIZER_INBOX_VIEWS.map((value) => ({
            value,
            label: ORGANIZER_INBOX_VIEW_LABELS[value],
            ...(counts ? { count: counts[value] } : {}),
          }))}
          onChange={(next) => {
            setView(next);
            setPage(1);
            setSelected(new Set());
          }}
        />

        <PaymentFilters
          value={filters}
          onChange={(next) => {
            setFilters(next);
            setPage(1);
          }}
          sort={sort}
          sortOptions={(Object.keys(SORT_LABELS) as VerificationSortField[]).map((field) => ({
            value: field,
            label: SORT_LABELS[field],
          }))}
          onSortChange={(next) => {
            setSort(next as VerificationSortField);
            setPage(1);
          }}
          direction={direction}
          onDirectionChange={setDirection}
          method={methodFilter}
          methodOptions={ORGANIZER_METHOD_FILTERS.map((value) => ({
            value,
            label: ORGANIZER_METHOD_FILTER_LABELS[value],
          }))}
          onMethodChange={(next) => {
            setMethodFilter(next as OrganizerMethodFilter);
            setPage(1);
            setSelected(new Set());
          }}
        />
      </CenterSection>

      <Card>
        <CardContent className="p-0">
          {inbox.isPending ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : inbox.isError ? (
            <p role="alert" className="text-destructive p-4 type-subheadline">
              Could not load payments. Try again.
            </p>
          ) : (
            <PaymentTable
              rows={rows}
              selected={selected}
              activeId={activeId}
              onToggle={toggle}
              onToggleAll={toggleAll}
              onOpen={setActiveId}
              {...(onOpenRegistration ? { onOpenRegistration } : {})}
            />
          )}
        </CardContent>
      </Card>

      <nav aria-label="Pagination" className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground type-subheadline" aria-live="polite">
          Page {page} of {pageCount} · {total} payment{total === 1 ? "" : "s"}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={page >= pageCount}
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
          >
            Next
          </Button>
        </div>
      </nav>

      <PaymentBulkBar
        rows={rows}
        selected={selected}
        pending={pending}
        onDecide={(ids, next) => setBulk({ ids, decision: next })}
        onClear={() => setSelected(new Set())}
      />

      <DecisionDialog
        decision={bulk?.decision ?? null}
        count={bulk?.ids.length ?? 0}
        requiresNote={bulk?.decision !== "approve"}
        pending={pending}
        onCancel={() => setBulk(null)}
        onConfirm={(note) => {
          if (bulk) decideMany.mutate({ ...bulk, note });
        }}
      />

      <PaymentReviewPanel
        open={activeId !== null}
        loading={review.isPending}
        detail={review.data ?? null}
        pending={pending}
        decision={decision}
        onDecisionChange={setDecision}
        onDecide={(next, note) => {
          if (activeId) decideOne.mutate({ id: activeId, decision: next, note });
        }}
        onSaveReview={(notes) => saveReview.mutate({ notes })}
        onClose={() => {
          setActiveId(null);
          setDecision(null);
        }}
        refundSection={
          review.data ? (
            <PaymentRefundSection
              paymentId={review.data.payment.id}
              amount={review.data.payment.amount}
              currency={review.data.payment.currency}
              status={review.data.payment.status}
              provider={review.data.payment.provider}
              method={review.data.payment.method}
              authorized={canRefund}
              onRefunded={() => void review.refetch()}
            />
          ) : null
        }
      />
    </div>
  );
}
