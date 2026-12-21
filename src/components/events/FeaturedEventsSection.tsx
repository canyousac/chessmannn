import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, Plus, Star, Trophy, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { createFeaturedSchema, type FeaturedSource } from "@/lib/events/featured-events";
import {
  createFeaturedEvent,
  featureExistingEvent,
  listFeaturedEvents,
  removeFeaturedEvent,
} from "@/services/events/featuredEvents.functions";
import { listEvents } from "@/services/events/events.functions";
import { listTournaments } from "@/services/tournament/tournaments.functions";
import { toastError } from "@/lib/errors/toast";
import { toUserMessage } from "@/lib/errors/user-error";
import "@/styles/featured-events.css";

export function FeaturedEventsSection({ source, name }: { source: FeaturedSource; name: string }) {
  const qc = useQueryClient();
  const list = useServerFn(listFeaturedEvents);
  const create = useServerFn(createFeaturedEvent);
  const remove = useServerFn(removeFeaturedEvent);
  const queryKey = ["featured-events", source.kind, source.id];
  const query = useQuery({ queryKey, queryFn: () => list({ data: source }), retry: false });
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"event" | "tournament">("event");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"create" | "existing">("create");
  const [targetId, setTargetId] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey });
    void qc.invalidateQueries({ queryKey: ["tournaments"] });
    void qc.invalidateQueries({ queryKey: ["events"] });
    void qc.invalidateQueries({ queryKey: ["public-featured-events"] });
  };
  const creation = useMutation({
    mutationFn: (data: ReturnType<typeof createFeaturedSchema.parse>) => create({ data }),
    onSuccess: () => {
      refresh();
      setOpen(false);
      toast.success(`“${title.trim()}” created and featured`);
    },
    onError: (e) => setError(toUserMessage(e)),
  });
  const eventsFn = useServerFn(listEvents);
  const tournamentsFn = useServerFn(listTournaments);
  const eventsQuery = useQuery({
    queryKey: ["events", "featured-picker"],
    queryFn: () => eventsFn({ data: undefined }),
    enabled: open && mode === "existing",
  });
  const tournamentsQuery = useQuery({
    queryKey: ["tournaments"],
    queryFn: () => tournamentsFn({ data: undefined }),
    enabled: open && mode === "existing",
  });
  const featuredTargets = new Set((query.data ?? []).map((item) => item.target_id));
  const candidates = (
    kind === "event" ? (eventsQuery.data ?? []) : (tournamentsQuery.data ?? [])
  ).filter((row) => row.id !== source.id && !featuredTargets.has(row.id));
  const linking = useMutation({
    mutationFn: (data: {
      source: FeaturedSource;
      kind: "event" | "tournament";
      target_id: string;
      name: string;
    }) =>
      featureExistingEvent({
        data: { source: data.source, kind: data.kind, target_id: data.target_id },
      }),
    onSuccess: (_result, vars) => {
      refresh();
      setOpen(false);
      toast.success(`“${vars.name}” added to featured events`);
    },
    onError: (e) => setError(toUserMessage(e)),
  });
  const busy = creation.isPending || linking.isPending;
  const removal = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: () => {
      refresh();
      toast.success("Removed from featured events");
    },
    onError: (e) => toastError(e, "Could not remove featured event"),
  });

  return (
    <section className="featured-events" aria-label="Featured events">
      <div className="featured-head">
        <h2>
          Featured
          <br />
          events
        </h2>
        <span className="featured-icon">
          <Star aria-hidden className="size-5" />
        </span>
      </div>
      <ul className="featured-list">
        {query.isPending ? (
          <li className="featured-empty">Loading…</li>
        ) : query.error ? (
          <li className="featured-empty" role="alert">
            {toUserMessage(query.error)}
          </li>
        ) : query.data?.length ? (
          query.data.map((item) => (
            <li className="featured-row" key={item.id}>
              <span className="featured-icon">
                {item.kind === "event" ? (
                  <CalendarDays aria-hidden className="size-4" />
                ) : (
                  <Trophy aria-hidden className="size-4" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <a
                  className="featured-name"
                  href={
                    item.kind === "event"
                      ? `/events/${item.target_id}?tab=details`
                      : `/tournaments/${item.slug}?tab=details`
                  }
                >
                  {item.name}
                </a>
                <small>
                  {item.kind === "event" ? "Event" : "Standalone tournament"}
                  {item.date
                    ? ` · ${new Date(`${item.date}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
                    : ""}
                  {item.status === "draft" && <span className="featured-draft">Draft</span>}
                </small>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="featured-remove"
                disabled={removal.isPending}
                onClick={() => removal.mutate(item.id)}
                aria-label={`Remove ${item.name} from featured events`}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))
        ) : (
          <li className="featured-empty">No featured events yet.</li>
        )}
      </ul>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setTitle("");
          setDate("");
          setKind("event");
          setError("");
          setMode("create");
          setTargetId("");
          setOpen(true);
        }}
      >
        <Plus aria-hidden />
        Add featured event
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!creation.isPending) setOpen(next);
        }}
      >
        <DialogContent
          className="featured-dialog"
          onOpenAutoFocus={(e) => {
            if (window.matchMedia("(max-width: 767px)").matches) e.preventDefault();
          }}
        >
          <DialogTitle>Add featured event</DialogTitle>
          <DialogDescription>Linked to {name}</DialogDescription>
          <div className="flex gap-2">
            <Button
              type="button"
              variant={mode === "create" ? "default" : "outline"}
              className="flex-1"
              disabled={busy}
              onClick={() => setMode("create")}
            >
              Create new
            </Button>
            <Button
              type="button"
              variant={mode === "existing" ? "default" : "outline"}
              className="flex-1"
              disabled={busy}
              onClick={() => setMode("existing")}
            >
              Choose existing
            </Button>
          </div>
          <RadioGroup
            value={kind}
            onValueChange={(value) => {
              if (value === "event" || value === "tournament") {
                setKind(value);
                setTargetId("");
              }
            }}
            className="featured-types"
            aria-label="Type"
            disabled={creation.isPending}
          >
            <label className="featured-type">
              <CalendarDays aria-hidden />
              <b>Event</b>
              <small>Can hold several tournaments</small>
              <RadioGroupItem value="event" aria-label="Event" />
            </label>
            <label className="featured-type">
              <Trophy aria-hidden />
              <b>Standalone tournament</b>
              <small>One tournament on its own</small>
              <RadioGroupItem value="tournament" aria-label="Standalone tournament" />
            </label>
          </RadioGroup>
          {mode === "existing" ? (
            <div className="featured-field">
              <label htmlFor="featured-existing">
                {kind === "event" ? "Event" : "Standalone tournament"}
              </label>
              <select
                id="featured-existing"
                value={targetId}
                disabled={busy}
                aria-invalid={!!error}
                aria-describedby={error ? "featured-error" : undefined}
                onChange={(e) => {
                  setTargetId(e.target.value);
                  setError("");
                }}
              >
                <option value="" disabled>
                  Choose…
                </option>
                {candidates.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
              {eventsQuery.isPending || tournamentsQuery.isPending ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : candidates.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nothing available to feature — everything is already featured.
                </p>
              ) : null}
            </div>
          ) : (
            <>
              <div className="featured-field">
                <label htmlFor="featured-name">Name</label>
                <input
                  id="featured-name"
                  value={title}
                  maxLength={60}
                  autoComplete="off"
                  placeholder="e.g. Summer Rapid Open"
                  disabled={busy}
                  aria-invalid={!!error}
                  aria-describedby={error ? "featured-error" : undefined}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setError("");
                  }}
                />
              </div>
              <div className="featured-field">
                <label htmlFor="featured-date">
                  Date <span>(optional)</span>
                </label>
                <input
                  id="featured-date"
                  type="date"
                  value={date}
                  disabled={busy}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </>
          )}
          {error && (
            <p id="featured-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="featured-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={creation.isPending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => {
                if (mode === "existing") {
                  const picked = candidates.find((row) => row.id === targetId);
                  if (!picked) {
                    setError("Choose an event or tournament to feature.");
                    return;
                  }
                  linking.mutate({ source, kind, target_id: picked.id, name: picked.name });
                  return;
                }
                const parsed = createFeaturedSchema.safeParse({
                  source,
                  kind,
                  name: title,
                  date: date || null,
                });
                if (!parsed.success) {
                  setError(parsed.error.issues[0]?.message ?? "Check the name and date.");
                  return;
                }
                if (
                  title.trim().toLowerCase() === name.trim().toLowerCase() ||
                  query.data?.some((item) => item.name.toLowerCase() === title.trim().toLowerCase())
                ) {
                  setError("There is already an event or tournament with this name.");
                  return;
                }
                creation.mutate(parsed.data);
              }}
            >
              {busy
                ? mode === "existing"
                  ? "Featuring…"
                  : "Creating…"
                : mode === "existing"
                  ? "Feature"
                  : "Create and feature"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
