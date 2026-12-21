// Concept C — Dense Organizer Workspace.
// Axis: information density and zero-navigation operation — the current round's
// boards are on the dashboard itself, metrics are a single hairline strip.

import { ActivityList, AlertRow, AreaLinks, Panel, TournamentStatus } from "./Shared";
import { NAV_AREAS, type PrototypeSnapshot } from "./data";
import { cn } from "@/lib/utils";

const BOARDS = [
  { board: 1, white: "A. Menon (1842)", black: "R. Bhat (1810)", result: "1–0" },
  { board: 2, white: "I. Rao (1798)", black: "M. Iyer (1776)", result: "½–½" },
  { board: 3, white: "S. Kulkarni (1755)", black: "P. Nair (1741)", result: null },
  { board: 4, white: "V. Shetty (1730)", black: "D. Kamath (1722)", result: "0–1" },
  { board: 5, white: "N. Prasad (1710)", black: "T. Hegde (1699)", result: null },
  { board: 6, white: "K. Reddy (1688)", black: "G. Pillai (1670)", result: null },
];

function StatStrip({ snapshot }: { snapshot: PrototypeSnapshot }) {
  const items: { label: string; value: string; tone?: "warning" | "danger" }[] = [
    { label: "Registered", value: String(snapshot.registered) },
    { label: "Approved", value: String(snapshot.approvedRegistrations) },
    {
      label: "Pending reg.",
      value: String(snapshot.pendingRegistrations),
      ...(snapshot.pendingRegistrations > 0 ? { tone: "warning" as const } : {}),
    },
    {
      label: "Checked in",
      value: `${snapshot.checkedIn}/${snapshot.approvedRegistrations}`,
    },
    {
      label: "Payments",
      value: String(snapshot.pendingPayments),
      ...(snapshot.pendingPayments > 0 ? { tone: "warning" as const } : {}),
    },
    { label: "Collected", value: snapshot.paidAmountLabel },
    {
      label: "Results",
      value: snapshot.boardsTotal ? `${snapshot.boardsWithResult}/${snapshot.boardsTotal}` : "—",
      ...(snapshot.boardsTotal > snapshot.boardsWithResult ? { tone: "warning" as const } : {}),
    },
    { label: "No-shows", value: String(snapshot.noShows) },
  ];
  return (
    <div className="grid grid-cols-2 divide-x divide-y divide-border border border-border @min-[640px]:grid-cols-4 @min-[1280px]:grid-cols-8 @min-[1280px]:divide-y-0">
      {items.map((i) => (
        <div key={i.label} className="min-w-0 bg-card px-3 py-2">
          <div className="type-label truncate text-muted-foreground">{i.label}</div>
          <div
            className={cn(
              "tabular mt-0.5 text-base leading-6 font-semibold",
              i.tone === "warning" ? "text-warning" : "text-foreground",
            )}
          >
            {i.value}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ConceptDense({ snapshot }: { snapshot: PrototypeSnapshot }) {
  const s = snapshot;
  const showBoards = s.boardsTotal > 0;
  return (
    <div className="space-y-3">
      {/* Compact context: one row, everything on it */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border pb-2">
        <h1 className="type-h3 min-w-0 truncate">{s.name}</h1>
        <TournamentStatus snapshot={s} />
        <span className="tabular type-caption text-muted-foreground">{s.dateLabel}</span>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            className="press min-h-11 rounded-sm bg-primary px-3.5 type-body-strong text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {s.nextAction.label}
          </button>
        </div>
      </div>

      {/* Operational alerts, tight */}
      <div className="border border-border bg-card px-3 py-1">
        {s.alerts.map((a) => (
          <AlertRow key={a.label} alert={a} compact />
        ))}
      </div>

      <StatStrip snapshot={s} />

      <div className="grid gap-3 @min-[1024px]:grid-cols-3">
        <section className="border border-border bg-card @min-[1024px]:col-span-2">
          <header className="flex items-center justify-between border-b border-border px-3 py-2">
            <h2 className="type-label text-muted-foreground">
              {showBoards ? `Round ${s.currentRound} · results` : "Round 1 · not paired yet"}
            </h2>
            <span className="tabular type-caption text-muted-foreground">
              {showBoards ? `${s.boardsWithResult}/${s.boardsTotal} entered` : "—"}
            </span>
          </header>
          {showBoards ? (
            <>
              {/* Narrow: stacked board rows with the result control in the thumb
                  zone. Wide: the real table. Never horizontal scroll. */}
              <ul className="divide-y divide-border @min-[560px]:hidden">
                {BOARDS.map((b) => (
                  <li key={b.board} className="flex items-center gap-3 px-3 py-2">
                    <span className="tabular type-data w-6 shrink-0 text-muted-foreground">
                      {b.board}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="type-body-strong block truncate">{b.white}</span>
                      <span className="type-secondary block truncate text-muted-foreground">
                        {b.black}
                      </span>
                    </span>
                    {b.result ? (
                      <span className="tabular type-data shrink-0">{b.result}</span>
                    ) : (
                      <button
                        type="button"
                        className="press target-touch shrink-0 rounded-sm border border-border px-3 type-label"
                      >
                        Enter
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <table className="hidden w-full @min-[560px]:table">
                <caption className="sr-only">Round {s.currentRound} boards and results</caption>
                <thead>
                  <tr className="type-label text-muted-foreground">
                    <th scope="col" className="px-3 py-1.5 text-left">
                      Bd
                    </th>
                    <th scope="col" className="px-3 py-1.5 text-left">
                      White
                    </th>
                    <th scope="col" className="px-3 py-1.5 text-left">
                      Black
                    </th>
                    <th scope="col" className="px-3 py-1.5 text-right">
                      Result
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {BOARDS.map((b) => (
                    <tr key={b.board} className="hover:bg-accent/50">
                      <td className="tabular type-data px-3 py-1.5">{b.board}</td>
                      <td className="type-secondary px-3 py-1.5">{b.white}</td>
                      <td className="type-secondary px-3 py-1.5">{b.black}</td>
                      <td className="px-3 py-1.5 text-right">
                        {b.result ? (
                          <span className="tabular type-data">{b.result}</span>
                        ) : (
                          <button
                            type="button"
                            className="press type-label rounded-sm border border-border px-2 py-0.5 text-muted-foreground hover:text-foreground"
                          >
                            Enter
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="type-secondary px-3 py-6 text-muted-foreground">
              Pairings appear here once round 1 is generated.
            </p>
          )}
        </section>

        <div className="space-y-3">
          <Panel title="Activity" dense>
            <ActivityList items={s.activity} compact />
          </Panel>
          <Panel title="Areas" dense>
            <AreaLinks areas={NAV_AREAS} dense />
          </Panel>
        </div>
      </div>
    </div>
  );
}
