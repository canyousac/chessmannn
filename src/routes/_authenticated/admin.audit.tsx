import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { RefreshCw, ScrollText, ShieldCheck } from "lucide-react";
import "@/styles/staff-arbiters.css";

import {
  getMyAcademyMembership,
  listAssignableTournaments,
} from "@/services/academy/academy.functions";
import { isAcademyAdmin } from "@/services/academy/academy-authorization";
import { listAcademyAuditEvents } from "@/services/academy/audit.functions";
import {
  AUDIT_ACTIONS,
  actorLabel,
  auditActionCategory,
  auditActionLabel,
  describeAuditEvent,
  filterAuditEvents,
  targetLabel,
  type AuditCategory,
} from "@/services/academy/audit-events";

const DESCRIPTION =
  "Academy admin: who changed Arbiter access and what operators did, newest first.";

export const Route = createFileRoute("/_authenticated/admin/audit")({
  head: () => ({
    meta: [
      { title: "Audit trail — ChessManager" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Audit trail — ChessManager" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600&display=swap",
      },
    ],
  }),
  // UI guard only — listAcademyAuditEvents independently asserts academy admin
  // and the table's RLS policy scopes rows to the caller's own academy.
  beforeLoad: async () => {
    const membership = await getMyAcademyMembership();
    if (!membership || membership.status !== "active" || !isAcademyAdmin(membership.role)) {
      throw redirect({ to: "/workspace/tournaments" });
    }
  },
  component: AuditTrailPage,
});

const ALL = "all";

function formatWhen(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AuditTrailPage() {
  const fetchEvents = useServerFn(listAcademyAuditEvents);
  const fetchTournaments = useServerFn(listAssignableTournaments);
  const [category, setCategory] = useState<AuditCategory | typeof ALL>(ALL);
  const [action, setAction] = useState<string>(ALL);
  const [tournamentId, setTournamentId] = useState<string>(ALL);

  const events = useQuery({
    queryKey: ["academy-audit", tournamentId],
    queryFn: () =>
      fetchEvents({
        data: { limit: 100, tournament_id: tournamentId === ALL ? null : tournamentId },
      }),
  });

  const tournaments = useQuery({
    queryKey: ["assignable-tournaments"],
    queryFn: () => fetchTournaments(),
  });

  const rows = useMemo(
    () =>
      filterAuditEvents(events.data ?? [], {
        category: category === ALL ? null : category,
        action: action === ALL ? null : action,
      }),
    [events.data, category, action],
  );

  const actionOptions = useMemo(
    () =>
      Object.entries(AUDIT_ACTIONS)
        .filter(([, meta]) => category === ALL || meta.category === category)
        .map(([value, meta]) => ({ value, label: meta.label })),
    [category],
  );

  return (
    <div className="staff-ref">
      <div className="crumbs">
        <span>Admin</span>/<b>Audit trail</b>
      </div>
      <header className="hd">
        <div>
          <p className="lead">
            Every Arbiter access change and every tournament operation in this academy, with the
            actor, the target and what changed. Entries are append-only and never show another
            academy&apos;s activity.
          </p>
          <h1>Audit trail</h1>
        </div>
        <div className="acts">
          <button
            type="button"
            className={`btn${events.isFetching ? " spin" : ""}`}
            onClick={() => events.refetch()}
            disabled={events.isFetching}
          >
            <RefreshCw className="i" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Admin area">
        <Link to="/admin/staff">
          <ShieldCheck className="i" aria-hidden="true" />
          Staff &amp; Arbiters
        </Link>
        <Link to="/admin/audit" aria-current="page">
          <ScrollText className="i" aria-hidden="true" />
          Audit trail
        </Link>
      </nav>

      <section className="card">
        <div className="chd">
          <span className="ico">
            <ScrollText className="i" aria-hidden="true" />
          </span>
          <div>
            <h2 className="ct">Recent activity</h2>
            <p className="sub">Showing the 100 most recent matching events.</p>
          </div>
        </div>

        <div className="flt">
          <select
            className="sel"
            aria-label="Filter by category"
            value={category}
            onChange={(event) => {
              setCategory(event.target.value as AuditCategory | typeof ALL);
              setAction(ALL);
            }}
          >
            <option value={ALL}>All activity</option>
            <option value="access">Access changes</option>
            <option value="operation">Operations</option>
          </select>

          <select
            className="sel"
            aria-label="Filter by action"
            value={action}
            onChange={(event) => setAction(event.target.value)}
          >
            <option value={ALL}>All actions</option>
            {actionOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          <select
            className="sel"
            aria-label="Filter by tournament"
            value={tournamentId}
            onChange={(event) => setTournamentId(event.target.value)}
          >
            <option value={ALL}>All tournaments</option>
            {(tournaments.data ?? []).map((tournament) => (
              <option key={tournament.id} value={tournament.id}>
                {tournament.name}
              </option>
            ))}
          </select>
        </div>

        {events.isPending ? (
          <p className="msg">Loading audit trail…</p>
        ) : events.isError ? (
          <p className="msg err">Could not load the audit trail.</p>
        ) : rows.length === 0 ? (
          <div className="empty">
            <h3>No entries yet</h3>
            <p>No audit entries match these filters yet.</p>
          </div>
        ) : (
          <div className="tw">
            <div className="ahr" aria-hidden="true">
              <span>When</span>
              <span>Action</span>
              <span>Actor</span>
              <span>Target</span>
              <span>Tournament</span>
              <span>Details</span>
            </div>
            {rows.map((event) => {
              const isAccess = auditActionCategory(event.action) === "access";
              return (
                <div key={event.id} className="ar">
                  <span className="mt aw">{formatWhen(event.createdAt)}</span>
                  <span className="aac">
                    <b>{auditActionLabel(event.action)}</b>
                    <span className={`st ${isAccess ? "ok" : "off"}`}>
                      {isAccess ? "access" : "operation"}
                    </span>
                  </span>
                  <span className="aw">
                    <b>{actorLabel(event)}</b>
                    {event.actorRole ? <small className="mt"> ({event.actorRole})</small> : null}
                  </span>
                  <span className="mt aw">{targetLabel(event) ?? "—"}</span>
                  <span className="mt aw">{event.tournamentName ?? "—"}</span>
                  <span className="mt aw">{describeAuditEvent(event)}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
