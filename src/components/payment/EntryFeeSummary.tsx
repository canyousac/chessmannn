// Presentation only — restates the server-resolved payment requirement so the
// registrant sees the amount before scanning. No amounts are computed here.

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { PublicPaymentContext } from "@/services/payment/payment.types";

export interface EntryFeeSummaryProps {
  context: PublicPaymentContext;
}

export function EntryFeeSummary({ context }: EntryFeeSummaryProps) {
  const { requirement, registration, instructions } = context;

  return (
    <Card className="rounded-2xl">
      <CardHeader className="pb-2">
        <CardTitle className="type-callout font-semibold">Order summary</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <dl className="type-subheadline">
          {registration.tournamentName ? (
            <div className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-muted-foreground">Tournament</dt>
              <dd className="min-w-0 truncate text-right font-medium">
                {registration.tournamentName}
              </dd>
            </div>
          ) : null}
          {instructions?.organizationName ? (
            <div className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-muted-foreground">Organizer</dt>
              <dd className="min-w-0 truncate text-right font-medium">
                {instructions.organizationName}
              </dd>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-4 py-1.5">
            <dt className="text-muted-foreground">Entry fee</dt>
            <dd className="font-medium">{requirement.formattedAmount}</dd>
          </div>
          <div className="border-border mt-2 flex items-baseline justify-between gap-4 border-t pt-3">
            <dt className="font-semibold">Total due</dt>
            <dd className="text-primary text-lg font-bold">
              {requirement.formattedAmount}{" "}
              <span className="text-muted-foreground type-caption-2 font-medium tracking-wide uppercase">
                {requirement.currency}
              </span>
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
