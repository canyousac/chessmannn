/**
 * Tournament settings fields — the single implementation of the tournament
 * configuration form body.
 *
 * Rendered by two shells and nothing else:
 *   - `TournamentForm` (dialog) for **creating** a tournament, `layout="flat"`,
 *   - `/tournaments/$slug/settings` (full page) for **editing** one, which uses
 *     `layout="cards"` to render the same controls as a compact card grid.
 *
 * There is deliberately no second copy of this logic — both layouts render the
 * very same field components.
 *
 * The settings UI does not expose the slug, the registration code or the player
 * display configuration; those values stay on the tournament record (public
 * links and registration numbering keep working unchanged) and are simply not
 * editable here.
 *
 * Tiebreaks: an empty list means "all applicable tiebreaks for the format"
 * (resolved in `@/lib/tournaments/tiebreaks`). An explicit list overrides it.
 */
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ExternalLink,
  Info,
  Layers,
  MapPin,
  Minus,
  Plus,
  Repeat,
  Ticket,
  Trophy,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TournamentCreateFields } from "@/components/tournaments/TournamentCreateFields";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { shareableRegistrationPath } from "@/lib/registration/public-link";
import { listEvents } from "@/services/events/events.functions";
import type { TournamentRegistrationState } from "@/hooks/useTournamentRegistration";
import type { Tournament } from "@/services/tournament/tournaments.functions";
import {
  TIEBREAK_KEYS,
  TIEBREAK_LABELS,
  type TiebreakKey,
  type TournamentInput,
} from "@/services/tournament/tournaments.schema";
import { normalizePlayerFields, type TournamentPlayerField } from "@/lib/tournaments/player-fields";
import {
  TOURNAMENT_MODES,
  TOURNAMENT_MODE_LABELS,
} from "@/services/online/online-tournaments.types";

export interface TournamentFormFieldsProps {
  values: TournamentInput;
  /** Patch a single field; the shell owns the state container. */
  set: <K extends keyof TournamentInput>(key: K, value: TournamentInput[K]) => void;
  initial?: Tournament | null;
  /** Preselected event when opened from an event detail page. */
  lockedEventId?: string | null;
  /** Registration configuration for an existing tournament (Phase 2.6). */
  registration?: TournamentRegistrationState;
  onOpenRegistrationBuilder?: () => void;
  /** Gates the supporting queries while the shell is closed. */
  active?: boolean;
  /**
   * `flat` (default) = the historical single-column dialog body.
   * `cards` = the compact settings-console card grid.
   */
  layout?: "flat" | "cards";
  /**
   * `create` shows only the five fields needed to create a tournament.
   * `edit` (default) shows the full settings console.
   */
  mode?: "create" | "edit";
}

/** Default values for a create/edit session. */
export function tournamentFormDefaults(
  initial?: Tournament | null,
  lockedEventId?: string | null,
): TournamentInput {
  return {
    event_id: initial?.event_id ?? lockedEventId ?? null,
    venue: initial?.venue ?? null,
    venue_address: initial?.venue_address ?? null,
    venue_maps_url: initial?.venue_maps_url ?? null,
    start_date: initial?.start_date ?? null,
    end_date: initial?.end_date ?? null,
    name: initial?.name ?? "",
    slug: initial?.slug ?? "",
    registration_code: initial?.registration_code ?? "",
    num_rounds: initial?.num_rounds ?? 5,
    pairing_system: (initial?.pairing_system ?? "dutch_swiss") as TournamentInput["pairing_system"],
    // Offline is the historical behaviour and stays the default for everyone.
    mode: (initial?.mode ?? "offline") as TournamentInput["mode"],
    tiebreak_order: (initial?.tiebreak_order ?? []) as TiebreakKey[],
    // New tournaments are published by default; editing keeps the stored value.
    is_public: initial?.is_public ?? true,
    // undefined = keep the tournament's current configuration (explicit value
    // or server-resolved fallback); an array = the organizer chose explicitly.
    player_fields: initial?.player_fields
      ? (normalizePlayerFields(initial.player_fields) as TournamentPlayerField[])
      : undefined,
  };
}

export function TournamentFormFields({
  values,
  set,
  initial,
  lockedEventId,
  registration,
  onOpenRegistrationBuilder,
  active = true,
  layout = "flat",
  mode = "edit",
}: TournamentFormFieldsProps) {
  const eventsFn = useServerFn(listEvents);

  const eventsQuery = useQuery({
    queryKey: ["events", "picker"],
    queryFn: () => eventsFn({ data: undefined }),
    enabled: mode === "edit" && active && !lockedEventId,
    staleTime: 60_000,
  });

  // The effective configuration for a tournament that never set one
  // explicitly: resolved by the server, so the toggles show what the
  // tournament actually renders today.
  const isSection = Boolean(values.event_id);
  const events = eventsQuery.data ?? [];

  const identity = <IdentityFields values={values} set={set} />;
  const createAs = lockedEventId ? null : (
    <CreateAsField values={values} set={set} events={events} bordered={layout === "flat"} />
  );
  const structure = <StructureFields values={values} set={set} />;
  const venue = (
    <VenueFields values={values} set={set} isSection={isSection} compact={layout === "cards"} />
  );
  const registrationBlock = registration ? (
    <RegistrationSettings
      registration={registration}
      onOpenBuilder={onOpenRegistrationBuilder}
      layout={layout}
      rounds={values.num_rounds}
      slug={initial?.slug ?? null}
    />
  ) : null;

  if (mode === "create") {
    return <TournamentCreateFields values={values} set={set} />;
  }

  if (layout === "cards") {
    return (
      <div className="td-bento">
        <SettingsCard title="General Info" className="td-general">
          {identity}
          {createAs}
        </SettingsCard>
        <SettingsCard
          title="Tournament Structure"
          className="td-structure"
          summary={`${values.num_rounds} rounds · ${values.pairing_system === "dutch_swiss" ? "Dutch Swiss" : values.pairing_system === "round_robin" ? "Round Robin" : "Manual"}`}
        >
          {structure}
        </SettingsCard>
        <SettingsCard title="Venue Details" className="td-venue">
          {venue}
        </SettingsCard>
        <VenuePreview values={values} />
        {registrationBlock}
      </div>
    );
  }

  return (
    <>
      {identity}
      {createAs}
      {structure}
      <div className="space-y-3 rounded border border-border p-3 sm:col-span-2">
        <div>
          <div className="type-subheadline font-medium">Venue</div>
          <div className="type-caption-1 text-muted-foreground">
            Shown on registration tickets and passes.
            {isSection ? " Leave empty to inherit from the event." : ""}
          </div>
        </div>
        {venue}
      </div>

      {registrationBlock}
    </>
  );
}

/** Help text collapsed into an accessible info icon with a tooltip. */
function InfoHint({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Info className="size-3.5" aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs type-caption-1 leading-relaxed">
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Compact settings card shell used by the settings console layout. */
function SettingsCard({
  title,
  className,
  summary,
  children,
}: {
  title: React.ReactNode;
  className?: string;
  summary?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("td-card", className)}>
      <div className="td-card-head">
        <h2>{title}</h2>
        {summary ? <span className="td-summary">{summary}</span> : null}
      </div>
      <div className="td-fields">{children}</div>
    </section>
  );
}

function VenuePreview({ values }: { values: TournamentInput }) {
  const venue = values.venue?.trim();
  const address = values.venue_address?.trim();
  const maps = values.venue_maps_url?.trim();
  const query = [venue, address].filter(Boolean).join(" ");
  const href =
    maps && /^https?:\/\//i.test(maps)
      ? maps
      : query
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
        : undefined;
  return (
    <section className="td-preview">
      <div className="td-preview-top">
        Venue preview
        <span className="td-icon">
          <MapPin aria-hidden="true" />
        </span>
      </div>
      <div className="td-preview-name">{venue || "TBC"}</div>
      <div className="td-preview-address">{address || "Location to be confirmed"}</div>
      <Button asChild variant="default" size="icon" className="td-map-link">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open in Maps"
          aria-disabled={!href}
          tabIndex={href ? 0 : -1}
        >
          <ArrowUpRight aria-hidden="true" />
        </a>
      </Button>
    </section>
  );
}

function IdentityFields({
  values,
  set,
}: {
  values: TournamentInput;
  set: TournamentFormFieldsProps["set"];
}) {
  return (
    <div className="space-y-2 sm:col-span-2">
      <Label htmlFor="tname">Name *</Label>
      <Input
        id="tname"
        required
        minLength={2}
        value={values.name}
        onChange={(e) => set("name", e.target.value)}
      />
    </div>
  );
}

function CreateAsField({
  values,
  set,
  events,
  bordered,
}: {
  values: TournamentInput;
  set: TournamentFormFieldsProps["set"];
  events: { id: string; name: string }[];
  bordered: boolean;
}) {
  const isSection = Boolean(values.event_id);
  return (
    <div
      className={cn(
        "space-y-2 sm:col-span-2",
        bordered ? "rounded border border-border p-3" : "pt-1",
      )}
    >
      <Label>Create as</Label>
      <div className="flex flex-wrap items-center gap-4 type-subheadline">
        <label className="td-type flex items-center gap-2">
          <input
            type="radio"
            name="create-as"
            checked={!isSection}
            onChange={() => set("event_id", null)}
          />
          <span className="td-icon">
            <Trophy aria-hidden="true" />
          </span>
          <span>
            <b>Standalone tournament</b>
            <small>Runs on its own</small>
          </span>
        </label>
        <label className="td-type flex items-center gap-2">
          <input
            type="radio"
            name="create-as"
            checked={isSection}
            onChange={() => set("event_id", events[0]?.id ?? null)}
            disabled={events.length === 0}
          />
          <span className="td-icon">
            <Layers aria-hidden="true" />
          </span>
          <span>
            <b>Event section</b>
            <small>Part of a larger event</small>
          </span>
        </label>
      </div>
      {isSection ? (
        <Select value={values.event_id ?? ""} onValueChange={(v) => set("event_id", v)}>
          <SelectTrigger>
            <SelectValue placeholder="Choose event" />
          </SelectTrigger>
          <SelectContent>
            {events.map((ev) => (
              <SelectItem key={ev.id} value={ev.id}>
                {ev.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : events.length === 0 ? (
        <p className="type-caption-1 text-muted-foreground">
          No events yet — create one from Tournaments to group sections.
        </p>
      ) : null}
    </div>
  );
}

function TiebreakHint() {
  const mobile = useIsMobile();
  const help =
    "All applicable tiebreaks are used by default. Add tiebreaks below only to define a custom order.";
  if (!mobile) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 rounded-full text-muted-foreground"
          aria-label="About tiebreak order"
        >
          <Info className="size-4" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        className="max-w-[calc(100vw-2rem)] text-sm"
        aria-label="About tiebreak order"
      >
        {help}
      </PopoverContent>
    </Popover>
  );
}

function StructureFields({
  values,
  set,
}: {
  values: TournamentInput;
  set: TournamentFormFieldsProps["set"];
}) {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="trounds">Rounds *</Label>
        <div className="td-step">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Fewer rounds"
            disabled={values.num_rounds <= 1}
            onClick={() => set("num_rounds", Math.max(1, values.num_rounds - 1))}
          >
            <Minus aria-hidden="true" />
          </Button>
          <Input
            id="trounds"
            type="number"
            min={1}
            max={50}
            value={values.num_rounds}
            onChange={(e) => set("num_rounds", Number(e.target.value))}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="More rounds"
            disabled={values.num_rounds >= 50}
            onClick={() => set("num_rounds", Math.min(50, values.num_rounds + 1))}
          >
            <Plus aria-hidden="true" />
          </Button>
        </div>
        <div className="td-pips" aria-hidden="true">
          {Array.from({ length: Math.min(50, Math.max(0, values.num_rounds || 0)) }, (_, i) => (
            <i key={i} />
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <Label>Pairing system</Label>
        <Select
          value={values.pairing_system}
          onValueChange={(v) => set("pairing_system", v as TournamentInput["pairing_system"])}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="dutch_swiss">Dutch Swiss</SelectItem>
            <SelectItem value="round_robin">Round Robin</SelectItem>
            <SelectItem value="manual">Manual</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <div className="flex items-center gap-1">
          <Label>Tiebreak order</Label>
          <TiebreakHint />
        </div>
        <TiebreakOrderEditor
          value={values.tiebreak_order as TiebreakKey[]}
          onChange={(v) => set("tiebreak_order", v)}
        />
      </div>
    </>
  );
}

function VenueFields({
  values,
  set,
  isSection,
  compact,
}: {
  values: TournamentInput;
  set: TournamentFormFieldsProps["set"];
  isSection: boolean;
  compact?: boolean;
}) {
  const venueHelp = (
    <>
      Shown on registration tickets and passes.
      {isSection ? " Leave empty to inherit from the event." : ""}
    </>
  );
  return (
    <>
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <Label htmlFor="tvenue">Venue name</Label>
          {compact ? <InfoHint label="About venue details">{venueHelp}</InfoHint> : null}
        </div>
        <Input
          id="tvenue"
          placeholder="Vishal Chess Academy"
          value={values.venue ?? ""}
          onChange={(e) => set("venue", e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tvenueaddress">Venue address</Label>
        <Input
          id="tvenueaddress"
          placeholder="Madhapur, Hyderabad"
          value={values.venue_address ?? ""}
          onChange={(e) => set("venue_address", e.target.value)}
        />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor="tvenuemaps">Google Maps URL</Label>
        <Input
          id="tvenuemaps"
          type="url"
          placeholder="https://maps.google.com/..."
          value={values.venue_maps_url ?? ""}
          onChange={(e) => set("venue_maps_url", e.target.value)}
        />
        {compact ? null : <p className="type-caption-1 text-muted-foreground">{venueHelp}</p>}
      </div>
    </>
  );
}

/** Registration configuration block (Phase 2.6). */
function RegistrationSettings({
  registration,
  onOpenBuilder,
  layout = "flat",
  rounds,
  slug,
}: {
  rounds: number;
  slug: string | null;
  registration: TournamentRegistrationState;
  onOpenBuilder?: () => void;
  layout?: "flat" | "cards";
}) {
  const statusLabel =
    registration.status === "published"
      ? "Published"
      : registration.status === "closed"
        ? "Closed"
        : "Draft";

  const body = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="type-subheadline font-semibold tracking-tight">Registration</h2>
        {registration.hasForm ? (
          <Switch
            checked={registration.enabled}
            disabled={registration.status === "draft" || registration.toggling}
            onCheckedChange={(v) => registration.setEnabled(v)}
            aria-label="Registration enabled"
          />
        ) : null}
      </div>

      {registration.hasForm ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate type-subheadline font-medium">
                {registration.formName ?? "Registration form"}
              </span>
              <Badge variant={registration.status === "published" ? "default" : "secondary"}>
                {statusLabel}
                {registration.version ? ` (v${registration.version})` : ""}
              </Badge>
            </div>
            <p className="type-caption-1 text-muted-foreground">
              Managed in the registration workspace.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {registration.status === "published" && registration.publicToken ? (
              <Button asChild type="button" size="sm" variant="outline">
                <a
                  href={shareableRegistrationPath({
                    token: registration.publicToken,
                    targetType: "tournament",
                    targetSlug: slug,
                  })}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open registration
                  <ExternalLink className="ml-1 size-3.5" aria-hidden />
                </a>
              </Button>
            ) : null}
            {onOpenBuilder && registration.formId ? (
              <Button asChild type="button" size="sm" variant="outline">
                <Link to="/registrations/$formId/form" params={{ formId: registration.formId }}>
                  {registration.status === "draft" ? "Continue editing" : "Edit registration"}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="type-subheadline text-muted-foreground">
            No registration form has been created for this tournament yet.
          </p>
          {onOpenBuilder ? (
            <Button type="button" size="sm" onClick={onOpenBuilder}>
              Create registration form
            </Button>
          ) : null}
        </div>
      )}
    </>
  );

  if (layout === "cards") {
    return (
      <section className="td-card td-registration">
        <div>
          <span className="td-registration-tag">Registration</span>
          {body}
        </div>
        <dl className="td-stats">
          <div>
            <dt>
              <span className="td-icon">
                <Ticket aria-hidden="true" />
              </span>
              Form
            </dt>
            <dd>
              {registration.isLoading
                ? "Loading…"
                : registration.hasForm
                  ? statusLabel
                  : "Not created"}
            </dd>
          </div>
          <div>
            <dt>
              <span className="td-icon">
                <Repeat aria-hidden="true" />
              </span>
              Rounds
            </dt>
            <dd>{rounds}</dd>
          </div>
        </dl>
      </section>
    );
  }

  return <div className="space-y-3 rounded border border-border p-3 sm:col-span-2">{body}</div>;
}

function TiebreakOrderEditor({
  value,
  onChange,
}: {
  value: TiebreakKey[];
  onChange: (v: TiebreakKey[]) => void;
}) {
  const selected = value;
  const available = TIEBREAK_KEYS.filter((k) => !selected.includes(k));

  const move = (idx: number, dir: -1 | 1) => {
    const next = [...selected];
    const swap = idx + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[idx], next[swap]] = [next[swap], next[idx]];
    onChange(next);
  };
  const remove = (k: TiebreakKey) => onChange(selected.filter((x) => x !== k));
  const add = (k: TiebreakKey) => onChange([...selected, k]);

  return (
    <div className="space-y-2">
      <ul className="td-tiebreak-list max-h-44 space-y-1 overflow-y-auto pr-1">
        {selected.length === 0 ? (
          <li className="td-tiebreak-help type-caption-1 text-muted-foreground">
            All applicable tiebreaks are used by default. Add tiebreaks below only to define a
            custom order.
          </li>
        ) : (
          selected.map((k, i) => (
            <li
              key={k}
              className="flex items-center justify-between rounded border border-border bg-background px-2 py-1 type-subheadline"
            >
              <span>
                <span className="mr-2 type-caption-1 text-muted-foreground">{i + 1}.</span>
                {TIEBREAK_LABELS[k]}
              </span>
              <span className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Move ${TIEBREAK_LABELS[k]} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Move ${TIEBREAK_LABELS[k]} down`}
                  disabled={i === selected.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  aria-label={`Remove ${TIEBREAK_LABELS[k]}`}
                  onClick={() => remove(k)}
                >
                  <X aria-hidden="true" />
                </Button>
              </span>
            </li>
          ))
        )}
      </ul>
      {available.length > 0 ? (
        <Select value="" onValueChange={(v) => v && add(v as TiebreakKey)}>
          <SelectTrigger>
            <SelectValue placeholder="Add tiebreak…" />
          </SelectTrigger>
          <SelectContent>
            {available.map((k) => (
              <SelectItem key={k} value={k}>
                {TIEBREAK_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

/**
 * Tournament type (Online Tournaments, Phase 2). Offline is preselected so the
 * behaviour existing organizers rely on is unchanged; choosing Online only
 * records the mode on the tournament — nothing external is created here.
 */
function TournamentModeField({
  values,
  set,
}: {
  values: TournamentInput;
  set: TournamentFormFieldsProps["set"];
}) {
  return (
    <div className="space-y-2 sm:col-span-2">
      <Label>Tournament type *</Label>
      <div className="flex flex-wrap items-center gap-4 type-subheadline">
        {TOURNAMENT_MODES.map((modeValue) => (
          <label key={modeValue} className="flex items-center gap-2">
            <input
              type="radio"
              name="tournament-mode"
              value={modeValue}
              checked={values.mode === modeValue}
              onChange={() => set("mode", modeValue)}
            />
            {TOURNAMENT_MODE_LABELS[modeValue]}
            {modeValue === "online" ? <span className="td-mode-beta">Beta</span> : null}
          </label>
        ))}
      </div>
      {values.mode === "online" ? (
        <p className="type-caption-1 text-muted-foreground">
          Played on an external platform. Linking the external tournament comes later — nothing is
          created on the platform yet.
        </p>
      ) : null}
    </div>
  );
}
