// Event registration forms — tournament selection configuration.
//
// Event-only section of the SAME form builder used by standalone tournament
// forms: it decides which tournaments of the event participants may register
// for, and how many. Rules live in @/lib/registration/tournamentSelection; this
// component is presentation plus the organizer's own tournaments read.
//
// Presentation follows the uploaded "Event tournament selection" reference:
// option cards, a note under the options and the tournament allow-list.
// Scoped styles live in src/styles/event-tournament-selection.css.

import { CalendarClock, Check, ChevronDown, ChevronUp, Info, Layers, Target } from "lucide-react";
import { useId, useState } from "react";

import { useEventTournaments } from "@/components/registration/builder/useEventTournaments";
import { Button } from "@/components/ui/button";
import type { TournamentSelectionConfig } from "@/lib/registration/tournamentSelection";

function formatDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const NOTES: Record<TournamentSelectionConfig["mode"], string> = {
  multiple:
    "Participants will see every tournament in this event on the registration form and can enter as many as they like.",
  single:
    "Participants will see every tournament in this event and must pick exactly one to continue.",
  none: "You will assign tournaments after registration from the event's Players section, where these participants appear as unassigned.",
};

const OPTIONS: Array<{
  value: TournamentSelectionConfig["mode"];
  title: string;
  description: string;
  icon: typeof Layers;
}> = [
  {
    value: "multiple",
    title: "Participants can choose one or more tournaments",
    description: "Players tick every tournament they want to enter.",
    icon: Layers,
  },
  {
    value: "single",
    title: "Participants must choose exactly one tournament",
    description: "Players pick a single tournament when they register.",
    icon: Target,
  },
  {
    value: "none",
    title: "Participants cannot choose a tournament",
    description:
      "Participants register for the event without selecting a tournament. The organizer will assign them to tournaments later.",
    icon: CalendarClock,
  },
];

export interface EventTournamentSelectionPanelProps {
  eventId: string;
  selection: TournamentSelectionConfig;
  onChange: (patch: Partial<TournamentSelectionConfig>) => void;
}

export function EventTournamentSelectionPanel({
  eventId,
  selection,
  onChange,
}: EventTournamentSelectionPanelProps) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  const { tournaments: eventTournaments, isLoading } = useEventTournaments(eventId);

  // An empty allow-list means "every tournament of the event".
  const allSelected = selection.tournamentIds.length === 0;

  const toggleTournament = (tournamentId: string, checked: boolean) => {
    const current = allSelected ? eventTournaments.map((row) => row.id) : selection.tournamentIds;
    const next = checked
      ? Array.from(new Set([...current, tournamentId]))
      : current.filter((id) => id !== tournamentId);
    onChange({ tournamentIds: next });
  };

  const chooseMode = (value: TournamentSelectionConfig["mode"]) => {
    onChange(
      value === "single"
        ? { mode: "single", minSelections: 1, maxSelections: 1 }
        : value === "none"
          ? { mode: "none", minSelections: 1, maxSelections: null }
          : { mode: "multiple", maxSelections: null },
    );
  };

  // An event without tournaments collects participant details only: there is
  // nothing to select, so the whole section stays out of the page rather than
  // becoming an empty configuration card. Stored settings are untouched and
  // reappear as soon as the event has tournaments again.
  if (isLoading || eventTournaments.length === 0) return null;

  const limitValue =
    selection.mode === "single"
      ? "1"
      : selection.maxSelections === null
        ? "none"
        : String(selection.maxSelections);

  return (
    <section className="event-tournament-selection">
      <div className="card">
        <div className="chd" data-expanded={open}>
          <span className="ico" aria-hidden>
            <Layers />
          </span>
          <div className="t">
            <h2 className="ct">Event tournament selection</h2>
            <p className="sub">Choose which tournaments participants can register for.</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rb"
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={open ? "Collapse section" : "Expand section"}
            title={open ? "Collapse section" : "Expand section"}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
          </Button>
        </div>

        <div id={bodyId} hidden={!open}>
          <p className="cap">TOURNAMENT SELECTION SETTINGS</p>
          <div className="ts">
            <div>
              <fieldset className="opts">
                <legend className="sr">Tournament selection</legend>
                {OPTIONS.map((option) => {
                  const Icon = option.icon;
                  return (
                    <label className="op" key={option.value}>
                      <input
                        type="radio"
                        name="ets-mode"
                        value={option.value}
                        checked={selection.mode === option.value}
                        onChange={() => chooseMode(option.value)}
                      />
                      <span className="ico" aria-hidden>
                        <Icon />
                      </span>
                      <span className="ot">
                        <b>{option.title}</b>
                        <small>{option.description}</small>
                      </span>
                      <span className="rdo" aria-hidden />
                    </label>
                  );
                })}
              </fieldset>

              <div className="nt" role="status">
                <Info aria-hidden />
                <span>{NOTES[selection.mode]}</span>
              </div>

              {selection.mode !== "none" ? (
                <div className="extra">
                  <p className="lbl">AVAILABLE TOURNAMENTS</p>
                  <ul className="tl">
                    {eventTournaments.map((row) => {
                      const checked = allSelected || selection.tournamentIds.includes(row.id);
                      const date = formatDate(row.start_date);
                      return (
                        <li key={row.id}>
                          <label className="ti">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(event) => toggleTournament(row.id, event.target.checked)}
                            />
                            <span className="ot">
                              <b>{row.name}</b>
                              <small>
                                {row.num_rounds} round{row.num_rounds === 1 ? "" : "s"}
                                {date ? ` · ${date}` : ""}
                              </small>
                            </span>
                            <span className="tk" aria-hidden>
                              <Check />
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="hint">
                    Unticked tournaments are hidden from the public registration page.
                  </p>

                  <div className="limit">
                    <p className="lbl">SELECTION LIMIT</p>
                    <div className="sel">
                      <select
                        id="selection-limit"
                        value={limitValue}
                        disabled={selection.mode === "single"}
                        onChange={(event) =>
                          onChange({
                            maxSelections:
                              event.target.value === "none" ? null : Number(event.target.value),
                          })
                        }
                      >
                        <option value="none">No limit</option>
                        {[1, 2, 3, 4, 5].map((count) => (
                          <option key={count} value={String(count)}>
                            Up to {count} tournament{count === 1 ? "" : "s"}
                          </option>
                        ))}
                      </select>
                      <ChevronDown aria-hidden />
                    </div>
                    <p className="hint">
                      The most tournaments one participant may enter in a single registration.
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
