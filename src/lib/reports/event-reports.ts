/**
 * Event-level reports. Pure data builders reusing the existing `ReportTable`
 * model (ADR-0014) so CSV/JSON export and print views need no new plumbing.
 */
import type { ReportTable } from "@/lib/reports/tournament-reports";
import { reportCellText } from "@/lib/reports/tournament-reports";
import { toCsv, toJson } from "@/lib/export/csv";
import { formatEventDates, resolveSectionInfo } from "@/services/events/event-helpers";
import type {
  EventRecord,
  EventSection,
  EventSectionStats,
  EventStats,
} from "@/services/events/events.types";

export interface EventReportInput {
  event: Pick<
    EventRecord,
    "name" | "slug" | "venue" | "city" | "country" | "start_date" | "end_date"
  >;
  sections: readonly EventSection[];
  /** Optional, lazily loaded per-section statistics keyed by tournament id. */
  stats?: ReadonlyMap<string, EventSectionStats>;
  totals?: EventStats;
}

function place(input: EventReportInput): string {
  return [input.event.venue, input.event.city, input.event.country].filter(Boolean).join(", ");
}

export function buildEventSummaryReport(input: EventReportInput): ReportTable {
  const { event, sections, stats } = input;
  const rows = sections.map((s) => {
    const resolved = resolveSectionInfo(event, s);
    const st = stats?.get(s.id);
    return [
      s.name,
      s.status,
      s.num_rounds,
      st?.players ?? s.player_count,
      st?.games ?? "—",
      st?.champion ?? "—",
      formatEventDates(resolved.start_date, resolved.end_date),
      resolved.venue ?? "—",
    ];
  });

  const footnotes = [
    `Sections: ${sections.length}`,
    input.totals
      ? `Players: ${input.totals.players} · Games: ${input.totals.games} · Completed: ${input.totals.completedSections} · Active: ${input.totals.activeSections}`
      : "Section statistics load lazily; totals reflect the sections loaded so far.",
    "Champion shows the highest raw score; official ranking with tiebreaks lives on each section page.",
  ];

  return {
    id: "player-list",
    title: `${event.name} — Event Summary`,
    subtitle: [formatEventDates(event.start_date, event.end_date), place(input)]
      .filter(Boolean)
      .join(" · "),
    columns: [
      { key: "section", label: "Section" },
      { key: "status", label: "Status" },
      { key: "rounds", label: "Rounds", align: "right", numeric: true },
      { key: "players", label: "Players", align: "right", numeric: true },
      { key: "games", label: "Games", align: "right", numeric: true },
      { key: "champion", label: "Champion" },
      { key: "schedule", label: "Schedule" },
      { key: "venue", label: "Venue" },
    ],
    rows,
    footnotes,
  };
}

export interface ExportFile {
  filename: string;
  mime: string;
  content: string;
}

export function eventSummaryCsv(input: EventReportInput): ExportFile {
  const table = buildEventSummaryReport(input);
  return {
    filename: `${input.event.slug}-event-summary.csv`,
    mime: "text/csv",
    content: toCsv(
      table.columns.map((c) => c.label),
      table.rows.map((row) => row.map(reportCellText)),
    ),
  };
}

export function eventSummaryJson(input: EventReportInput): ExportFile {
  const { event, sections, stats, totals } = input;
  return {
    filename: `${event.slug}-event-summary.json`,
    mime: "application/json",
    content: toJson({
      event,
      totals: totals ?? null,
      sections: sections.map((s) => {
        const resolved = resolveSectionInfo(event, s);
        const st = stats?.get(s.id);
        return {
          name: s.name,
          slug: s.slug,
          status: s.status,
          num_rounds: s.num_rounds,
          players: st?.players ?? s.player_count,
          games: st?.games ?? null,
          champion: st?.champion ?? null,
          venue: resolved.venue,
          start_date: resolved.start_date,
          end_date: resolved.end_date,
        };
      }),
    }),
  };
}
