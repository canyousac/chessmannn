// Payments dashboard — the organization-wide transactions table.
//
// One page of server-paginated rows. Status tabs, search, method filter and
// page size all run in the database; the client never slices a full history.
// Each row links into the tournament payment inbox where a human reviews it.

import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bank,
  CaretLeft,
  CaretRight,
  CreditCard,
  Copy,
  DotsThree,
  Funnel,
  Receipt,
  Lightning,
  MagnifyingGlass,
  Wallet,
} from "@phosphor-icons/react";

import { toast } from "sonner";

import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { formatPaymentAmount } from "@/lib/payment";
import type { DashboardBucket, DashboardTotals } from "@/lib/payment/dashboard";
import {
  listOrgPaymentsPage,
  ORG_PAYMENTS_PAGE_SIZES,
  type OrgPaymentStatusFilter,
} from "@/services/payment/paymentDashboard.functions";

const METHOD_OPTIONS = [
  { value: "upi_qr", label: "UPI QR" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "upi_intent", label: "UPI app" },
  { value: "gateway", label: "Gateway" },
] as const;

const BUCKET_LABELS: Record<DashboardBucket, string> = {
  paid: "Success",
  pending: "Pending",
  failed: "Failed",
};

const BUCKET_CLASS: Record<DashboardBucket, string> = {
  paid: "success",
  pending: "pending",
  failed: "failed",
};

function methodIcon(label: string) {
  const lower = label.toLowerCase();
  if (lower.includes("bank")) return Bank;
  if (lower.includes("card") || lower.includes("gateway")) return CreditCard;
  if (lower.includes("wallet")) return Wallet;
  return Lightning;
}

function pageNumbers(current: number, count: number): (number | "…")[] {
  if (count <= 7) return Array.from({ length: count }, (_, index) => index + 1);
  const wanted = new Set([1, count, current - 1, current, current + 1]);
  const sorted = [...wanted].filter((x) => x >= 1 && x <= count).sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((value, index) => {
    const previous = sorted[index - 1];
    if (previous !== undefined && value - previous > 1) out.push("…");
    out.push(value);
  });
  return out;
}

function RowActions({
  reference,
  registrationNumber,
  tournamentSlug,
}: {
  reference: string;
  registrationNumber: string | null;
  tournamentSlug: string | null;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const menu = menuRef.current;
    const trigger = ref.current?.querySelector("button");
    if (!open || !menu || !trigger) return;
    menu.showPopover();
    const position = () => {
      const anchor = trigger.getBoundingClientRect();
      const bounds = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(8, Math.min(anchor.right - bounds.width, window.innerWidth - bounds.width - 8))}px`;
      menu.style.top = `${anchor.bottom + bounds.height + 8 > window.innerHeight ? Math.max(8, anchor.top - bounds.height - 6) : anchor.bottom + 6}px`;
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function copyReference() {
    void navigator.clipboard?.writeText(reference).catch(() => undefined);
    toast.success(`${reference} copied`);
    setOpen(false);
  }

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <Button
        variant="ghost"
        size="icon"
        type="button"
        className="pp-kb"
        aria-label={`Actions for ${reference}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <DotsThree aria-hidden="true" className="pp-i" weight="bold" />
      </Button>
      {open ? (
        <div ref={menuRef} className="pp-menu" role="menu" popover="manual">
          {tournamentSlug ? (
            <Link
              role="menuitem"
              to="/tournaments/$slug/registration"
              params={{ slug: tournamentSlug }}
              search={
                registrationNumber
                  ? { tab: "payments" as const, ref: registrationNumber }
                  : { tab: "payments" as const }
              }
            >
              <Receipt aria-hidden="true" className="pp-i" />
              Review payment
            </Link>
          ) : null}
          <Button variant="ghost" type="button" role="menuitem" onClick={copyReference}>
            <Copy aria-hidden="true" className="pp-i" />
            Copy reference
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export interface OrgTransactionsTableProps {
  days: number;
  tournamentId: string | null;
  totals: DashboardTotals;
  currency: string;
}

export function OrgTransactionsTable({
  days,
  tournamentId,
  totals,
  currency,
}: OrgTransactionsTableProps) {
  const fetchPage = useServerFn(listOrgPaymentsPage);
  const navigate = useNavigate();

  const [status, setStatus] = useState<OrgPaymentStatusFilter>("all");
  const [method, setMethod] = useState<string | null>(null);
  const [rawQuery, setRawQuery] = useState("");
  const [query, setQuery] = useState("");
  const [pageSize, setPageSize] = useState<number>(10);
  const [page, setPage] = useState(1);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  // Debounce the search so typing never fires a query per keystroke.
  useEffect(() => {
    const id = setTimeout(() => setQuery(rawQuery.trim()), 300);
    return () => clearTimeout(id);
  }, [rawQuery]);

  // Any filter change restarts from page 1.
  useEffect(() => {
    setPage(1);
  }, [status, method, query, pageSize, days, tournamentId]);

  // Close the filter popover on outside click / Escape.
  useEffect(() => {
    if (!filterOpen) return;
    const onClick = (event: MouseEvent) => {
      if (!filterRef.current?.contains(event.target as Node)) setFilterOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFilterOpen(false);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [filterOpen]);

  const pageQuery = useQuery({
    queryKey: ["org-payments-page", { page, pageSize, status, method, query, days, tournamentId }],
    queryFn: () =>
      fetchPage({
        data: {
          page,
          pageSize,
          status,
          method,
          q: query,
          days,
          tournamentId,
        },
      }),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  const data = pageQuery.data;
  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const tabCounts: Record<OrgPaymentStatusFilter, number> = {
    all: totals.paidCount + totals.pendingCount + totals.failedCount,
    paid: totals.paidCount,
    pending: totals.pendingCount,
    failed: totals.failedCount,
  };

  return (
    <section className="pp-card" id="pp-txc">
      <div className="pp-chd">
        <h2 className="pp-ct">Transactions</h2>
        <div className="pp-rr">
          <label className="pp-srch">
            <MagnifyingGlass aria-hidden="true" className="pp-i" />
            <input
              type="search"
              value={rawQuery}
              onChange={(event) => setRawQuery(event.target.value)}
              placeholder="Search by player, phone, UTR…"
              aria-label="Search transactions"
              autoComplete="off"
            />
          </label>
          <div ref={filterRef} style={{ position: "relative" }}>
            <button
              type="button"
              className="pp-btn s"
              aria-haspopup="dialog"
              aria-expanded={filterOpen}
              onClick={() => setFilterOpen((open) => !open)}
            >
              <Funnel aria-hidden="true" className="pp-i" />
              Filters{method ? " · 1" : ""}
            </button>
            {filterOpen ? (
              <div className="pp-fpop" role="dialog" aria-label="Filters">
                <b>PAYMENT METHOD</b>
                {METHOD_OPTIONS.map((option) => (
                  <label key={option.value} className="pp-fk">
                    <input
                      className="pp-cb"
                      type="checkbox"
                      checked={method === option.value}
                      onChange={() =>
                        setMethod((current) => (current === option.value ? null : option.value))
                      }
                    />
                    {option.label}
                  </label>
                ))}
                <button type="button" className="pp-btn s" onClick={() => setMethod(null)}>
                  Reset filters
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="pp-tabs" role="tablist" aria-label="Filter transactions by status">
        {(["all", "paid", "pending", "failed"] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={status === key}
            onClick={() => setStatus(key)}
          >
            {key === "all" ? "All" : key === "paid" ? "Successful" : BUCKET_LABELS[key]}
            <span className="n">{tabCounts[key]}</span>
          </button>
        ))}
      </div>

      {pageQuery.isLoading ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-12 rounded-2xl" />
          ))}
        </div>
      ) : (
        <table className="pp-table">
          <caption className="sr-only">Payments collected across every tournament</caption>
          <colgroup>
            <col className="pp-date-col" />
            <col className="pp-player-col" />
            <col className="pp-event-col" />
            <col className="pp-amount-col" />
            <col className="pp-status-col" />
            <col className="pp-method-col" />
            <col className="pp-actions-col" />
          </colgroup>
          <thead>
            <tr>
              <th>Date &amp; time</th>
              <th>Player</th>
              <th>Tournament / event</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Payment method</th>
              <th className="pp-r">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const Icon = methodIcon(row.methodLabel);
              const reviewTo =
                row.formId && row.registrationId
                  ? {
                      formId: row.formId,
                      registrationId: row.registrationId,
                    }
                  : null;
              return (
                <tr
                  key={row.id}
                  className={reviewTo ? "pp-rowlink" : undefined}
                  onClick={
                    reviewTo
                      ? () =>
                          navigate({
                            to: "/registrations/$formId/review/$registrationId",
                            params: reviewTo,
                          })
                      : undefined
                  }
                >
                  <td className="pp-dt">
                    {new Date(row.submittedAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                    <small>
                      {new Date(row.submittedAt).toLocaleTimeString("en-IN", {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </small>
                  </td>
                  <td>
                    <div className="pp-who">
                      <PlayerAvatar
                        name={row.playerName}
                        playerId={row.avatarSeed}
                        avatarSlug={row.avatarSlug}
                        className="pp-av"
                      />
                      <div>
                        <b>{row.playerName}</b>
                        <small>{row.registrationNumber ?? row.id.slice(0, 8)}</small>
                      </div>
                    </div>
                  </td>
                  <td>{row.tournamentName ?? "—"}</td>
                  <td className="pp-amt">{formatPaymentAmount(row.amount, row.currency)}</td>
                  <td>
                    <span className={`pp-stt ${BUCKET_CLASS[row.bucket]}`}>
                      {BUCKET_LABELS[row.bucket]}
                    </span>
                  </td>
                  <td>
                    <span className="pp-mth">
                      <span className="pp-ico">
                        <Icon aria-hidden="true" className="pp-i" />
                      </span>
                      <span className="pp-method-label">{row.methodLabel}</span>
                    </span>
                  </td>
                  <td className="pp-r" onClick={(event) => event.stopPropagation()}>
                    <RowActions
                      reference={row.registrationNumber ?? row.id.slice(0, 8)}
                      registrationNumber={row.registrationNumber ?? null}
                      tournamentSlug={row.tournamentSlug ?? null}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {!pageQuery.isLoading && rows.length === 0 ? (
        <p className="pp-empty">No transactions match your filters.</p>
      ) : null}

      <div className="pp-pg">
        <span>
          {total === 0 ? "0 transactions" : `Showing ${from}–${to} of ${total} transactions`}
        </span>
        <div className="pp-pn">
          <button
            type="button"
            aria-label="Previous page"
            disabled={page <= 1 || pageQuery.isFetching}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            <CaretLeft aria-hidden="true" className="pp-i" style={{ width: 16, height: 16 }} />
          </button>
          {pageNumbers(page, pageCount).map((value, index) =>
            value === "…" ? (
              <span key={`gap-${index}`} className="e">
                …
              </span>
            ) : (
              <button
                key={value}
                type="button"
                aria-current={value === page ? "page" : undefined}
                disabled={pageQuery.isFetching}
                onClick={() => setPage(value)}
              >
                {value}
              </button>
            ),
          )}
          <button
            type="button"
            aria-label="Next page"
            disabled={page >= pageCount || pageQuery.isFetching}
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
          >
            <CaretRight aria-hidden="true" className="pp-i" style={{ width: 16, height: 16 }} />
          </button>
        </div>
        <label>
          Rows{" "}
          <select
            className="pp-rows"
            aria-label="Rows per page"
            value={String(pageSize)}
            onChange={(event) => setPageSize(Number(event.target.value))}
          >
            {ORG_PAYMENTS_PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}
