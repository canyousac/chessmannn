import { FloatingSaveBar } from "@/components/ui/floating-save-bar";
/**
 * Event Settings — organizer settings screen presented as the reference-style
 * bento grid (General info, Event dates calendar, Venue details + live dark
 * venue preview, Contact, Registration). Creation stays minimal; everything
 * else is edited here through the existing `updateEvent` server action
 * (server-side authorization unchanged). Scoped styles: .event-details.
 */
import { isArchivedRecord } from "@/lib/archive/filter";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Globe,
  Mail,
  MapPin,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { Skeleton } from "@/components/ui/skeleton";
import { FeaturedEventsSection } from "@/components/events/FeaturedEventsSection";
import { EventRegistrationSettingsCard } from "@/components/events/EventRegistrationSettingsCard";
import { toastError } from "@/lib/errors/toast";
import { toUserMessage } from "@/lib/errors/user-error";
import { getEvent, updateEvent } from "@/services/events/events.functions";
import type { EventRecord } from "@/services/events/events.types";

export interface EventSettingsValues {
  name: string;
  slug: string;
  description: string | null;
  venue: string | null;
  venue_address: string | null;
  venue_maps_url: string | null;
  city: string | null;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
  website: string | null;
  contact_email: string | null;
}

type FieldErrors = Partial<Record<"name" | "email" | "maps" | "website", string>>;

const DAY_MS = 86_400_000;

function parseDay(iso: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function sameDay(a: Date | null, b: Date | null): boolean {
  return !!a && !!b && a.getTime() === b.getTime();
}

function shortFmt(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function longFmt(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function dayCount(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / DAY_MS) + 1;
}

export interface EventDetailsPanelProps {
  id: string;
  onCancel: () => void;
  /**
   * Archive, restore and delete sit at the end of this section. The screen keeps
   * the mutations and the confirmation dialogs, so the panel only raises intent.
   */
  onArchive: () => void;
  onRestore: () => void;
  onDelete: () => void;
  /** Disables the lifecycle buttons while one of those requests is in flight. */
  lifecycleBusy?: boolean;
}

export function EventDetailsPanel({
  id,
  onCancel,
  onArchive,
  onRestore,
  onDelete,
  lifecycleBusy,
}: EventDetailsPanelProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const eventFn = useServerFn(getEvent);
  const updateEventFn = useServerFn(updateEvent);

  const eventQuery = useQuery({
    queryKey: ["event", id],
    queryFn: () => eventFn({ data: { id } }),
  });
  const ev = eventQuery.data;

  const [values, setValues] = useState<EventSettingsValues | null>(null);
  const [saved, setSaved] = useState<EventSettingsValues | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [calMonth, setCalMonth] = useState<Date>(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });

  useEffect(() => {
    if (ev) {
      const d = defaults(ev);
      setValues(d);
      setSaved(d);
      const s = parseDay(d.start_date);
      if (s) setCalMonth(new Date(s.getFullYear(), s.getMonth(), 1));
    }
  }, [ev]);

  const updateMut = useMutation({
    mutationFn: (patch: EventSettingsValues) => updateEventFn({ data: { id, patch } }),
    onSuccess: (res) => {
      qc.setQueryData(["event", id], res);
      qc.invalidateQueries({ queryKey: ["events"] });
      qc.invalidateQueries({ queryKey: ["event-sections", id] });
      qc.invalidateQueries({ queryKey: ["tournaments"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Event details saved");
      void navigate({
        to: "/events/$id",
        params: { id },
        search: { tab: "details" },
        replace: true,
      });
    },
    // Stay on the page and keep the entered values so nothing is lost.
    onError: (e: unknown) => toastError(e, "We couldn't save your changes. Please try again."),
  });

  const start = parseDay(values?.start_date ?? null);
  const end = parseDay(values?.end_date ?? null);

  const dirty = useMemo(
    () => !!values && !!saved && JSON.stringify(values) !== JSON.stringify(saved),
    [values, saved],
  );

  if (eventQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (eventQuery.error || !ev) {
    return (
      <div className="space-y-4">
        <div className="rounded border border-destructive/40 bg-destructive/10 p-3 type-subheadline text-destructive">
          {eventQuery.error ? toUserMessage(eventQuery.error) : "Event not found."}
        </div>
        <Link to="/workspace/tournaments" className="type-subheadline underline">
          Back to tournaments
        </Link>
      </div>
    );
  }

  const set = <K extends keyof EventSettingsValues>(k: K, v: EventSettingsValues[K]) =>
    setValues((s) => (s ? { ...s, [k]: v } : s));

  const validate = (v: EventSettingsValues): FieldErrors => {
    const e: FieldErrors = {};
    if (v.name.trim().length < 2) e.name = "Give your event a name.";
    if (v.contact_email && !/^\S+@\S+\.\S+$/.test(v.contact_email))
      e.email = "Enter a valid email address.";
    if (v.venue_maps_url && !/^https?:\/\//i.test(v.venue_maps_url))
      e.maps = "Link should start with https://";
    if (v.website && !/^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(v.website))
      e.website = "Enter a valid website address.";
    return e;
  };

  const pickDay = (d: Date) => {
    setValues((s) => {
      if (!s) return s;
      const cs = parseDay(s.start_date);
      const ce = parseDay(s.end_date);
      if (!cs || (cs && ce)) return { ...s, start_date: toIso(d), end_date: null };
      if (d < cs) return { ...s, start_date: toIso(d) };
      return { ...s, end_date: toIso(d) };
    });
  };

  const reset = () => {
    if (!saved) return;
    setValues(saved);
    setErrors({});
    const s = parseDay(saved.start_date);
    if (s) setCalMonth(new Date(s.getFullYear(), s.getMonth(), 1));
  };

  const submit = () => {
    if (!values || updateMut.isPending) return;
    if (!start || !end) {
      toast.error("Pick a start and end date");
      return;
    }
    const errs = validate(values);
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    updateMut.mutate(values, { onSuccess: () => setSaved(values) });
  };

  // Live venue preview (dark card) follows the venue fields.
  const venueName = values?.venue?.trim() || "TBC";
  const venueSub =
    [values?.city?.trim(), values?.country?.trim()].filter(Boolean).join(", ") ||
    "Location to be confirmed";
  const mapsInput = values?.venue_maps_url?.trim() ?? "";
  const mapsQuery = [
    values?.venue?.trim(),
    values?.venue_address?.trim(),
    values?.city?.trim(),
    values?.country?.trim(),
  ]
    .filter(Boolean)
    .join(" ");
  const mapsLink = /^https?:\/\//i.test(mapsInput)
    ? mapsInput
    : mapsQuery
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`
      : "";

  return (
    <div className="event-details w-full pb-24">
      <div className="ed-head" style={{ marginBottom: 18 }}>
        <h2>Event details</h2>
        <p>Basic information shown on your public event page.</p>
      </div>

      {values ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          noValidate
        >
          <div className="ed-bento">
            <section className="ed-card ed-k1">
              <div className="ed-card-head">
                <h3 className="ed-card-title">
                  General
                  <br />
                  info
                </h3>
                <span className="ed-tag-public">Shown publicly</span>
              </div>
              <div className="ed-fld">
                <label htmlFor="ed-name">
                  Event name <span className="ed-req">*</span>
                </label>
                <input
                  className="ed-in"
                  id="ed-name"
                  autoComplete="off"
                  value={values.name}
                  aria-invalid={!!errors.name}
                  onChange={(e) => {
                    const v = e.target.value;
                    set("name", v);
                    if (errors.name) setErrors((er) => ({ ...er, name: undefined }));
                  }}
                  onBlur={() => {
                    if (values.name.trim().length < 2)
                      setErrors((er) => ({ ...er, name: "Give your event a name." }));
                  }}
                />
                <span className={`ed-hint${errors.name ? " ed-err" : ""}`}>
                  {errors.name ?? ""}
                </span>
              </div>
              <div className="ed-fld">
                <label htmlFor="ed-desc">Description</label>
                <textarea
                  className="ed-in"
                  id="ed-desc"
                  placeholder="Tell players what this event is about."
                  value={values.description ?? ""}
                  onChange={(e) => set("description", e.target.value)}
                />
              </div>
            </section>

            <section className="ed-card ed-k2">
              <div className="ed-card-head">
                <h3 className="ed-card-title">
                  Event
                  <br />
                  dates
                </h3>
                <span className="ed-tag-month">
                  {calMonth.toLocaleDateString("en-US", { month: "short", year: "numeric" })}
                </span>
              </div>
              <div className="ed-dgrid">
                <div className="ed-dfacts">
                  <div>
                    <small>Starts</small>
                    <b>{start ? shortFmt(start) : "–"}</b>
                  </div>
                  <div>
                    <small>Ends</small>
                    <b>{end ? shortFmt(end) : "–"}</b>
                  </div>
                  <div>
                    <small>Length</small>
                    <b>{start && end ? `${dayCount(start, end)} days` : "–"}</b>
                  </div>
                </div>
                <div>
                  <div className="ed-cm">
                    <button
                      type="button"
                      aria-label="Previous month"
                      onClick={() =>
                        setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                      }
                    >
                      <ChevronLeft className="size-4" aria-hidden />
                    </button>
                    <b>
                      {calMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
                    </b>
                    <button
                      type="button"
                      aria-label="Next month"
                      onClick={() =>
                        setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                      }
                    >
                      <ChevronRight className="size-4" aria-hidden />
                    </button>
                  </div>
                  <CalendarGrid month={calMonth} start={start} end={end} onPick={pickDay} />
                </div>
              </div>
              <p className="ed-dnote" aria-live="polite">
                {!start
                  ? "Pick a start date."
                  : !end
                    ? "Now pick an end date."
                    : `${longFmt(start)} → ${longFmt(end)}`}
              </p>
            </section>

            <section className="ed-card ed-k3">
              <div className="ed-card-head">
                <h3 className="ed-card-title">
                  Venue
                  <br />
                  details
                </h3>
              </div>
              <div className="ed-r2">
                <div className="ed-fld">
                  <label htmlFor="ed-venue">Venue</label>
                  <input
                    className="ed-in"
                    id="ed-venue"
                    placeholder="e.g. Community hall"
                    value={values.venue ?? ""}
                    onChange={(e) => set("venue", e.target.value)}
                  />
                </div>
                <div className="ed-fld">
                  <label htmlFor="ed-city">City</label>
                  <input
                    className="ed-in"
                    id="ed-city"
                    placeholder="e.g. Hyderabad"
                    value={values.city ?? ""}
                    onChange={(e) => set("city", e.target.value)}
                  />
                </div>
              </div>
              <div className="ed-fld">
                <label htmlFor="ed-addr">Venue address</label>
                <input
                  className="ed-in"
                  id="ed-addr"
                  placeholder="Madhapur, Hyderabad"
                  value={values.venue_address ?? ""}
                  onChange={(e) => set("venue_address", e.target.value)}
                />
              </div>
              <div className="ed-r2">
                <div className="ed-fld">
                  <label htmlFor="ed-maps">Google Maps URL</label>
                  <input
                    className="ed-in"
                    id="ed-maps"
                    inputMode="url"
                    placeholder="https://maps.google.com/…"
                    value={values.venue_maps_url ?? ""}
                    aria-invalid={!!errors.maps}
                    onChange={(e) => {
                      set("venue_maps_url", e.target.value);
                      if (errors.maps) setErrors((er) => ({ ...er, maps: undefined }));
                    }}
                    onBlur={() => {
                      if (values.venue_maps_url && !/^https?:\/\//i.test(values.venue_maps_url))
                        setErrors((er) => ({ ...er, maps: "Link should start with https://" }));
                    }}
                  />
                  <span className={`ed-hint${errors.maps ? " ed-err" : ""}`}>
                    {errors.maps ?? ""}
                  </span>
                </div>
                <div className="ed-fld">
                  <label htmlFor="ed-country">Country</label>
                  <input
                    className="ed-in"
                    id="ed-country"
                    placeholder="e.g. India"
                    value={values.country ?? ""}
                    onChange={(e) => set("country", e.target.value)}
                  />
                </div>
              </div>
            </section>

            <div className="ed-k4">
              <section className="ed-dk">
                <div className="ed-dk-top">
                  Venue preview
                  <span className="ed-ico">
                    <MapPin className="size-5" aria-hidden />
                  </span>
                </div>
                <div className="ed-big">{venueName}</div>
                <div className="ed-vs">{venueSub}</div>
                {mapsLink ? (
                  <a
                    className="ed-arr"
                    href={mapsLink}
                    target="_blank"
                    rel="noopener"
                    aria-label="Open in Maps"
                  >
                    <ArrowUpRight className="size-5" aria-hidden />
                  </a>
                ) : (
                  <span className="ed-arr" aria-disabled="true">
                    <ArrowUpRight className="size-5" aria-hidden />
                  </span>
                )}
              </section>

              <section className="ed-card">
                <div className="ed-card-head">
                  <h3 className="ed-card-title">Contact</h3>
                </div>
                <div className="ed-lr">
                  <span className="ed-ico">
                    <Globe className="size-5" aria-hidden />
                  </span>
                  <div className="ed-fld">
                    <label htmlFor="ed-web">Website</label>
                    <input
                      className="ed-in"
                      id="ed-web"
                      inputMode="url"
                      placeholder="https://"
                      value={values.website ?? ""}
                      aria-invalid={!!errors.website}
                      onChange={(e) => {
                        set("website", e.target.value);
                        if (errors.website) setErrors((er) => ({ ...er, website: undefined }));
                      }}
                      onBlur={() => {
                        if (
                          values.website &&
                          !/^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(values.website)
                        )
                          setErrors((er) => ({ ...er, website: "Enter a valid website address." }));
                      }}
                    />
                    <span className={`ed-hint${errors.website ? " ed-err" : ""}`}>
                      {errors.website ?? ""}
                    </span>
                  </div>
                </div>
                <div className="ed-lr">
                  <span className="ed-ico">
                    <Mail className="size-5" aria-hidden />
                  </span>
                  <div className="ed-fld">
                    <label htmlFor="ed-mail">Contact email</label>
                    <input
                      className="ed-in"
                      id="ed-mail"
                      type="email"
                      placeholder="contact@example.com"
                      value={values.contact_email ?? ""}
                      aria-invalid={!!errors.email}
                      onChange={(e) => {
                        set("contact_email", e.target.value);
                        if (errors.email) setErrors((er) => ({ ...er, email: undefined }));
                      }}
                      onBlur={() => {
                        if (values.contact_email && !/^\S+@\S+\.\S+$/.test(values.contact_email))
                          setErrors((er) => ({ ...er, email: "Enter a valid email address." }));
                      }}
                    />
                    <span className={`ed-hint${errors.email ? " ed-err" : ""}`}>
                      {errors.email ?? ""}
                    </span>
                  </div>
                </div>
              </section>
            </div>

            <div className="ed-k6">
              <EventRegistrationSettingsCard eventId={id} />
            </div>

            <div className="col-span-full">
              <FeaturedEventsSection source={{ kind: "event", id }} name={ev.name} />
            </div>

            {/* Last card of the section: the two irreversible-ish actions, kept
                out of the header so editing and archiving never compete. */}
            <section className="ed-card ed-k-danger" aria-labelledby="ed-danger-title">
              <div className="ed-card-head">
                <h3 className="ed-card-title" id="ed-danger-title">
                  Archive or
                  <br />
                  delete
                </h3>
                {isArchivedRecord(ev) ? <span className="ed-tag-danger">Archived</span> : null}
              </div>
              <p className="ed-danger-note">
                Archiving hides the event from your active list. Nothing is deleted and it can be
                restored later.
              </p>
              <p className="ed-danger-note ed-danger-warn">
                Deleting permanently removes the event, its tournaments, and all data belonging to
                them.
              </p>
              <div className="ed-danger-actions">
                {isArchivedRecord(ev) ? (
                  <button
                    type="button"
                    className="ed-btn ed-danger-soft"
                    onClick={onRestore}
                    disabled={lifecycleBusy}
                  >
                    <ArchiveRestore className="size-4" aria-hidden />
                    Restore event
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ed-btn ed-danger-soft"
                    onClick={onArchive}
                    disabled={lifecycleBusy}
                  >
                    <Archive className="size-4" aria-hidden />
                    Archive event
                  </button>
                )}
                <button
                  type="button"
                  className="ed-btn ed-danger-bad"
                  onClick={onDelete}
                  disabled={lifecycleBusy}
                >
                  <Trash2 className="size-4" aria-hidden />
                  Delete event
                </button>
              </div>
            </section>
          </div>

          {dirty ? (
            <FloatingSaveBar
              discardLabel="Cancel"
              onDiscard={() => {
                reset();
                onCancel();
              }}
              saving={updateMut.isPending}
            />
          ) : null}
        </form>
      ) : null}
    </div>
  );
}

function CalendarGrid({
  month,
  start,
  end,
  onPick,
}: {
  month: Date;
  start: Date | null;
  end: Date | null;
  onPick: (d: Date) => void;
}) {
  const today = new Date();
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const offset = (month.getDay() + 6) % 7; // Monday-first
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: React.ReactNode[] = [];

  for (const d of "MTWTFSS") {
    cells.push(
      <span key={`h-${d}-${cells.length}`} className="ed-h">
        {d}
      </span>,
    );
  }
  for (let i = 0; i < offset; i++) cells.push(<span key={`off-${i}`} />);
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(month.getFullYear(), month.getMonth(), d);
    const selected = sameDay(date, start) || sameDay(date, end);
    const inRange = !!start && !!end && date > start && date < end;
    const isToday = sameDay(date, todayDay);
    cells.push(
      <button
        key={d}
        type="button"
        className={`${selected ? "ed-s" : ""} ${inRange ? "ed-inrange" : ""} ${isToday ? "ed-today" : ""}`}
        aria-pressed={selected}
        aria-label={longFmt(date)}
        onClick={() => onPick(date)}
      >
        {d}
      </button>,
    );
  }
  return <div className="ed-cg">{cells}</div>;
}

function defaults(event: EventRecord): EventSettingsValues {
  return {
    name: event.name,
    slug: event.slug,
    description: event.description,
    venue: event.venue,
    venue_address: event.venue_address,
    venue_maps_url: event.venue_maps_url,
    city: event.city,
    country: event.country,
    start_date: event.start_date,
    end_date: event.end_date,
    website: event.website,
    contact_email: event.contact_email,
  };
}
