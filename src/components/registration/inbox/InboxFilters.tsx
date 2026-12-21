// Phase 2.5 — search + filter controls.
//
// The controls are presentation only: values live in the URL (so a filtered
// inbox is shareable and survives a refresh) and are clamped server-side by
// `normalizeInboxQuery` before any query runs. Layout mirrors the payments
// toolbar: one search pill plus a compact filter popover.

import { useId } from "react";

import {
  FilterPopoverButton,
  FilterResetButton,
  FilterSearchInput,
  FilterToolbar,
} from "@/components/common/filter-toolbar";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface InboxFilterState {
  q: string;
  source: string;
  club: string;
  federation: string;
  ratingMin: string;
  ratingMax: string;
  from: string;
  to: string;
  duplicates: boolean;
  minScore: string;
}

export const EMPTY_FILTERS: InboxFilterState = {
  q: "",
  source: "any",
  club: "",
  federation: "",
  ratingMin: "",
  ratingMax: "",
  from: "",
  to: "",
  duplicates: false,
  minScore: "any",
};

export interface InboxFiltersProps {
  value: InboxFilterState;
  onChange: (patch: Partial<InboxFilterState>) => void;
  onReset: () => void;
  resultCount: number;
}

function countActive(value: InboxFilterState): number {
  return (
    (value.source !== "any" ? 1 : 0) +
    (value.club !== "" ? 1 : 0) +
    (value.federation !== "" ? 1 : 0) +
    (value.ratingMin !== "" ? 1 : 0) +
    (value.ratingMax !== "" ? 1 : 0) +
    (value.from !== "" ? 1 : 0) +
    (value.to !== "" ? 1 : 0) +
    (value.duplicates ? 1 : 0) +
    (value.minScore !== "any" ? 1 : 0)
  );
}

export function InboxFilters({ value, onChange, onReset, resultCount }: InboxFiltersProps) {
  const id = useId();
  const active = countActive(value);

  return (
    <section aria-label="Search and filter registrations" className="space-y-2">
      <FilterToolbar label="Registration filters">
        <FilterSearchInput
          id={`${id}-q`}
          value={value.q}
          onChange={(next) => onChange({ q: next })}
          placeholder="Search name, phone, email, registration number, FIDE ID"
          label="Search"
        />

        <FilterPopoverButton
          label="Filter registrations"
          activeCount={active}
          contentClassName="w-[22rem]"
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor={`${id}-source`}>Source</Label>
              <Select value={value.source} onValueChange={(next) => onChange({ source: next })}>
                <SelectTrigger id={`${id}-source`}>
                  <SelectValue placeholder="Any source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any source</SelectItem>
                  <SelectItem value="public">Public link</SelectItem>
                  <SelectItem value="organizer">Organizer</SelectItem>
                  <SelectItem value="import">Import</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor={`${id}-score`}>Duplicate score</Label>
              <Select value={value.minScore} onValueChange={(next) => onChange({ minScore: next })}>
                <SelectTrigger id={`${id}-score`}>
                  <SelectValue placeholder="Any" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any</SelectItem>
                  <SelectItem value="0.4">0.4 and above</SelectItem>
                  <SelectItem value="0.6">0.6 and above</SelectItem>
                  <SelectItem value="0.8">0.8 and above</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor={`${id}-club`}>Club</Label>
              <Input
                id={`${id}-club`}
                value={value.club}
                onChange={(event) => onChange({ club: event.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={`${id}-federation`}>Federation</Label>
              <Input
                id={`${id}-federation`}
                value={value.federation}
                onChange={(event) => onChange({ federation: event.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={`${id}-rating-min`}>Rating from</Label>
              <Input
                id={`${id}-rating-min`}
                type="number"
                inputMode="numeric"
                min={0}
                max={4000}
                value={value.ratingMin}
                onChange={(event) => onChange({ ratingMin: event.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={`${id}-rating-max`}>Rating to</Label>
              <Input
                id={`${id}-rating-max`}
                type="number"
                inputMode="numeric"
                min={0}
                max={4000}
                value={value.ratingMax}
                onChange={(event) => onChange({ ratingMax: event.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={`${id}-from`}>Submitted from</Label>
              <Input
                id={`${id}-from`}
                type="date"
                value={value.from}
                onChange={(event) => onChange({ from: event.target.value })}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={`${id}-to`}>Submitted to</Label>
              <Input
                id={`${id}-to`}
                type="date"
                value={value.to}
                onChange={(event) => onChange({ to: event.target.value })}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-duplicates`}
              checked={value.duplicates}
              onCheckedChange={(checked) => onChange({ duplicates: checked === true })}
            />
            <Label htmlFor={`${id}-duplicates`}>Only possible duplicates</Label>
          </div>

          <FilterResetButton onClick={onReset}>Clear filters</FilterResetButton>
        </FilterPopoverButton>
      </FilterToolbar>

      <p aria-live="polite" className="text-muted-foreground type-caption-1">
        {resultCount} matching {resultCount === 1 ? "registration" : "registrations"}
      </p>
    </section>
  );
}
