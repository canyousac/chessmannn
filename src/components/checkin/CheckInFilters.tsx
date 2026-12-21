// Phase 6.1 — compact roster toolbar for the check-in console.
//
// Search + Filters popover + Sort menu on one line. Every control writes into
// the existing `AttendanceQuery` state owned by `useTournamentCheckIn`; no
// second search or filter implementation exists.

import { ArrowUpDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  FilterPopoverButton,
  FilterResetButton,
  FilterSearchInput,
} from "@/components/common/filter-toolbar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type AttendanceQuery } from "@/lib/checkin/attendance";
import { ROSTER_SORTS, ROSTER_SORT_LABELS, type RosterSort } from "@/lib/checkin/roster";

const ANY = "__any__";

export interface CheckInFiltersProps {
  query: AttendanceQuery;
  /** Undebounced input value; the hook debounces before it reaches `query`. */
  searchInput: string;
  onSearchChange: (value: string) => void;
  sections: string[];
  categories: string[];
  onChange: (patch: Partial<AttendanceQuery>) => void;
  onReset: () => void;
  sort: RosterSort;
  onSortChange: (sort: RosterSort) => void;
}

export function CheckInFilters({
  query,
  searchInput,
  onSearchChange,
  sections,
  categories,
  onChange,
  onReset,
  sort,
  onSortChange,
}: CheckInFiltersProps) {
  // Status is owned by the status tabs, so it is deliberately not counted or
  // duplicated here.
  const activeFilters = (query.section ? 1 : 0) + (query.category ? 1 : 0);

  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <FilterSearchInput
        id="checkin-search"
        value={searchInput}
        onChange={onSearchChange}
        placeholder="Search players..."
        label="Search players"
      />

      <div className="flex shrink-0 items-center gap-2">
        <FilterPopoverButton label="Filters" activeCount={activeFilters}>
          <div className="space-y-1">
            <Label htmlFor="checkin-section-filter">Section</Label>
            <Select
              value={query.section ?? ANY}
              onValueChange={(value) => onChange({ section: value === ANY ? null : value })}
            >
              <SelectTrigger id="checkin-section-filter">
                <SelectValue placeholder="Section" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>All sections</SelectItem>
                {sections.map((section) => (
                  <SelectItem key={section} value={section}>
                    {section}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="checkin-category-filter">Category</Label>
            <Select
              value={query.category ?? ANY}
              onValueChange={(value) => onChange({ category: value === ANY ? null : value })}
            >
              <SelectTrigger id="checkin-category-filter">
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>All categories</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category} value={category}>
                    {category}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <FilterResetButton onClick={onReset} />
        </FilterPopoverButton>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              aria-label="Sort players"
            >
              <ArrowUpDown className="size-4" aria-hidden />
              Sort
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Sort by</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={sort}
              onValueChange={(value) => onSortChange(value as RosterSort)}
            >
              {ROSTER_SORTS.map((option) => (
                <DropdownMenuRadioItem key={option} value={option}>
                  {ROSTER_SORT_LABELS[option]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
