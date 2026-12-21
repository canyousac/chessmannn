// Registrations — mobile presentation.
//
// Structure only: the list, filters and search state all come from the existing
// /registrations route, which keeps using listRegistrationForms.

import { Link } from "@tanstack/react-router";
import { CalendarRange, Check, Plus, Trash2, Trophy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FilterPopoverButton, FilterSearchInput } from "@/components/common/filter-toolbar";
import { Skeleton } from "@/components/ui/skeleton";
import { RowActions } from "@/components/common/RowActions";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { CenterPill } from "@/components/registration/center/CenterShell";
import { STATUS_LABELS, STATUS_TONES } from "@/components/registration/workspace/status";
import {
  MobileCard,
  MobileEmpty,
  MobileGroup,
  MobileLargeTitle,
  MobilePage,
  type MobileChip,
} from "@/components/mobile/mobile-ui";
import type { WorkspaceForm } from "@/services/registration/registrationWorkspace.functions";
import { cn } from "@/lib/utils";

export interface MobileRegistrationsListProps<T extends string> {
  tab: T;
  chips: readonly MobileChip<T>[];
  onTabChange: (next: T) => void;
  query: string;
  onQueryChange: (next: string) => void;
  loading: boolean;
  totalCount: number;
  live: WorkspaceForm[];
  rest: WorkspaceForm[];
  onNew: () => void;
  onDelete?: (form: WorkspaceForm) => void;
}

export function MobileRegistrationsList<T extends string>({
  tab,
  chips,
  onTabChange,
  query,
  onQueryChange,
  loading,
  totalCount,
  live,
  rest,
  onNew,
  onDelete,
}: MobileRegistrationsListProps<T>) {
  const empty = live.length === 0 && rest.length === 0;

  return (
    <MobilePage className="space-y-4">
      <MobileLargeTitle
        title="Registrations"
        subtitle="Every sign-up form you've made, in one place."
        action={
          <Button
            type="button"
            size="icon"
            aria-label="New registration"
            className="size-10 rounded-full"
            onClick={onNew}
          >
            <Plus className="size-5" aria-hidden />
          </Button>
        }
      />

      <div
        role="search"
        aria-label="Search and filter registrations"
        className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2"
      >
        <FilterSearchInput
          id="mobile-registrations-search"
          value={query}
          onChange={onQueryChange}
          placeholder="Search by name or tournament"
          label="Search registrations"
        />
        <FilterPopoverButton
          label="Filter registrations"
          activeCount={tab !== chips[0]?.value ? 1 : 0}
          contentClassName="w-[min(19rem,calc(100vw-2rem))]"
        >
          <p className="type-subheadline font-semibold">Filters</p>
          <div className="space-y-2">
            <p className="type-caption-1 font-medium text-text-muted">Status</p>
            <div role="group" aria-label="Registration status" className="grid grid-cols-2 gap-1">
              {chips.map((chip) => (
                <Button
                  key={chip.value}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={tab === chip.value}
                  className={cn("min-w-0 justify-start", tab === chip.value && "bg-accent")}
                  onClick={() => onTabChange(chip.value)}
                >
                  <Check
                    className={cn("size-4 shrink-0", tab !== chip.value && "invisible")}
                    aria-hidden
                  />
                  <span className="truncate">{chip.label}</span>
                  {typeof chip.count === "number" ? (
                    <span className="ml-auto shrink-0 text-text-muted">{chip.count}</span>
                  ) : null}
                </Button>
              ))}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={tab === chips[0]?.value}
            onClick={() => {
              const defaultTab = chips[0];
              if (defaultTab) onTabChange(defaultTab.value);
            }}
          >
            Clear filters
          </Button>
        </FilterPopoverButton>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 rounded-card" />
          <Skeleton className="h-28 rounded-card" />
        </div>
      ) : empty ? (
        <MobileEmpty
          title={totalCount === 0 ? "No registration forms yet" : "Nothing matches this filter"}
          description={
            totalCount === 0
              ? "Create your first form and point it at a tournament, or at an event so one form covers all of its tournaments."
              : "Try another filter, or clear the search."
          }
          action={
            totalCount === 0 ? (
              <Button type="button" onClick={onNew}>
                <Plus className="mr-1.5 size-4" aria-hidden />
                New registration
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="space-y-5">
          {live.length > 0 ? (
            <MobileGroup label="Live now">
              <div className="space-y-3">
                {live.map((form) => (
                  <MobileFormCard key={form.id} form={form} onDelete={onDelete} />
                ))}
              </div>
            </MobileGroup>
          ) : null}
          {rest.length > 0 ? (
            <MobileGroup label="Not published yet">
              <div className="space-y-3">
                {rest.map((form) => (
                  <MobileFormCard key={form.id} form={form} onDelete={onDelete} />
                ))}
              </div>
            </MobileGroup>
          ) : null}
        </div>
      )}
    </MobilePage>
  );
}

function MobileFormCard({
  form,
  onDelete,
}: {
  form: WorkspaceForm;
  onDelete?: (form: WorkspaceForm) => void;
}) {
  const isEvent = form.target_type === "event";
  return (
    <MobileCard className="relative">
      {onDelete ? (
        <div className="absolute top-2 right-1 z-10">
          <RowActions label={`Actions for ${form.name}`}>
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onSelect={() => onDelete(form)}
            >
              <Trash2 className="mr-2 size-4" aria-hidden />
              Delete form
            </DropdownMenuItem>
          </RowActions>
        </div>
      ) : null}
      <Link
        to="/registrations/$formId"
        params={{ formId: form.id }}
        className="block min-h-16 px-4 py-3.5 pr-12"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <p className="min-w-0 text-[1rem] leading-snug font-semibold tracking-[-0.01em]">
            {form.name}
          </p>
          <CenterPill tone={STATUS_TONES[form.display_status]}>
            {STATUS_LABELS[form.display_status]}
          </CenterPill>
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-[0.8125rem] text-text-secondary">
          {isEvent ? (
            <CalendarRange className="size-3.5 shrink-0" aria-hidden />
          ) : (
            <Trophy className="size-3.5 shrink-0" aria-hidden />
          )}
          <span className="min-w-0 truncate">
            {isEvent ? "Event" : "Tournament"} · {form.target_name}
            {isEvent
              ? ` · covers ${form.tournament_count} tournament${form.tournament_count === 1 ? "" : "s"}`
              : ""}
          </span>
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-hairline pt-3 text-[0.8125rem] text-text-secondary">
          <span>
            <b className="font-semibold text-text-primary">{form.registrations}</b> sign-up
            {form.registrations === 1 ? "" : "s"}
          </span>
          {form.pending > 0 ? (
            <span className="text-text-warning">
              <b className="font-semibold">{form.pending}</b> need{form.pending === 1 ? "s" : ""}{" "}
              review
            </span>
          ) : null}
        </div>
      </Link>
    </MobileCard>
  );
}
