import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  MapPin,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import {
  getPublicHomepageTournaments,
  type HomepageTournament,
  type HomepageTournamentStatus,
} from "@/services/public/homepageTournaments.functions";
import "@/styles/tournament-discovery.css";

const PAGE_SIZE = 12;
const FORMATS = [
  { value: "dutch_swiss", label: "Swiss" },
  { value: "round_robin", label: "Round robin" },
  { value: "manual", label: "Manual pairing" },
];

interface Filters {
  search: string;
  location: string;
  status: HomepageTournamentStatus;
  format: string;
  dateFrom: string | null;
  dateTo: string | null;
}

const EMPTY_FILTERS: Filters = {
  search: "",
  location: "",
  status: "all",
  format: "",
  dateFrom: null,
  dateTo: null,
};

export function TournamentDiscoveryPage() {
  const fetchTournaments = useServerFn(getPublicHomepageTournaments);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(0);

  const live = useQuery({
    queryKey: ["public-homepage-tournaments", "live"],
    queryFn: () => fetchTournaments({ data: { status: "live", limit: 4, offset: 0 } }),
    staleTime: 60_000,
  });
  const upcoming = useQuery({
    queryKey: ["public-homepage-tournaments", "upcoming"],
    queryFn: () => fetchTournaments({ data: { status: "upcoming", limit: 4, offset: 0 } }),
    staleTime: 60_000,
  });
  const results = useQuery({
    queryKey: ["public-homepage-tournaments", "all", filters, page],
    queryFn: () =>
      fetchTournaments({
        data: { ...filters, limit: PAGE_SIZE, offset: page * PAGE_SIZE },
      }),
    staleTime: 60_000,
  });

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters({
      ...draft,
      search: draft.search.trim(),
      location: draft.location.trim(),
    });
    setPage(0);
  }

  function clearFilters() {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(0);
  }

  const totalPages = Math.ceil((results.data?.total ?? 0) / PAGE_SIZE);

  return (
    <div className="td-discovery public-ui min-h-screen bg-background text-foreground">
      <PublicResultsHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
        <header className="td-discovery-hero">
          <div className="td-discovery-kicker">ChessManager organizers</div>
          <div className="td-discovery-title-row">
            <div>
              <h1>Discover Chess Tournaments and Events</h1>
              <p>
                Explore approved tournaments and multi-tournament events from ChessManager
                organizers.
              </p>
            </div>
          </div>
        </header>

        <section className="td-discovery-section" aria-labelledby="live-title">
          <div className="td-section-heading">
            <div>
              <p className="td-section-eyebrow">On the board now</p>
              <h2 id="live-title">Live tournaments and events</h2>
            </div>
            <span className="td-live-key">
              <span aria-hidden="true" /> LIVE NOW
            </span>
          </div>
          <TournamentStrip
            items={live.data?.items ?? []}
            isLoading={live.isPending}
            isError={live.isError}
            emptyTitle="No live tournaments right now"
            emptyDescription="Check back soon, or browse upcoming events below."
          />
        </section>

        <section className="td-discovery-section" aria-labelledby="upcoming-title">
          <div className="td-section-heading">
            <div>
              <p className="td-section-eyebrow">Plan your next game</p>
              <h2 id="upcoming-title">Upcoming tournaments and events</h2>
            </div>
          </div>
          <TournamentStrip
            items={upcoming.data?.items ?? []}
            isLoading={upcoming.isPending}
            isError={upcoming.isError}
            emptyTitle="No upcoming tournaments listed"
            emptyDescription="Academies publish approved tournaments here as dates are announced."
          />
        </section>

        <section className="td-discovery-section" aria-labelledby="all-title">
          <div className="td-section-heading">
            <div>
              <p className="td-section-eyebrow">Find the right field</p>
              <h2 id="all-title">View all tournaments</h2>
            </div>
            {results.data ? (
              <span className="td-results-count">{results.data.total} listed</span>
            ) : null}
          </div>

          <form className="td-filter-panel" onSubmit={applyFilters}>
            <div className="td-filter-grid">
              <label className="td-filter-field td-filter-search">
                <span>Tournament or event</span>
                <span className="td-input-wrap">
                  <Search size={17} aria-hidden="true" />
                  <input
                    value={draft.search}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, search: event.target.value }))
                    }
                    placeholder="Search tournaments and events"
                    maxLength={120}
                  />
                </span>
              </label>
              <label className="td-filter-field">
                <span>Location</span>
                <span className="td-input-wrap">
                  <MapPin size={16} aria-hidden="true" />
                  <input
                    value={draft.location}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, location: event.target.value }))
                    }
                    placeholder="City or venue"
                    maxLength={120}
                  />
                </span>
              </label>
              <label className="td-filter-field">
                <span>Status</span>
                <select
                  value={draft.status}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      status: event.target.value as HomepageTournamentStatus,
                    }))
                  }
                >
                  <option value="all">All published tournaments</option>
                  <option value="live">Live now</option>
                  <option value="upcoming">Upcoming</option>
                </select>
              </label>
              <label className="td-filter-field">
                <span>Format</span>
                <select
                  value={draft.format}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, format: event.target.value }))
                  }
                >
                  <option value="">All formats</option>
                  {FORMATS.map((format) => (
                    <option key={format.value} value={format.value}>
                      {format.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="td-filter-field">
                <span>From</span>
                <input
                  type="date"
                  value={draft.dateFrom ?? ""}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, dateFrom: event.target.value || null }))
                  }
                />
              </label>
              <label className="td-filter-field">
                <span>To</span>
                <input
                  type="date"
                  value={draft.dateTo ?? ""}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, dateTo: event.target.value || null }))
                  }
                />
              </label>
            </div>
            <div className="td-filter-actions">
              <span className="td-filter-note">
                <SlidersHorizontal size={15} aria-hidden="true" /> Refine the public listings
              </span>
              <div className="td-filter-buttons">
                <button type="button" className="td-button td-button-quiet" onClick={clearFilters}>
                  Clear filters
                </button>
                <button type="submit" className="td-button td-button-primary">
                  Apply filters
                </button>
              </div>
            </div>
          </form>

          {results.isError ? (
            <div className="td-discovery-message" role="alert">
              <h3>Discovery is temporarily unavailable</h3>
              <p>We couldn&apos;t load the tournament listings. Please try again later.</p>
            </div>
          ) : results.isPending ? (
            <div className="td-discovery-grid" aria-label="Loading tournaments" aria-busy="true">
              {Array.from({ length: 3 }, (_, index) => (
                <div className="td-card-skeleton" key={index} />
              ))}
            </div>
          ) : results.data.items.length === 0 ? (
            <div className="td-discovery-message">
              <h3>No tournaments match these filters</h3>
              <p>Try widening your dates or clearing one of the filters.</p>
              <button type="button" className="td-button td-button-quiet" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          ) : (
            <>
              <div className="td-discovery-grid">
                {results.data.items.map((item) => (
                  <TournamentCard key={item.submission_id} tournament={item} />
                ))}
              </div>
              {totalPages > 1 ? (
                <nav className="td-pagination" aria-label="Tournament result pages">
                  <button
                    type="button"
                    className="td-page-button"
                    onClick={() => setPage((current) => Math.max(0, current - 1))}
                    disabled={page === 0 || results.isFetching}
                  >
                    <ArrowLeft size={16} aria-hidden="true" /> Previous
                  </button>
                  <span aria-live="polite">
                    Page {page + 1} of {totalPages}
                  </span>
                  <button
                    type="button"
                    className="td-page-button"
                    onClick={() => setPage((current) => Math.min(totalPages - 1, current + 1))}
                    disabled={page >= totalPages - 1 || results.isFetching}
                  >
                    Next <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </nav>
              ) : null}
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function TournamentStrip({
  items,
  isLoading,
  isError,
  emptyTitle,
  emptyDescription,
}: {
  items: HomepageTournament[];
  isLoading: boolean;
  isError: boolean;
  emptyTitle: string;
  emptyDescription: string;
}) {
  if (isError) {
    return (
      <div className="td-strip-error" role="status">
        This section couldn&apos;t be loaded right now.
      </div>
    );
  }
  if (isLoading) {
    return (
      <div className="td-discovery-grid" aria-busy="true">
        {Array.from({ length: 2 }, (_, index) => (
          <div className="td-card-skeleton" key={index} />
        ))}
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="td-discovery-message td-discovery-message-compact">
        <h3>{emptyTitle}</h3>
        <p>{emptyDescription}</p>
      </div>
    );
  }
  return (
    <div className="td-discovery-grid">
      {items.map((item) => (
        <TournamentCard key={item.submission_id} tournament={item} />
      ))}
    </div>
  );
}

function TournamentCard({ tournament }: { tournament: HomepageTournament }) {
  if (tournament.target_type === "event") return <EventCard event={tournament} />;
  const isLive = tournament.tournament_status === "running";
  const statusLabels: Record<string, string> = {
    registration: "UPCOMING",
    running: "LIVE NOW",
    finished: "COMPLETED",
    archived: "ARCHIVED",
    draft: "PUBLISHED",
  };
  const format = tournament.pairing_system
    ? (FORMATS.find((item) => item.value === tournament.pairing_system)?.label ??
      tournament.pairing_system)
    : "Tournament";
  const startDate = tournament.start_date
    ? new Date(`${tournament.start_date}T00:00:00`).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  const location = [tournament.venue, tournament.city].filter(Boolean).join(" · ");
  const initials = tournament.academy_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <article className="td-tournament-card">
      <div className="td-card-topline">
        <span className={isLive ? "td-status-live" : "td-status-upcoming"}>
          {isLive ? <span aria-hidden="true" /> : <CalendarDays size={14} aria-hidden="true" />}
          {statusLabels[tournament.tournament_status] ?? "PUBLISHED"}
        </span>
        {tournament.registration_available ? (
          <span className="td-registration-available">Registration open</span>
        ) : null}
      </div>
      <h3>
        <Link to="/t/$slug" params={{ slug: tournament.slug }} search={{ tab: "results" }}>
          {tournament.name}
        </Link>
      </h3>
      <div className="td-academy-line">
        {tournament.academy_logo ? (
          <img src={tournament.academy_logo} alt="" loading="lazy" />
        ) : (
          <span className="td-academy-initials" aria-hidden="true">
            {initials || "CM"}
          </span>
        )}
        <span>{tournament.academy_name}</span>
      </div>
      <dl className="td-tournament-meta">
        <div>
          <dt>
            <CalendarDays size={15} aria-hidden="true" /> Date
          </dt>
          <dd>{startDate ?? "Date not announced"}</dd>
        </div>
        {location ? (
          <div>
            <dt>
              <MapPin size={15} aria-hidden="true" /> Venue
            </dt>
            <dd>{location}</dd>
          </div>
        ) : null}
        <div>
          <dt>Format</dt>
          <dd>
            {format}
            {tournament.num_rounds ? ` · ${tournament.num_rounds} rounds` : ""}
          </dd>
        </div>
      </dl>
      <div className="td-card-actions">
        <Link
          className="td-card-primary-link"
          to="/t/$slug"
          params={{ slug: tournament.slug }}
          search={{ tab: "results" }}
        >
          View tournament <ArrowRight size={16} aria-hidden="true" />
        </Link>
        {tournament.registration_available ? (
          <Link
            className="td-card-register-link"
            to="/t/$slug/register"
            params={{ slug: tournament.slug }}
          >
            Register
          </Link>
        ) : null}
      </div>
    </article>
  );
}

function EventCard({ event }: { event: HomepageTournament }) {
  const isLive = event.tournament_status === "running";
  const dates = [
    event.start_date,
    event.end_date && event.end_date !== event.start_date ? event.end_date : null,
  ]
    .filter(Boolean)
    .map((date) =>
      new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    );
  const location = [event.venue, event.city].filter(Boolean).join(" · ");
  const sections = event.sections ?? [];
  const initials = event.academy_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <article className="td-tournament-card td-event-card">
      <img
        className="td-event-banner"
        src={event.banner_url || "/defaults/event-banner.svg"}
        alt={event.banner_url ? `${event.name} event banner` : ""}
        loading="lazy"
      />
      <div className="td-card-topline">
        <span className={isLive ? "td-status-live" : "td-status-upcoming"}>
          {isLive ? <span aria-hidden="true" /> : <CalendarDays size={14} aria-hidden="true" />}
          {isLive ? "LIVE EVENT" : "EVENT"}
        </span>
        {event.registration_available ? (
          <span className="td-registration-available">Registration open</span>
        ) : null}
      </div>
      <h3>
        <Link to="/event/$slug" params={{ slug: event.slug }}>
          {event.name}
        </Link>
      </h3>
      <div className="td-academy-line">
        {event.academy_logo ? (
          <img src={event.academy_logo} alt="" loading="lazy" />
        ) : (
          <span className="td-academy-initials" aria-hidden="true">
            {initials || "CM"}
          </span>
        )}
        <span>{event.academy_name}</span>
      </div>
      <dl className="td-tournament-meta">
        <div>
          <dt>
            <CalendarDays size={15} aria-hidden="true" /> Date
          </dt>
          <dd>{dates.join(" – ") || "Date not announced"}</dd>
        </div>
        {location ? (
          <div>
            <dt>
              <MapPin size={15} aria-hidden="true" /> Venue
            </dt>
            <dd>{location}</dd>
          </div>
        ) : null}
        <div>
          <dt>Tournaments</dt>
          <dd>{event.section_count ?? sections.length}</dd>
        </div>
        {sections.length ? (
          <div className="td-event-sections">
            <dt>Included</dt>
            <dd>
              {sections
                .map(
                  (section) =>
                    `${section.name}${section.category ? ` · ${section.category.replaceAll("_", " ")}` : ""}`,
                )
                .join("; ")}
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="td-card-actions">
        <Link className="td-card-primary-link" to="/event/$slug" params={{ slug: event.slug }}>
          View event <ArrowRight size={16} aria-hidden="true" />
        </Link>
        {event.registration_available ? (
          <Link
            className="td-card-register-link"
            to="/register/event/$slug"
            params={{ slug: event.slug }}
          >
            Register
          </Link>
        ) : null}
      </div>
    </article>
  );
}
