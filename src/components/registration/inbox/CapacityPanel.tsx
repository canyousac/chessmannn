// Phase 2.5 — capacity and waiting-list summary.
//
// Every number comes from `summarizeCapacity`, which delegates to the Phase 2.2
// capacity resolver. Nothing is counted here.

import { Card, CardContent } from "@/components/ui/card";
import type { CapacitySummary, InboxCounts } from "@/lib/registration/inbox";

export interface CapacityPanelProps {
  capacity: CapacitySummary;
  counts: InboxCounts & { duplicates: number };
}

interface Stat {
  label: string;
  value: string;
  hint?: string;
}

export function CapacityPanel({ capacity, counts }: CapacityPanelProps) {
  const stats: Stat[] = [
    {
      label: "Remaining",
      value: capacity.isUnlimited ? "Unlimited" : String(Math.max(0, capacity.remaining ?? 0)),
      hint: capacity.isUnlimited ? "No capacity set" : `of ${capacity.capacity} seats`,
    },
    { label: "Pending", value: String(counts.pending) },
    { label: "Approved", value: String(counts.approved) },
    { label: "Waitlist", value: String(counts.waitlisted) },
    {
      label: "Promotions",
      value: String(capacity.promotions),
      hint: capacity.promotions > 0 ? "ready to promote" : "no free seat",
    },
  ];

  return (
    <Card>
      <CardContent className="p-4">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {stats.map((stat) => (
            <div key={stat.label} className="space-y-0.5">
              <dt className="text-muted-foreground type-caption-1 font-medium uppercase tracking-wide">
                {stat.label}
              </dt>
              <dd className="text-lg font-semibold tabular-nums">{stat.value}</dd>
              {stat.hint ? (
                <p className="text-muted-foreground type-caption-1">{stat.hint}</p>
              ) : null}
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground mt-3 type-caption-1">{capacity.reason}</p>
      </CardContent>
    </Card>
  );
}
