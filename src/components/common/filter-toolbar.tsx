// Shared filter toolbar primitives.
//
// Extracted from the Registration Center payments/registrations toolbars so
// every filter surface in the app looks and behaves the same: one rounded
// search pill that flexes to fill the row, then compact circular icon buttons
// that open sort / filter popovers. Presentation only — no data access.

import { ArrowDownUp, Check, ListFilter, RotateCcw, Search } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface FilterToolbarProps {
  /** Accessible name for the search landmark. */
  label: string;
  className?: string;
  children: ReactNode;
}

/** Row wrapper: search pill first, icon buttons trailing. */
export function FilterToolbar({ label, className, children }: FilterToolbarProps) {
  return (
    <div
      role="search"
      aria-label={label}
      className={cn("flex flex-wrap items-center gap-2", className)}
    >
      {children}
    </div>
  );
}

export interface FilterSearchInputProps {
  id: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  /** Screen-reader label; defaults to the placeholder. */
  label?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  className?: string;
}

export function FilterSearchInput({
  id,
  value,
  onChange,
  placeholder,
  label,
  onKeyDown,
  onBlur,
  className,
}: FilterSearchInputProps) {
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-[1.125rem] -translate-y-1/2" />
      <Label htmlFor={id} className="sr-only">
        {label ?? placeholder}
      </Label>
      <Input
        id={id}
        type="search"
        inputMode="search"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        className="bg-muted/40 h-11 w-full rounded-full border-separator-strong pl-9 pr-9 text-base"
      />
    </div>
  );
}

export interface FilterPopoverButtonProps {
  /** Accessible name, e.g. "Filter payments". */
  label: string;
  /** Number of non-default filters; renders a badge when above zero. */
  activeCount?: number;
  /** Popover width class, e.g. "w-80". */
  contentClassName?: string;
  children: ReactNode;
}

/** Circular icon trigger that opens the "match all filters" popover. */
export function FilterPopoverButton({
  label,
  activeCount = 0,
  contentClassName = "w-80",
  children,
}: FilterPopoverButtonProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={label}
          className={cn(
            "bg-muted/40 relative size-11 shrink-0 rounded-full border-transparent",
            activeCount > 0 && "border-primary text-primary",
          )}
        >
          <ListFilter className="size-4" />
          {activeCount > 0 ? (
            <span className="bg-primary text-primary-foreground absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full type-caption-2">
              {activeCount}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className={cn("space-y-4", contentClassName)}>
        <p className="type-subheadline font-medium">Match all of the following filters</p>
        {children}
      </PopoverContent>
    </Popover>
  );
}

export interface FilterResetButtonProps {
  onClick: () => void;
  children?: ReactNode;
}

export function FilterResetButton({ onClick, children = "Reset" }: FilterResetButtonProps) {
  return (
    <Button type="button" variant="outline" className="w-full" onClick={onClick}>
      <RotateCcw className="size-4" />
      {children}
    </Button>
  );
}

export interface SortOption {
  value: string;
  label: string;
}

export interface SortPopoverButtonProps {
  label: string;
  sort: string;
  options: readonly SortOption[];
  onSortChange: (next: string) => void;
  direction?: "asc" | "desc";
  onDirectionChange?: (next: "asc" | "desc") => void;
}

/** Circular icon trigger that opens the sort list plus direction toggle. */
export function SortPopoverButton({
  label,
  sort,
  options,
  onSortChange,
  direction,
  onDirectionChange,
}: SortPopoverButtonProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={label}
          className="bg-muted/40 size-11 shrink-0 rounded-full border-transparent"
        >
          <ArrowDownUp className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onSortChange(option.value)}
            className={cn(
              "hover:bg-accent flex w-full items-center justify-between rounded-md px-3 py-2 type-subheadline",
              option.value === sort && "bg-accent/60 font-medium",
            )}
          >
            {option.label}
            {option.value === sort ? <Check className="size-4" /> : null}
          </button>
        ))}
        {direction && onDirectionChange ? (
          <div className="mt-1 border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => onDirectionChange(direction === "asc" ? "desc" : "asc")}
            >
              <ArrowDownUp className="size-4" />
              {direction === "asc" ? "Ascending" : "Descending"}
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
