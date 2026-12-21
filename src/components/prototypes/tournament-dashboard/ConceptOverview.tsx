// Concept B — Tournament Overview.
// Axis: state comprehension first — the tournament reads as a progressing
// object (rounds timeline, participation funnel), with the action attached to
// the state rather than dominating the page.

import {
  ActivityList,
  AlertRow,
  AreaLinks,
  Metric,
  Panel,
  PrimaryAction,
  TournamentStatus,
} from "./Shared";
import { NAV_AREAS, type PrototypeSnapshot } from "./data";
import { cn } from "@/lib/utils";

function RoundTimeline({ snapshot }: { snapshot: PrototypeSnapshot }) {
  const rounds = Array.from({ length: snapshot.numRounds }, (_, i) => i + 1);
  return (
    <ol className="flex items-stretch gap-1" aria-label="Round progress">
      {rounds.map((r) => {
        const done = r < snapshot.currentRound || snapshot.status === "completed";
        const current = r === snapshot.currentRound && snapshot.status !== "completed";
        return (
          <li key={r} className="min-w-0 flex-1">
            <div
              className={cn(
                "h-1.5 rounded-full",
                done ? "bg-success" : current ? "bg-primary" : "bg-muted",
              )}
            />
            <div
              className={cn(
                "tabular type-caption mt-1 text-center",
                current ? "text-foreground font-medium" : "text-muted-foreground",
              )}
            >
              {r}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function FunnelRow({ label, value, of }: { label: string; value: number; of: number }) {
  const pct = of === 0 ? 0 : Math.round((value / of) * 100);
  return (
    <div className="py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="type-body-strong">{label}</span>
        <span className="tabular type-data text-muted-foreground">
          {value} / {of} · {pct}%
        </span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-full bg-muted">
        <div className="h-1.5 rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function ConceptOverview({ snapshot }: { snapshot: PrototypeSnapshot }) {
  const s = snapshot;
  return (
    <div className="space-y-4">
      <header className="space-y-2">
        <h1 className="type-h1">{s.name}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <TournamentStatus snapshot={s} />
          <span className="type-secondary text-muted-foreground">{s.dateLabel}</span>
          <span className="type-secondary text-muted-foreground">{s.venue}</span>
        </div>
      </header>

      {/* Overall state block — state sentence + attached action */}
      <section className="rounded-md border border-border bg-card p-4">
        <div className="flex flex-col gap-4 @min-[768px]:flex-row @min-[768px]:items-center @min-[768px]:justify-between">
          <div className="min-w-0">
            <p className="type-h3">
              {s.status === "completed"
                ? "All 7 rounds are complete."
                : s.currentRound > 0
                  ? `Round ${s.currentRound} of ${s.numRounds} is ${s.roundPhase?.replace("_", " ")}.`
                  : "Registration is open — the event has not started."}
            </p>
            <p className="type-secondary mt-1 text-muted-foreground">{s.nextAction.hint}</p>
          </div>
          <div className="@min-[768px]:w-60">
            <PrimaryAction label={s.nextAction.label} size="md" />
          </div>
        </div>
        <div className="mt-4">
          <RoundTimeline snapshot={s} />
        </div>
      </section>

      <div className="grid gap-4 @min-[768px]:grid-cols-3">
        <Panel title="Key metrics" className="@min-[768px]:col-span-2">
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 @min-[640px]:grid-cols-4">
            <Metric
              label="Registered"
              value={s.registered}
              sub={`${s.approvedRegistrations} approved`}
            />
            <Metric label="Checked in" value={s.checkedIn} total={s.approvedRegistrations} />
            <Metric
              label="Collected"
              value={s.paidAmountLabel}
              sub={`${s.pendingPayments} pending`}
            />
            <Metric
              label="No-shows"
              value={s.noShows}
              tone={s.noShows > 0 ? "warning" : "default"}
            />
          </div>
          <div className="mt-4 divide-y divide-border border-t border-border">
            <FunnelRow
              label="Registrations approved"
              value={s.approvedRegistrations}
              of={s.registered}
            />
            <FunnelRow
              label="Payments verified"
              value={s.registered - s.pendingPayments}
              of={s.registered}
            />
            <FunnelRow label="Checked in" value={s.checkedIn} of={s.approvedRegistrations} />
            {s.boardsTotal > 0 ? (
              <FunnelRow label="Results recorded" value={s.boardsWithResult} of={s.boardsTotal} />
            ) : null}
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel title="Attention">
            <div>
              {s.alerts.map((a) => (
                <AlertRow key={a.label} alert={a} />
              ))}
            </div>
          </Panel>
          <Panel title="Recent activity">
            <ActivityList items={s.activity} />
          </Panel>
        </div>
      </div>

      <Panel title="Areas">
        <AreaLinks areas={NAV_AREAS} />
      </Panel>
    </div>
  );
}
