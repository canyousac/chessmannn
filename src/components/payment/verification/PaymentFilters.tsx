// Phase 3.5 — payment inbox filters.
//
// Presentation only: clamping and defaulting happen in
// `normalizeVerificationQuery` on the server. The toolbar keeps a single search
// field visible and tucks sorting and the remaining filters behind two compact
// icon buttons (LeetCode-style problem set toolbar).

import {
  FilterPopoverButton,
  FilterResetButton,
  FilterSearchInput,
  FilterToolbar,
  SortPopoverButton,
} from "@/components/common/filter-toolbar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface PaymentFilterState {
  q: string;
  from: string;
  to: string;
}

export const EMPTY_PAYMENT_FILTERS: PaymentFilterState = {
  q: "",
  from: "",
  to: "",
};

export interface PaymentSortOption {
  value: string;
  label: string;
}

export interface PaymentFiltersProps {
  value: PaymentFilterState;
  onChange: (next: PaymentFilterState) => void;
  /** Sorting lives in the same toolbar so the table controls stay together. */
  sort: string;
  sortOptions: readonly PaymentSortOption[];
  onSortChange: (next: string) => void;
  direction: "asc" | "desc";
  onDirectionChange: (next: "asc" | "desc") => void;
  /** Method scope shown inside the filter popover. */
  method: string;
  methodOptions: readonly PaymentSortOption[];
  onMethodChange: (next: string) => void;
}

export function PaymentFilters({
  value,
  onChange,
  sort,
  sortOptions,
  onSortChange,
  direction,
  onDirectionChange,
  method,
  methodOptions,
  onMethodChange,
}: PaymentFiltersProps) {
  const set = <K extends keyof PaymentFilterState>(key: K, next: PaymentFilterState[K]) =>
    onChange({ ...value, [key]: next });

  const activeFilters =
    (value.from !== "" ? 1 : 0) + (value.to !== "" ? 1 : 0) + (method !== "all" ? 1 : 0);

  return (
    <FilterToolbar label="Payment filters">
      <FilterSearchInput
        id="payment-search"
        value={value.q}
        onChange={(next) => set("q", next)}
        placeholder="Search registration number, name, phone or UTR"
        label="Search"
      />

      <SortPopoverButton
        label="Sort payments"
        sort={sort}
        options={sortOptions}
        onSortChange={onSortChange}
        direction={direction}
        onDirectionChange={onDirectionChange}
      />

      <FilterPopoverButton label="Filter payments" activeCount={activeFilters}>
        <div className="space-y-1">
          <Label htmlFor="payment-method-filter">Method</Label>
          <Select value={method} onValueChange={onMethodChange}>
            <SelectTrigger id="payment-method-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {methodOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="payment-from">From</Label>
            <Input
              id="payment-from"
              type="date"
              value={value.from}
              onChange={(event) => set("from", event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="payment-to">To</Label>
            <Input
              id="payment-to"
              type="date"
              value={value.to}
              onChange={(event) => set("to", event.target.value)}
            />
          </div>
        </div>

        <FilterResetButton
          onClick={() => {
            onChange({ ...EMPTY_PAYMENT_FILTERS, q: value.q });
            onMethodChange("all");
          }}
        />
      </FilterPopoverButton>
    </FilterToolbar>
  );
}
