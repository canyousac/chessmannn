// Phase 2.5 — the organizer registration inbox (ADR-0027 §8).
//
// Inbox-like shell: tabs, a searchable/filterable list, bulk actions and a
// review panel. All reads are server-paginated; all writes go through the single
// `organizer_review_registration` transaction so approval, enrolment, audit and
// waiting-list promotion never drift apart. No derived value is computed here —
// badges, capacity, waiting-list positions and legal actions all come from the
// engine in `@/lib/registration/inbox`.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  CENTER_STACK,
  CenterEmptyState,
  CenterFilterChips,
  CenterSection,
} from "@/components/registration/center/CenterSection";
import {
  DEFAULT_PAGE_SIZE,
  sortByAttention,
  toCsv,
  type DecoratedInboxRow,
  type InboxSortField,
} from "@/lib/registration/inbox";

import type { RegistrationAnswers } from "@/lib/registration/validation";
import {
  confirmRegistration,
  getConfirmationState,
} from "@/services/registration/registrationConfirmation.functions";
import { resolveDuplicate } from "@/services/registration/registrationHardening.functions";
import {
  bulkReviewRegistrations,
  getRegistrationDetail,
  listRegistrationInbox,
  reviewRegistration,
  softDeleteRegistrations,
  updateRegistrationAnswers,
} from "@/services/registration/registrationInbox.functions";

import { usePaymentFirst } from "@/components/registration/center/usePaymentFirst";

import { BulkActionBar } from "./BulkActionBar";
import { RegistrationImportDialog } from "../hardening/RegistrationImportDialog";
import { CapacityPanel } from "./CapacityPanel";
import { InboxCards } from "./InboxCards";
import { EMPTY_FILTERS, InboxFilters, type InboxFilterState } from "./InboxFilters";
import { InboxTable } from "./InboxTable";
import { RegistrationDetailPanel } from "./RegistrationDetailPanel";
import {
  DuplicateResolutionDialog,
  type DuplicateResolutionSubmit,
} from "./DuplicateResolutionDialog";
import { RejectDialog } from "./RejectDialog";
import {
  INBOX_VIEWS,
  INBOX_VIEW_LABELS,
  INBOX_VIEW_TAB,
  matchesInboxView,
  type InboxView,
} from "./views";

export interface RegistrationInboxProps {
  tournamentId: string;
  /** Which filter chip to select on mount (deep link from the Overview cards). */
  initialView?: InboxView;
  /** Prefills the search box — used by the cross-navigation from Payments. */
  initialQuery?: string;
  /** Increment to open the CSV import dialog from outside (Overview quick action). */
  importToken?: number;
  /** Jump to the payment review for this registration reference. */
  onOpenPayment?: (reference: string) => void;
}

const LOCATE_ORDER = ["inbox", "approved", "waitlist", "rejected"] as const;

const TAB_TO_VIEW: Readonly<Record<(typeof LOCATE_ORDER)[number], InboxView>> = Object.freeze({
  inbox: "all",
  approved: "approved",
  waitlist: "waitlist",
  rejected: "rejected",
});

interface PendingReject {
  ids: readonly string[];
  to: string;
}

export function RegistrationInbox({
  tournamentId,
  initialView = "all",
  initialQuery = "",
  importToken = 0,
  onOpenPayment,
}: RegistrationInboxProps) {
  const qc = useQueryClient();
  const isMobile = useIsMobile();

  const list = useServerFn(listRegistrationInbox);
  const detailFn = useServerFn(getRegistrationDetail);
  const reviewOne = useServerFn(reviewRegistration);
  const reviewMany = useServerFn(bulkReviewRegistrations);
  const softDelete = useServerFn(softDeleteRegistrations);
  const saveAnswers = useServerFn(updateRegistrationAnswers);
  const resolveDuplicateFn = useServerFn(resolveDuplicate);
  const confirmationFn = useServerFn(getConfirmationState);
  const confirmFn = useServerFn(confirmRegistration);

  const [view, setView] = useState<InboxView>(initialView);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<InboxSortField>("submitted_at");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [filters, setFilters] = useState<InboxFilterState>({
    ...EMPTY_FILTERS,
    q: initialQuery,
  });
  const [debouncedQ, setDebouncedQ] = useState(initialQuery);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [reject, setReject] = useState<PendingReject | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);

  const tab = INBOX_VIEW_TAB[view];

  // Deep links from the Overview cards and from the Payments tab.
  useEffect(() => {
    setView(initialView);
    setPage(1);
  }, [initialView]);

  useEffect(() => {
    if (initialQuery === "") return;
    setFilters((prev) => ({ ...prev, q: initialQuery }));
    setPage(1);
  }, [initialQuery]);

  useEffect(() => {
    if (importToken > 0) setImportOpen(true);
  }, [importToken]);

  // Cross-navigation from Payments ("View registration"): find the registration
  // wherever it currently sits, select that view and open its review panel so
  // the organizer never has to search again. Read-only lookup, existing service.
  const locate = useQuery({
    queryKey: ["registration-locate", tournamentId, initialQuery],
    enabled: initialQuery !== "",
    queryFn: async () => {
      for (const candidate of LOCATE_ORDER) {
        const page = await list({
          data: {
            tournament_id: tournamentId,
            tab: candidate,
            page: 1,
            pageSize: 5,
            q: initialQuery,
          },
        });
        const match = page.rows[0];
        if (match) return { tab: candidate, id: match.id };
      }
      return null;
    },
  });

  const paymentFirst = usePaymentFirst(tournamentId);

  const locatedFor = useRef<string | null>(null);
  useEffect(() => {
    const found = locate.data;
    if (!found || locatedFor.current === initialQuery) return;
    locatedFor.current = initialQuery;
    setView(TAB_TO_VIEW[found.tab]);
    setPage(1);
    setActiveId(found.id);
  }, [locate.data, initialQuery]);

  // Debounced search keeps typing responsive without a request per keystroke.
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQ(filters.q.trim()), 300);
    return () => clearTimeout(handle);
  }, [filters.q]);

  const request = useMemo(
    () => ({
      tournament_id: tournamentId,
      tab,
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      sort,
      direction,
      ...(debouncedQ !== "" ? { q: debouncedQ } : {}),
      ...(filters.source !== "any"
        ? { sources: [filters.source] as ("public" | "organizer" | "import")[] }
        : {}),
      ...(filters.club.trim() !== "" ? { club: filters.club.trim() } : {}),
      ...(filters.federation.trim() !== "" ? { federation: filters.federation.trim() } : {}),
      ...(filters.ratingMin !== "" ? { ratingMin: Number(filters.ratingMin) } : {}),
      ...(filters.ratingMax !== "" ? { ratingMax: Number(filters.ratingMax) } : {}),
      ...(filters.from !== "" ? { submittedFrom: filters.from } : {}),
      ...(filters.to !== "" ? { submittedTo: `${filters.to}T23:59:59.999Z` } : {}),
      ...(filters.duplicates ? { duplicatesOnly: true } : {}),
      ...(filters.minScore !== "any" ? { minDuplicateScore: Number(filters.minScore) } : {}),
    }),
    [tournamentId, tab, page, sort, direction, debouncedQ, filters],
  );

  const inboxQuery = useQuery({
    queryKey: ["registration-inbox", request],
    queryFn: () => list({ data: request }),
  });

  const detailQuery = useQuery({
    queryKey: ["registration-detail", activeId],
    queryFn: () => detailFn({ data: { registration_id: activeId! } }),
    enabled: activeId !== null,
  });

  // Phase 4 — the confirmation verdict is derived on read, so it is its own
  // query and is invalidated by every action that changes a fact it reads.
  const confirmationQuery = useQuery({
    queryKey: ["registration-confirmation", activeId],
    queryFn: () => confirmationFn({ data: { registration_id: activeId! } }),
    enabled: activeId !== null,
  });

  const refresh = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["registration-inbox"] }),
      qc.invalidateQueries({ queryKey: ["registration-detail"] }),
      qc.invalidateQueries({ queryKey: ["registration-confirmation"] }),
      qc.invalidateQueries({ queryKey: ["registrations"] }),
    ]);
  }, [qc]);

  const confirmMutation = useMutation({
    mutationFn: (registrationId: string) =>
      confirmFn({ data: { registration_id: registrationId, note: null } }),
    onSuccess: async (result) => {
      toast.success(`Registration confirmed · ${result.registrationNumber}`);
      await refresh();
    },
    onError: (error: unknown) =>
      toast.error(
        error instanceof Error ? error.message : "The registration could not be confirmed.",
      ),
  });

  const reviewMutation = useMutation({
    mutationFn: (input: { ids: readonly string[]; to: string; note: string | null }) =>
      input.ids.length === 1
        ? reviewOne({
            data: {
              registration_id: input.ids[0]!,
              to_status: input.to as never,
              note: input.note,
            },
          }).then((result) => ({
            succeeded: [result.registrationId],
            failed: [] as { id: string; message: string }[],
            promoted: result.promoted,
          }))
        : reviewMany({
            data: {
              registration_ids: [...input.ids],
              to_status: input.to as never,
              note: input.note,
            },
          }),
    onSuccess: async (result) => {
      if (result.succeeded.length > 0) {
        toast.success(
          `${result.succeeded.length} ${result.succeeded.length === 1 ? "registration" : "registrations"} updated` +
            (result.promoted > 0 ? ` · ${result.promoted} promoted from the waitlist` : ""),
        );
      }
      for (const failure of result.failed.slice(0, 3)) toastError(failure);
      setSelected(new Set());
      setReject(null);
      await refresh();
    },
    onError: (error: unknown) => toastError(error, "The update could not be saved."),
  });

  const deleteMutation = useMutation({
    mutationFn: (ids: readonly string[]) => softDelete({ data: { registration_ids: [...ids] } }),
    onSuccess: async (result) => {
      toast.success(`${result.succeeded.length} removed from the inbox`);
      for (const failure of result.failed.slice(0, 3)) toastError(failure);
      setSelected(new Set());
      setActiveId(null);
      await refresh();
    },
    onError: (error: unknown) =>
      toast.error(
        error instanceof Error ? error.message : "The registrations could not be removed.",
      ),
  });

  const saveMutation = useMutation({
    mutationFn: (input: { id: string; answers: RegistrationAnswers }) =>
      saveAnswers({
        data: { registration_id: input.id, answers: input.answers as Record<string, unknown> },
      }),
    onSuccess: async () => {
      toast.success("Registration updated");
      await refresh();
    },
    onError: (error: unknown) => toastError(error, "The changes could not be saved."),
  });

  const duplicateMutation = useMutation({
    mutationFn: (input: DuplicateResolutionSubmit & { id: string }) =>
      resolveDuplicateFn({
        data: {
          registration_id: input.id,
          action: input.action,
          note: input.note,
          merge_into: input.mergeInto,
        },
      }),
    onSuccess: async (result) => {
      toast.success(
        result.action === "merge"
          ? `Merged · ${result.filled.length} field${result.filled.length === 1 ? "" : "s"} copied over` +
              (result.conflicts.length > 0
                ? ` · ${result.conflicts.length} conflicting answer${result.conflicts.length === 1 ? "" : "s"} kept from the earlier entry`
                : "")
          : "Duplicate resolved",
      );
      setDuplicateOpen(false);
      await refresh();
    },
    onError: (error: unknown) => toastError(error, "The duplicate could not be resolved."),
  });

  const rows: readonly DecoratedInboxRow[] = useMemo(
    () =>
      inboxQuery.data
        ? sortByAttention(inboxQuery.data.rows).filter((row) => matchesInboxView(view, row))
        : [],
    [inboxQuery.data, view],
  );

  const pending =
    reviewMutation.isPending ||
    deleteMutation.isPending ||
    saveMutation.isPending ||
    duplicateMutation.isPending;
  const total = inboxQuery.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / DEFAULT_PAGE_SIZE));

  const patchFilters = (patch: Partial<InboxFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const changeView = (next: InboxView) => {
    setView(next);
    setPage(1);
    setSelected(new Set());
  };

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((prev) =>
      rows.every((row) => prev.has(row.id)) ? new Set() : new Set(rows.map((row) => row.id)),
    );

  const applySort = (field: InboxSortField) => {
    if (field === sort) setDirection(direction === "asc" ? "desc" : "asc");
    else {
      setSort(field);
      setDirection(field === "submitted_at" ? "desc" : "asc");
    }
    setPage(1);
  };

  const act = (ids: readonly string[], to: string, requiresNote: boolean) => {
    if (ids.length === 0) return;
    if (requiresNote || to === "rejected") setReject({ ids, to });
    else reviewMutation.mutate({ ids, to, note: null });
  };

  const exportCsv = (ids: readonly string[]) => {
    const chosen = rows.filter((row) => ids.includes(row.id));
    const blob = new Blob([toCsv(chosen)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `registrations-${tab}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={CENTER_STACK}>
      <CenterSection
        title="Registrations"
        description="Every submission in one queue. Filter by where it sits in the workflow."
        actions={
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setImportOpen(true)}
          >
            Import CSV
          </Button>
        }
      >
        {inboxQuery.data ? (
          <CapacityPanel capacity={inboxQuery.data.capacity} counts={inboxQuery.data.counts} />
        ) : null}

        <CenterFilterChips
          label="Registration views"
          value={view}
          chips={INBOX_VIEWS.map((item) => ({ value: item, label: INBOX_VIEW_LABELS[item] }))}
          onChange={changeView}
        />

        <InboxFilters
          value={filters}
          onChange={patchFilters}
          onReset={() => {
            setFilters(EMPTY_FILTERS);
            setPage(1);
          }}
          resultCount={rows.length}
        />

        {inboxQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : inboxQuery.isError ? (
          <Card>
            <CardContent className="space-y-3 p-6">
              <p className="type-subheadline">The registrations could not be loaded.</p>
              <Button type="button" className="min-h-11" onClick={() => void inboxQuery.refetch()}>
                Try again
              </Button>
            </CardContent>
          </Card>
        ) : rows.length === 0 ? (
          <CenterEmptyState
            title="Nothing here yet"
            description={
              debouncedQ === "" && filters === EMPTY_FILTERS && view === "all"
                ? "New registrations will appear here as they are submitted."
                : "No registration matches the current view, search and filters."
            }
            action={
              view === "all" ? null : (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => changeView("all")}
                >
                  Show all registrations
                </Button>
              )
            }
          />
        ) : isMobile ? (
          <InboxCards
            rows={rows}
            selected={selected}
            onToggle={toggle}
            onOpen={setActiveId}
            paymentFirst={false}
            onOpenTimeline={setActiveId}
            {...(onOpenPayment ? { onOpenPayment } : {})}
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <InboxTable
              rows={rows}
              selected={selected}
              activeId={activeId}
              sort={sort}
              direction={direction}
              onSort={applySort}
              onToggle={toggle}
              onToggleAll={toggleAll}
              onOpen={setActiveId}
              paymentFirst={false}
              onOpenTimeline={setActiveId}
              {...(onOpenPayment ? { onOpenPayment } : {})}
            />
          </div>
        )}
      </CenterSection>

      {total > DEFAULT_PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground type-subheadline" aria-live="polite">
            Page {page} of {pageCount} · {total} total
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={page <= 1}
              onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={page >= pageCount}
              onClick={() => setPage((prev) => Math.min(pageCount, prev + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}

      <BulkActionBar
        rows={rows}
        selected={selected}
        pending={pending}
        onApprove={(ids) => act(ids, "approved", false)}
        onReject={(ids) => act(ids, "rejected", true)}
        onExport={exportCsv}
        onDelete={(ids) => deleteMutation.mutate(ids)}
        onClear={() => setSelected(new Set())}
      />

      <RegistrationDetailPanel
        open={activeId !== null}
        detail={detailQuery.data ?? null}
        loading={detailQuery.isLoading}
        pending={pending || confirmMutation.isPending}
        confirmation={confirmationQuery.data ?? null}
        confirmationLoading={confirmationQuery.isLoading}
        onConfirm={() => {
          if (activeId) confirmMutation.mutate(activeId);
        }}
        onOpenChange={(open) => {
          if (!open) setActiveId(null);
        }}
        onAction={(to, requiresNote) => {
          if (activeId) act([activeId], to, requiresNote);
        }}
        onSaveAnswers={(answers) => {
          if (activeId) saveMutation.mutate({ id: activeId, answers });
        }}
        paymentFirst={paymentFirst}
        {...(onOpenPayment ? { onOpenPayment } : {})}
        {...(detailQuery.data?.duplicate
          ? { onResolveDuplicate: () => setDuplicateOpen(true) }
          : {})}
      />

      <DuplicateResolutionDialog
        open={duplicateOpen}
        report={detailQuery.data?.duplicate ?? null}
        status={detailQuery.data?.registration.status ?? "pending"}
        registrationName={detailQuery.data?.registration.full_name ?? "This registration"}
        pending={duplicateMutation.isPending}
        onOpenChange={setDuplicateOpen}
        onResolve={(input) => {
          if (activeId) duplicateMutation.mutate({ ...input, id: activeId });
        }}
      />

      <RejectDialog
        open={reject !== null}
        count={reject?.ids.length ?? 0}
        pending={reviewMutation.isPending}
        onOpenChange={(open) => {
          if (!open) setReject(null);
        }}
        onConfirm={(reason) => {
          if (reject) reviewMutation.mutate({ ids: reject.ids, to: reject.to, note: reason });
        }}
      />

      <RegistrationImportDialog
        tournamentId={tournamentId}
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={refresh}
      />
    </div>
  );
}
