import { useEffect, useRef } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ReportTableView } from "@/components/reports/ReportTableView";
import { usePublicTournament } from "@/hooks/usePublicTournament";
import { buildAllReports } from "@/lib/reports/tournament-reports";

interface PrintSearch {
  print?: boolean;
}

export const Route = createFileRoute("/t/$slug/print")({
  validateSearch: (search: Record<string, unknown>): PrintSearch =>
    search.print === true || search.print === "true" ? { print: true } : {},
  head: ({ params }) => {
    const title = `${params.slug} printable results — ChessManager`;
    const description = `Printable standings, round scores, pairings and reports for ${params.slug}.`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
        { name: "robots", content: "noindex" },
      ],
    };
  },
  component: PrintReportsPage,
});

function PrintReportsPage() {
  const { slug } = Route.useParams();
  const { print: autoPrint } = Route.useSearch();
  const { snapshot, standings } = usePublicTournament(slug);
  const printed = useRef(false);
  const ready = Boolean(snapshot && standings);

  useEffect(() => {
    document.body.classList.add("print-mode");
    return () => document.body.classList.remove("print-mode");
  }, []);

  useEffect(() => {
    if (!autoPrint || !ready || printed.current) return;
    printed.current = true;
    // Let the report tables paint before opening the print dialog.
    const id = window.setTimeout(() => window.print(), 300);
    return () => window.clearTimeout(id);
  }, [autoPrint, ready]);

  if (!snapshot || !standings) {
    return <p className="p-10 text-center text-sm text-muted-foreground">Preparing reports…</p>;
  }

  const reports = buildAllReports(snapshot, standings);

  return (
    <div className="public-ui mx-auto max-w-4xl space-y-10 px-6 py-8 print:max-w-none print:px-0 print:py-0">
      <div className="no-print flex items-center justify-between gap-3">
        <Button asChild variant="outline" size="sm">
          <Link to="/t/$slug" params={{ slug }} search={{ tab: "results" }}>
            Back to tournament
          </Link>
        </Button>
        <Button size="sm" onClick={() => window.print()}>
          Print all reports
        </Button>
      </div>

      {reports.map((table) => (
        <div
          key={`${table.id}:${table.title}`}
          className={
            table.id === "round-pairing-result" ? "report-page report-page--flow" : "report-page"
          }
        >
          <ReportTableView table={table} initialRows={Number.MAX_SAFE_INTEGER} publicTable />
        </div>
      ))}
    </div>
  );
}
