// Payments dashboard — the Overview tab.
//
// One server aggregate drives every section, so the KPI cards, chart, donut
// and lists always describe the same window. The period and tournament scope
// are chosen in the page header and arrive here as props; previous data stays
// on screen while the next window loads so the layout never flashes empty.

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Skeleton } from "@/components/ui/skeleton";

import { OrgTransactionsTable } from "./OrgTransactionsTable";
import { PaymentKpis } from "./PaymentKpis";
import { PaymentMethodsDonut } from "./PaymentMethodsDonut";
import { PaymentsByTournament } from "./PaymentsByTournament";
import { PaymentTrendChart } from "./PaymentTrendChart";
import { RecentRefunds } from "./RecentRefunds";

import { getPaymentsOverview } from "@/services/payment/paymentDashboard.functions";

export interface PaymentsOverviewProps {
  days: number;
  tournamentId: string | null;
}

export function PaymentsOverview({ days, tournamentId }: PaymentsOverviewProps) {
  const fetchOverview = useServerFn(getPaymentsOverview);

  const overviewQuery = useQuery({
    queryKey: ["payments-overview", { days, tournamentId }],
    queryFn: () => fetchOverview({ data: { days, tournamentId } }),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const overview = overviewQuery.data;

  if (overviewQuery.isLoading || !overview) {
    return (
      <div className="pp-grid">
        <div className="pp-kpis">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-36 rounded-[28px]" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="pp-grid">
      <PaymentKpis
        totals={overview.totals}
        previous={overview.previous}
        currency={overview.currency}
        days={days}
      />

      <div className="pp-tr8">
        <PaymentTrendChart trend={overview.trend} currency={overview.currency} />
      </div>
      <div className="pp-mt4">
        <PaymentMethodsDonut
          methods={overview.methods}
          total={overview.totals.collected}
          currency={overview.currency}
        />
      </div>

      <PaymentsByTournament
        tournaments={overview.tournaments}
        events={overview.events}
        currency={overview.currency}
      />
      <RecentRefunds refunds={overview.recentRefunds} currency={overview.currency} />

      <div className="pp-tx12">
        <OrgTransactionsTable
          days={days}
          tournamentId={tournamentId}
          totals={overview.totals}
          currency={overview.currency}
        />
      </div>
    </div>
  );
}
