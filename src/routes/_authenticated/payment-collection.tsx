// Payments — the workspace Payments page.
//
// Two tabs over the existing functionality:
//   Overview      — the collections dashboard (src/components/payment/dashboard),
//                   fed by getPaymentsOverview / listOrgPaymentsPage.
//   Payment setup — the OrganizationPaymentSettings form.
//
// No workflow changes: payment verification stays in each tournament's
// Registration Center → Payments tab, and this page contains no writes.

import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { OrganizationPaymentSettings } from "@/components/payment/settings/OrganizationPaymentSettings";
import { PaymentsOverview } from "@/components/payment/dashboard/PaymentsOverview";
import { downloadPaymentsCsv } from "@/components/payment/dashboard/paymentsExport";
import { toastError } from "@/lib/errors/toast";
import { getPaymentsOverview } from "@/services/payment/paymentDashboard.functions";
import { getOrganizationPaymentMethod } from "@/services/payment/organizationPayment.functions";

export const Route = createFileRoute("/_authenticated/payment-collection")({
  head: () => ({
    meta: [
      { title: "Payments — ChessManager" },
      {
        name: "description",
        content:
          "Track collections and refunds across every event, and configure how your organization collects entry fees.",
      },
      { property: "og:title", content: "Payments — ChessManager" },
      {
        property: "og:description",
        content:
          "Track collections and refunds across every event, and configure how your organization collects entry fees.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PaymentCollectionPage,
});

type PaymentsTab = "overview" | "setup";

const RANGE_OPTIONS = [
  { value: 7, label: "Last 7 days" },
  { value: 30, label: "Last 30 days" },
  { value: 90, label: "Last 90 days" },
] as const;

function PaymentCollectionPage() {
  const [tab, setTab] = useState<PaymentsTab>("overview");
  const [days, setDays] = useState<number>(30);
  const [tournamentId, setTournamentId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const fetchOverview = useServerFn(getPaymentsOverview);
  const fetchMethod = useServerFn(getOrganizationPaymentMethod);

  // Same query key as PaymentsOverview — React Query shares the cache entry,
  // so the header controls and the dashboard never fetch twice.
  const overviewQuery = useQuery({
    queryKey: ["payments-overview", { days, tournamentId }],
    queryFn: () => fetchOverview({ data: { days, tournamentId } }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
  const overview = overviewQuery.data;

  const methodQuery = useQuery({
    queryKey: ["organization-payment-method"],
    queryFn: () => fetchMethod(),
  });
  const accepting = methodQuery.data ? methodQuery.data.active : true;

  function handleExport() {
    if (!overview) return;
    setExporting(true);
    try {
      const fileName = downloadPaymentsCsv(overview);
      toast.success(`Exported ${fileName}`);
    } catch (error) {
      toastError(error, "Could not export the report");
    } finally {
      setExporting(false);
    }
  }

  const overviewTab = tab === "overview";

  return (
    <div className="payments-page w-full">
      <header className="pp-hd">
        <div>
          <p className="pp-lead">
            Track collections, refunds and transactions for your tournaments and events.
          </p>
          <h1>Payments</h1>
        </div>
        <div className="pp-tools">
          <span
            className={`pp-acc${accepting ? "" : " off"}`}
            role="status"
            aria-label={accepting ? "Accepting payments" : "Payments paused"}
            title={accepting ? "Accepting payments" : "Payments paused"}
          >
            <i aria-hidden="true" />
            <span>{accepting ? "Accepting payments" : "Payments paused"}</span>
          </span>
          <div className="pp-pillsel">
            <select
              aria-label="Events"
              value={tournamentId ?? ""}
              onChange={(event) => setTournamentId(event.target.value || null)}
            >
              <option value="">All events</option>
              {(overview?.options.tournaments ?? []).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" className="pp-i" />
          </div>
          <div className="pp-pillsel">
            <select
              aria-label="Reporting period"
              value={String(days)}
              onChange={(event) => setDays(Number(event.target.value))}
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" className="pp-i" />
          </div>
          <Button
            variant="ghost"
            type="button"
            className="pp-btn ex"
            aria-label="Export"
            disabled={!overview || exporting}
            onClick={handleExport}
          >
            <Download aria-hidden="true" className="pp-i" />
            <span>Export</span>
          </Button>
        </div>
      </header>

      <div className="pp-ptabs" role="tablist" aria-label="Payments sections">
        <button
          type="button"
          role="tab"
          aria-selected={overviewTab}
          aria-controls="pp-ov"
          onClick={() => setTab("overview")}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!overviewTab}
          aria-controls="pp-setup"
          onClick={() => setTab("setup")}
        >
          Payment setup
        </button>
      </div>

      {overviewTab ? (
        <div id="pp-ov" role="tabpanel" aria-label="Overview">
          <PaymentsOverview days={days} tournamentId={tournamentId} />
        </div>
      ) : (
        <div id="pp-setup" role="tabpanel" aria-label="Payment setup">
          <OrganizationPaymentSettings />
        </div>
      )}
    </div>
  );
}
