import { Globe, MapPin, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateRangeField } from "@/components/ui/date-range-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { minSelectableDate } from "@/lib/dates/date-range";
import type { TournamentInput } from "@/services/tournament/tournaments.schema";

const CREATE_PAIRING_LABELS = {
  dutch_swiss: "Dutch Swiss",
  round_robin: "Round Robin",
  manual: "Manual",
};

const pairingHints = {
  dutch_swiss: "Players with similar scores meet each round.",
  round_robin: "Everyone plays everyone.",
  manual: "Pairings are assigned by the organizer.",
};

export function TournamentCreateFields({
  values,
  set,
}: {
  values: TournamentInput;
  set: <K extends keyof TournamentInput>(key: K, value: TournamentInput[K]) => void;
}) {
  return (
    <div className="tournament-create-fields">
      <div className="tournament-create-field">
        <Label htmlFor="tournament-name">
          Tournament name <span>*</span>
        </Label>
        <Input
          id="tournament-name"
          required
          autoComplete="off"
          placeholder="e.g. Summer Open 2025"
          value={values.name}
          onChange={(e) => set("name", e.target.value)}
        />
      </div>
      <div className="tournament-create-field">
        <Label htmlFor="tournament-dates">
          Tournament dates <span>*</span>
        </Label>
        <DateRangeField
          id="tournament-dates"
          start={values.start_date ?? null}
          end={values.end_date ?? null}
          minDate={minSelectableDate(values.start_date ?? null)}
          onChange={({ start, end }) => {
            set("start_date", start);
            set("end_date", end);
          }}
        />
      </div>
      <div className="tournament-create-row">
        <div className="tournament-create-field">
          <Label htmlFor="tournament-rounds">
            Rounds <span>*</span>
          </Label>
          <div className="tournament-create-stepper">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label="Fewer rounds"
              title="Fewer rounds"
              disabled={values.num_rounds <= 1}
              onClick={() => set("num_rounds", Math.max(1, values.num_rounds - 1))}
            >
              <Minus />
            </Button>
            <Input
              id="tournament-rounds"
              type="number"
              min={1}
              max={50}
              required
              inputMode="numeric"
              value={values.num_rounds}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                set("num_rounds", Number.isNaN(v) ? 1 : Math.max(1, Math.min(50, v)));
              }}
            />
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label="More rounds"
              title="More rounds"
              disabled={values.num_rounds >= 50}
              onClick={() => set("num_rounds", Math.min(50, values.num_rounds + 1))}
            >
              <Plus />
            </Button>
          </div>
          <div className="tournament-create-pips" aria-hidden="true">
            {Array.from({ length: values.num_rounds }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        </div>
        <div className="tournament-create-field">
          <Label htmlFor="tournament-pairing-system">
            Pairing system <span>*</span>
          </Label>
          <Select
            value={values.pairing_system}
            onValueChange={(v) => set("pairing_system", v as TournamentInput["pairing_system"])}
          >
            <SelectTrigger id="tournament-pairing-system" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(CREATE_PAIRING_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="tournament-create-hint">{pairingHints[values.pairing_system]}</p>
        </div>
      </div>
      <fieldset className="tournament-create-field">
        <legend>
          Tournament type <span>*</span>
        </legend>
        <div className="tournament-create-types">
          {(["offline", "online"] as const).map((mode) => {
            const Icon = mode === "offline" ? MapPin : Globe;
            return (
              <label key={mode} className="tournament-create-type">
                <input
                  type="radio"
                  name="tournament-mode"
                  value={mode}
                  checked={values.mode === mode}
                  onChange={() => set("mode", mode)}
                />
                <span className="tournament-create-type-icon">
                  <Icon aria-hidden="true" />
                </span>
                <span>
                  <b>
                    {mode === "offline" ? "Offline" : "Online"}
                    {mode === "online" ? (
                      <span className="tournament-create-beta">Beta</span>
                    ) : null}
                  </b>
                  <small>
                    {mode === "offline" ? "Played at a venue" : "Played over the internet"}
                  </small>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
