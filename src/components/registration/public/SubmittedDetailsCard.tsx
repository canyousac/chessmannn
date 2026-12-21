// Phase 5 — read-only recap of the Step 1 answers, shown alongside payment.
//
// Rows come from the shared submission helper (`buildReviewRows`), so
// conditional fields the registrant never saw are never displayed.

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ReviewRow } from "@/lib/registration/submission";

export interface SubmittedDetailsCardProps {
  rows: readonly ReviewRow[];
  /** Registration reference issued by the server. */
  reference?: string | null;
}

export function SubmittedDetailsCard({ rows, reference }: SubmittedDetailsCardProps) {
  if (rows.length === 0) return null;
  return (
    <Card className="rounded-2xl">
      <CardHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 pb-2">
        <CardTitle className="truncate text-base font-medium">Your details</CardTitle>
        {reference ? (
          <p className="text-muted-foreground shrink-0 text-xs">
            Ref <span className="font-mono">{reference}</span>
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="pt-0">
        <dl className="divide-border divide-y">
          {rows.map((row) => (
            <div key={row.key} className="flex items-center justify-between gap-4 py-2">
              <dt className="text-muted-foreground text-sm">{row.label}</dt>
              <dd className="min-w-0 text-right text-sm font-medium break-words">{row.display}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
