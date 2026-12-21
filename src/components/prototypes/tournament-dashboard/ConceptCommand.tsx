// Concept A — Operational Command Center.
// Axis: one dominant next action; everything else supports or defers to it.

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

export function ConceptCommand({ snapshot }: { snapshot: PrototypeSnapshot }) {
  const s = snapshot;
  return (
    <div className="space-y-3">
      {/* Context bar — sticky in production; compact, one line at md+ */}
      <div className="sticky top-0 z-10 -mx-4 border-b border-border bg-background/95 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="type-h2 min-w-0 truncate">{s.name}</h1>
          <TournamentStatus snapshot={s} />
          <span className="type-secondary text-muted-foreground">{s.dateLabel}</span>
        </div>
      </div>

      {/* NEXT ACTION — visually dominant */}
      <section className="rounded-md border border-primary/40 bg-card p-4 @min-[640px]:p-5">
        <div className="type-label text-muted-foreground">Next action</div>
        <div className="mt-2 flex flex-col gap-3 @min-[640px]:flex-row @min-[640px]:items-center @min-[640px]:justify-between">
          <div className="min-w-0">
            <p className="type-h1 leading-8">{s.nextAction.label}</p>
            <p className="type-secondary mt-1 text-muted-foreground">{s.nextAction.hint}</p>
          </div>
          <div className="@min-[640px]:w-64">
            <PrimaryAction label={s.nextAction.label} />
          </div>
        </div>
      </section>

      {/* Live operational status */}
      <Panel title="Live status">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 @min-[640px]:grid-cols-4">
          <Metric label="Checked in" value={s.checkedIn} total={s.approvedRegistrations} />
          <Metric
            label="Results in"
            value={s.boardsWithResult}
            total={s.boardsTotal}
            tone={s.boardsTotal > s.boardsWithResult ? "warning" : "default"}
          />
          <Metric label="Round" value={s.currentRound || "—"} total={s.numRounds} />
          <Metric
            label="Payments pending"
            value={s.pendingPayments}
            tone={s.pendingPayments > 0 ? "warning" : "success"}
            sub={s.paidAmountLabel + " collected"}
          />
        </div>
      </Panel>

      {/* Needs attention */}
      <Panel title="Needs attention">
        <div>
          {s.alerts.map((a) => (
            <AlertRow key={a.label} alert={a} />
          ))}
        </div>
      </Panel>

      <Panel title="Go to">
        <AreaLinks areas={NAV_AREAS} />
      </Panel>

      <Panel title="Recent activity">
        <ActivityList items={s.activity} />
      </Panel>

      {/* Narrow screens: the promoted action stays reachable by thumb without
          hiding anything else. */}
      <div className="sticky bottom-0 -mx-4 border-t border-border bg-background/95 px-4 py-2 backdrop-blur @min-[640px]:hidden">
        <PrimaryAction label={s.nextAction.label} hint={s.nextAction.hint} />
      </div>
    </div>
  );
}
