import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { DetailInfoStrip } from "@/components/common/DetailInfoStrip";
import {
  FilterPopoverButton,
  FilterResetButton,
  FilterSearchInput,
  FilterToolbar,
} from "@/components/common/filter-toolbar";
import { VerifiedOrganiserBadge } from "@/components/registration/public/VerifiedOrganiserBadge";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { PublicAppearanceMenuButton } from "@/components/public/PublicAppearanceControls";
import { PublicAuthAction } from "@/components/public/PublicAuthAction";
import { HypeButton } from "@/components/public/HypeButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  getPublicHomepageTournaments,
  type HomepageTournament,
  type HomepageTournamentSort,
  type HomepageTournamentStatus,
} from "@/services/public/homepageTournaments.functions";
import { getRegistrationState, isLiveListing, listingKind } from "@/lib/public/discovery-state";
import { cn } from "@/lib/utils";
import "@/styles/tournament-discovery.css";

const PAGE_SIZE = 40;
const FORMATS = [
  { value: "dutch_swiss", label: "Swiss" },
  { value: "round_robin", label: "Round robin" },
  { value: "manual", label: "Manual pairing" },
];
const FORMAT_LABELS: Record<string, string> = Object.fromEntries(
  FORMATS.map((format) => [format.value, format.label]),
);

type KindFilter = "all" | "event" | "tournament";

interface Filters {
  search: string;
  location: string;
  status: HomepageTournamentStatus;
  format: string;
  dateFrom: string | null;
  dateTo: string | null;
  sort: HomepageTournamentSort;
}

const EMPTY_FILTERS: Filters = {
  search: "",
  location: "",
  status: "all",
  format: "",
  dateFrom: null,
  dateTo: null,
  sort: "default",
};

function formatLabel(value: string | null | undefined) {
  if (!value) return null;
  return FORMAT_LABELS[value] ?? value.replaceAll("_", " ");
}

function isComposing(event: KeyboardEvent<HTMLInputElement>) {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

export function TournamentDiscoveryPage() {
  const fetchTournaments = useServerFn(getPublicHomepageTournaments);
  const [searchInput, setSearchInput] = useState("");
  const [locationInput, setLocationInput] = useState("");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(0);
  const [kind, setKind] = useState<KindFilter>("all");

  const results = useQuery({
    queryKey: ["public-homepage-tournaments", "all", filters, page],
    queryFn: () =>
      fetchTournaments({
        data: { ...filters, limit: PAGE_SIZE, offset: page * PAGE_SIZE },
      }),
    staleTime: 60_000,
  });

  function updateFilters(patch: Partial<Filters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(0);
  }

  function applySearch() {
    const next = searchInput.trim();
    setFilters((current) => (current.search === next ? current : { ...current, search: next }));
    setPage(0);
  }

  function commitLocation() {
    const next = locationInput.trim();
    setFilters((current) => (current.location === next ? current : { ...current, location: next }));
    setPage(0);
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || isComposing(event)) return;
    applySearch();
  }

  function handleLocationKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || isComposing(event)) return;
    commitLocation();
  }

  function clearFilters() {
    setSearchInput("");
    setLocationInput("");
    setFilters(EMPTY_FILTERS);
    setKind("all");
    setPage(0);
  }

  const activeFilterCount =
    (kind !== "all" ? 1 : 0) +
    (filters.status !== "all" ? 1 : 0) +
    (filters.location ? 1 : 0) +
    (filters.format ? 1 : 0) +
    (filters.dateFrom ? 1 : 0) +
    (filters.dateTo ? 1 : 0) +
    (filters.sort !== "default" ? 1 : 0);
  const hasQuery = activeFilterCount > 0 || filters.search !== "";

  const totalPages = Math.ceil((results.data?.total ?? 0) / PAGE_SIZE);
  const visibleItems = (results.data?.items ?? []).filter(
    (item) => kind === "all" || listingKind(item) === kind,
  );

  return (
    <div className="td-discovery public-ui min-h-screen bg-background text-foreground">
      <TournamentDiscoveryHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pb-16 pt-7 sm:px-6 sm:pt-9">
        <div className="td-discovery-topbar">
          <header className="td-discovery-hero">
            <h1>Tournaments</h1>
          </header>

          <FilterToolbar label="Tournament discovery filters" className="td-discovery-toolbar">
            <FilterSearchInput
              id="tournament-discovery-search"
              className="td-discovery-search"
              value={searchInput}
              onChange={setSearchInput}
              onKeyDown={handleSearchKeyDown}
              onBlur={applySearch}
              placeholder="Search tournaments, events or academies…"
              label="Search tournaments, events or academies"
            />

            <FilterPopoverButton
              label="Filter tournaments and events"
              activeCount={activeFilterCount}
              contentClassName="max-h-[var(--radix-popover-content-available-height)] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto"
            >
              <div className="space-y-1">
                <Label htmlFor="tournament-type-filter">Type</Label>
                <Select
                  value={kind}
                  onValueChange={(value) => {
                    setKind(value as KindFilter);
                    setPage(0);
                  }}
                >
                  <SelectTrigger id="tournament-type-filter" aria-label="Listing type filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Events and tournaments</SelectItem>
                    <SelectItem value="event">Events</SelectItem>
                    <SelectItem value="tournament">Standalone tournaments</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="tournament-status-filter">Status</Label>
                <Select
                  value={filters.status}
                  onValueChange={(value) =>
                    updateFilters({ status: value as HomepageTournamentStatus })
                  }
                >
                  <SelectTrigger id="tournament-status-filter" aria-label="Status filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="live">Live</SelectItem>
                    <SelectItem value="upcoming">Upcoming</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="tournament-sort-filter">Sort by</Label>
                <Select
                  value={filters.sort}
                  onValueChange={(value) =>
                    updateFilters({ sort: value as HomepageTournamentSort })
                  }
                >
                  <SelectTrigger id="tournament-sort-filter" aria-label="Sort tournaments">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Default</SelectItem>
                    <SelectItem value="hyped">Most hyped</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="tournament-location-filter">Location</Label>
                <Input
                  id="tournament-location-filter"
                  value={locationInput}
                  onChange={(event) => setLocationInput(event.target.value)}
                  onBlur={commitLocation}
                  onKeyDown={handleLocationKeyDown}
                  placeholder="City or venue"
                  maxLength={120}
                  autoComplete="off"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="tournament-format-filter">Format</Label>
                <Select
                  value={filters.format || "all"}
                  onValueChange={(value) => updateFilters({ format: value === "all" ? "" : value })}
                >
                  <SelectTrigger id="tournament-format-filter" aria-label="Format filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All formats</SelectItem>
                    {FORMATS.map((format) => (
                      <SelectItem key={format.value} value={format.value}>
                        {format.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="tournament-date-from">From</Label>
                  <Input
                    id="tournament-date-from"
                    type="date"
                    value={filters.dateFrom ?? ""}
                    max={filters.dateTo ?? undefined}
                    onChange={(event) => updateFilters({ dateFrom: event.target.value || null })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="tournament-date-to">To</Label>
                  <Input
                    id="tournament-date-to"
                    type="date"
                    value={filters.dateTo ?? ""}
                    min={filters.dateFrom ?? undefined}
                    onChange={(event) => updateFilters({ dateTo: event.target.value || null })}
                  />
                </div>
              </div>

              <FilterResetButton onClick={clearFilters}>Clear filters</FilterResetButton>
            </FilterPopoverButton>
          </FilterToolbar>
        </div>

        <section className="td-discovery-section" aria-label="Published tournaments and events">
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
          ) : visibleItems.length === 0 ? (
            <div className="td-discovery-message">
              <h3>No listings match these filters</h3>
              <p>Try widening your dates or clearing one of the filters.</p>
              {hasQuery ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={clearFilters}
                >
                  Clear filters
                </Button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="td-discovery-grid">
                {visibleItems.map((item) => (
                  <TournamentCard key={item.submission_id} tournament={item} />
                ))}
              </div>
              {totalPages > 1 ? (
                <nav className="td-pagination" aria-label="Tournament result pages">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((current) => Math.max(0, current - 1))}
                    disabled={page === 0 || results.isFetching}
                  >
                    <ArrowLeft aria-hidden="true" /> Previous
                  </Button>
                  <span aria-live="polite">
                    Page {page + 1} of {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((current) => Math.min(totalPages - 1, current + 1))}
                    disabled={page >= totalPages - 1 || results.isFetching}
                  >
                    Next <ArrowRight aria-hidden="true" />
                  </Button>
                </nav>
              ) : null}
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function TournamentDiscoveryHeader() {
  return (
    <header className="border-b border-border/70 bg-card/40">
      <div className="mx-auto flex min-h-12 w-full max-w-6xl items-center gap-3 px-4 py-2 sm:px-6">
        <Link to="/" aria-label="ChessManager home" className="shrink-0">
          <ChessManagerLogo className="block h-7 w-auto" />
        </Link>
        <div className="td-discovery-header-actions ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <PublicAuthAction />
          <PublicAppearanceMenuButton className="td-discovery-menu-button" />
        </div>
      </div>
    </header>
  );
}

function RegistrationStatusBadge({ item }: { item: HomepageTournament }) {
  const state = getRegistrationState(item);
  const open = state.key === "open";
  return (
    <Badge
      variant={open ? "default" : "secondary"}
      className="td-registration-badge ml-auto shrink-0 gap-1.5 whitespace-nowrap"
      data-registration-state={state.key}
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          open ? "bg-primary-foreground" : "bg-text-muted",
        )}
        aria-hidden="true"
      />
      {state.label}
    </Badge>
  );
}

function ListingLiveMarker({ item }: { item: HomepageTournament }) {
  return (
    <div className="td-card-labels">
      {isLiveListing(item) ? (
        <span className="td-listing-live">
          <span aria-hidden="true" />
          Live
        </span>
      ) : null}
    </div>
  );
}

function AcademyLine({
  name,
  logo,
  verified,
  hypeSlot,
}: {
  name: string;
  logo: string | null | undefined;
  verified: boolean;
  hypeSlot?: ReactNode;
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <div className="td-academy-row">
      <div className="td-academy-line">
        {logo ? (
          <img src={logo} alt="" loading="lazy" />
        ) : (
          <span className="td-academy-initials" aria-hidden="true">
            {initials || "CM"}
          </span>
        )}
        <span className="td-academy-name">{name}</span>
        <VerifiedOrganiserBadge verified={verified} className="td-academy-verified" />
      </div>
      {hypeSlot ? <div className="td-academy-hype">{hypeSlot}</div> : null}
    </div>
  );
}

function CardActions({ action }: { action: ReactNode }) {
  return (
    <div className="td-card-actions">
      <div className="td-card-view">{action}</div>
    </div>
  );
}

function academyHypeSlot(item: HomepageTournament) {
  if (item.hype_count === null || item.hype_count === undefined) return undefined;
  if (!listingHypeTarget(item)) return undefined;
  return <CardHype item={item} />;
}

function listingHypeTarget(item: HomepageTournament) {
  if (listingKind(item) === "event") {
    return item.event_id ? { type: "event" as const, id: item.event_id } : null;
  }
  return item.tournament_id ? { type: "tournament" as const, id: item.tournament_id } : null;
}

function CardHype({ item }: { item: HomepageTournament }) {
  if (item.hype_count === null || item.hype_count === undefined) return null;
  const target = listingHypeTarget(item);
  if (!target) return null;
  return (
    <HypeButton
      listingType={target.type}
      listingId={target.id}
      listingName={item.name}
      count={item.hype_count}
      hyped={item.viewer_hyped === true}
      size="sm"
      className="td-card-hype"
    />
  );
}

function CardActionLink({
  item,
  variant,
}: {
  item: HomepageTournament;
  variant: "hitarea" | "cta";
}) {
  const kind = listingKind(item);
  const registrationOpen = item.registration_available === true;
  const className = variant === "hitarea" ? "td-card-hitarea" : "td-card-view-link";
  const actionClassName = registrationOpen ? `${className} td-card-register-button` : className;
  const ariaLabel =
    variant === "hitarea"
      ? registrationOpen
        ? `Register for ${item.name}`
        : kind === "event"
          ? `View event ${item.name}`
          : `View tournament ${item.name}`
      : undefined;
  const content =
    variant === "hitarea" ? null : (
      <>
        {registrationOpen ? "Register" : kind === "event" ? "View event" : "View tournament"}{" "}
        <ArrowRight size={16} aria-hidden="true" />
      </>
    );

  if (kind === "event") {
    return registrationOpen ? (
      <Link
        to="/register/event/$slug"
        params={{ slug: item.slug }}
        className={actionClassName}
        aria-label={ariaLabel}
      >
        {content}
      </Link>
    ) : (
      <Link
        to="/event/$slug"
        params={{ slug: item.slug }}
        className={actionClassName}
        aria-label={ariaLabel}
      >
        {content}
      </Link>
    );
  }

  return registrationOpen ? (
    <Link
      to="/t/$slug/register"
      params={{ slug: item.slug }}
      className={actionClassName}
      aria-label={ariaLabel}
    >
      {content}
    </Link>
  ) : (
    <Link
      to="/t/$slug"
      params={{ slug: item.slug }}
      search={{ tab: "results" }}
      className={actionClassName}
      aria-label={ariaLabel}
    >
      {content}
    </Link>
  );
}

export function TournamentCard({ tournament }: { tournament: HomepageTournament }) {
  if (listingKind(tournament) === "event") return <EventCard event={tournament} />;

  return (
    <article className="td-tournament-card">
      <CardActionLink item={tournament} variant="hitarea" />
      <div className="td-card-top">
        <ListingLiveMarker item={tournament} />
        <RegistrationStatusBadge item={tournament} />
      </div>
      <h3>{tournament.name}</h3>
      <AcademyLine
        name={tournament.academy_name}
        logo={tournament.academy_logo}
        verified={tournament.academy_verified === true}
        hypeSlot={academyHypeSlot(tournament)}
      />
      <DetailInfoStrip
        variant="card"
        hideField
        live={isLiveListing(tournament)}
        ariaLabel="Tournament dates and venue"
        startDate={tournament.start_date}
        endDate={tournament.end_date}
        venue={tournament.venue}
        location={tournament.city || null}
      />
      <CardActions action={<CardActionLink item={tournament} variant="cta" />} />
    </article>
  );
}

export function EventCard({ event }: { event: HomepageTournament }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const sections = event.sections ?? [];
  const includedCount = event.section_count ?? sections.length;

  return (
    <article className="td-tournament-card td-event-card">
      <CardActionLink item={event} variant="hitarea" />
      <div className="td-event-banner-frame">
        <img
          className="td-event-banner"
          src={event.banner_url || "/defaults/event-banner.svg"}
          alt={event.banner_url ? `${event.name} event banner` : ""}
          loading="lazy"
        />
        <div className="td-card-overlay">
          <ListingLiveMarker item={event} />
          <RegistrationStatusBadge item={event} />
        </div>
      </div>
      <h3>{event.name}</h3>
      <AcademyLine
        name={event.academy_name}
        logo={event.academy_logo}
        verified={event.academy_verified === true}
        hypeSlot={academyHypeSlot(event)}
      />
      <DetailInfoStrip
        variant="card"
        hideField
        live={isLiveListing(event)}
        ariaLabel="Event dates and venue"
        startDate={event.start_date}
        endDate={event.end_date}
        venue={event.venue}
        location={event.city || null}
      />
      {includedCount > 0 || sections.length > 0 ? (
        <div className="td-event-tournaments">
          {sections.length > 0 ? (
            <button
              type="button"
              className="td-event-tournaments-toggle"
              aria-expanded={expanded}
              aria-controls={listId}
              onClick={() => setExpanded((value) => !value)}
            >
              <span className="td-event-tournaments-label">Tournaments</span>{" "}
              <span className="td-event-tournaments-count">{includedCount}</span>{" "}
              <span className="td-event-tournaments-action">
                {expanded ? "Show less" : "Show all"}
                <ChevronDown
                  className={cn("td-event-tournaments-chevron", expanded && "is-open")}
                  aria-hidden="true"
                />
              </span>
            </button>
          ) : (
            <div className="td-event-tournaments-toggle td-event-tournaments-static">
              <span className="td-event-tournaments-label">Tournaments</span>
              <span className="td-event-tournaments-count">{includedCount}</span>
            </div>
          )}
          {sections.length > 0 ? (
            <ul id={listId} className="td-event-tournaments-list" hidden={!expanded}>
              {sections.map((section, index) => {
                const sectionFormat = formatLabel(section.category);
                return (
                  <li key={`${section.name}-${section.category ?? "section"}-${index}`}>
                    <span className="td-section-name">{section.name}</span>
                    {sectionFormat ? (
                      <span className="td-section-format">{sectionFormat}</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
      <CardActions action={<CardActionLink item={event} variant="cta" />} />
    </article>
  );
}
