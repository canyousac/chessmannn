import { RegistrationListPendingSkeleton } from "@/components/common/RoutePendingSkeleton";
// Organization Registration workspace — list of every registration form.
//
// Registration is a top-level surface: a form targets either a standalone
// tournament or an event (one form covering all of its tournaments). Reads go
// through registrationWorkspace.functions, which reuses the existing
// registration tables and RLS. Creating a form opens the five-step wizard at
// /registrations/new.

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarRange, Plus, Trash2, Trophy } from "lucide-react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { FilterSearchInput } from "@/components/common/filter-toolbar";
import { PanelError } from "@/components/common/PanelStates";
import { RegistrationCardSkeleton } from "@/components/common/Skeletons";
import {
  CenterPanel,
  CenterPill,
  CenterTabBar,
  CenterTitleRow,
} from "@/components/registration/center/CenterShell";
import { STATUS_LABELS, STATUS_TONES } from "@/components/registration/workspace/status";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileRegistrationsList } from "@/components/registration/mobile/MobileRegistrationsList";
import { RowActions } from "@/components/common/RowActions";
import { RegistrationPermanentDeleteDialog } from "@/components/deletion/PermanentDeleteDialogs";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { toastError } from "@/lib/errors/toast";
import { deleteRegistrationForm } from "@/services/registration/registrationForms.functions";
import {
  listRegistrationForms,
  type WorkspaceForm,
} from "@/services/registration/registrationWorkspace.functions";

const TABS = [
  { value: "all", label: "All" },
  { value: "published", label: "Published" },
  { value: "drafts", label: "Drafts" },
  { value: "review", label: "Needs your review" },
] as const;

type ListTab = (typeof TABS)[number]["value"];

const searchSchema = z.object({
  tab: z.enum(["all", "published", "drafts", "review"]).default("all"),
});

export const Route = createFileRoute("/_authenticated/registrations/")({
  pendingComponent: RegistrationListPendingSkeleton,
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Registrations — ChessManager" },
      {
        name: "description",
        content:
          "Every sign-up form you have made, in one place. Create one whenever you set up a new tournament or event.",
      },
      { property: "og:title", content: "Registrations — ChessManager" },
      {
        property: "og:description",
        content:
          "Every sign-up form you have made, in one place. Create one whenever you set up a new tournament or event.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegistrationsWorkspace,
});

function matchesTab(form: WorkspaceForm, tab: ListTab): boolean {
  if (tab === "published") return form.status === "published";
  if (tab === "drafts") return form.status === "draft";
  if (tab === "review") return form.pending > 0;
  return true;
}

function RegistrationsWorkspace() {
  const { tab } = Route.useSearch();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const qc = useQueryClient();
  const forms = useServerFn(listRegistrationForms);
  const removeForm = useServerFn(deleteRegistrationForm);
  const [query, setQuery] = useState("");
  const [formToDelete, setFormToDelete] = useState<WorkspaceForm | null>(null);

  const formsQuery = useQuery({
    queryKey: ["registration-workspace", "forms"],
    queryFn: () => forms({ data: undefined }),
  });

  const deleteFormMut = useMutation({
    mutationFn: (input: { form_id: string; confirmation: string }) => removeForm({ data: input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["registration-workspace"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setFormToDelete(null);
      toast.success("Registration form deleted");
    },
    // Kept open on failure so the blocking reason stays visible.
    onError: (e) => toastError(e, "We couldn't delete this form. Please try again."),
  });

  const all = useMemo(() => formsQuery.data ?? [], [formsQuery.data]);

  const counts = useMemo(
    () => ({
      all: all.length,
      published: all.filter((form) => form.status === "published").length,
      drafts: all.filter((form) => form.status === "draft").length,
      review: all.reduce((sum, form) => sum + form.pending, 0),
    }),
    [all],
  );

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return all
      .filter((form) => matchesTab(form, tab))
      .filter(
        (form) =>
          term === "" ||
          form.name.toLowerCase().includes(term) ||
          form.target_name.toLowerCase().includes(term),
      );
  }, [all, tab, query]);

  const live = visible.filter((form) => form.status === "published");
  const rest = visible.filter((form) => form.status !== "published");

  const deleteDialog = (
    <RegistrationPermanentDeleteDialog
      target={formToDelete}
      onCancel={() => setFormToDelete(null)}
      busy={deleteFormMut.isPending}
      onConfirm={(confirmation) => {
        if (formToDelete) deleteFormMut.mutate({ form_id: formToDelete.id, confirmation });
      }}
    />
  );

  if (isMobile) {
    return (
      <>
        <MobileRegistrationsList<ListTab>
          tab={tab}
          chips={TABS.map((entry) => ({
            value: entry.value,
            label: entry.value === "review" ? "Needs review" : entry.label,
            count: counts[entry.value],
          }))}
          onTabChange={(next) =>
            void navigate({ to: "/registrations", search: { tab: next }, replace: true })
          }
          query={query}
          onQueryChange={setQuery}
          loading={formsQuery.isLoading}
          totalCount={all.length}
          live={live}
          rest={rest}
          onNew={() => void navigate({ to: "/registrations/new" })}
          onDelete={setFormToDelete}
        />
        {deleteDialog}
      </>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <CenterTitleRow
        title="Registrations"
        description="Every sign-up form you've made, in one place. Create one whenever you set up a new tournament or event."
        actions={
          <Button onClick={() => void navigate({ to: "/registrations/new" })}>
            <Plus className="mr-1.5 size-4" aria-hidden />
            New registration
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <CenterTabBar<ListTab>
            variant="pill"
            label="Registration forms"
            value={tab}
            tabs={TABS.map((entry) => ({ ...entry, count: counts[entry.value] }))}
            onChange={(next) =>
              void navigate({ to: "/registrations", search: { tab: next }, replace: true })
            }
          />
        </div>
        <FilterSearchInput
          id="registrations-search"
          value={query}
          onChange={setQuery}
          placeholder="Search by name or tournament"
          label="Search registrations"
          className="w-full sm:w-72 sm:flex-none"
        />
      </div>

      {formsQuery.isLoading ? (
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading registrations"
          className="grid gap-4 sm:grid-cols-2"
        >
          <RegistrationCardSkeleton />
          <RegistrationCardSkeleton />
          <RegistrationCardSkeleton />
          <RegistrationCardSkeleton />
        </div>
      ) : formsQuery.error ? (
        <PanelError
          message="Couldn't load your registrations. Please try again."
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={formsQuery.isFetching}
              onClick={() => void formsQuery.refetch()}
            >
              Retry
            </Button>
          }
        />
      ) : visible.length === 0 ? (
        <CenterPanel className="text-center">
          <p className="type-body font-medium">
            {all.length === 0 ? "No registration forms yet" : "Nothing matches this filter"}
          </p>
          <p className="mx-auto mt-1 max-w-md type-footnote text-text-secondary">
            {all.length === 0
              ? "Create your first form and point it at a tournament, or at an event so one form covers all of its tournaments."
              : "Try another tab, or clear the search."}
          </p>
          {all.length === 0 ? (
            <Button className="mt-4" onClick={() => void navigate({ to: "/registrations/new" })}>
              <Plus className="mr-1.5 size-4" aria-hidden />
              New registration
            </Button>
          ) : null}
        </CenterPanel>
      ) : (
        <div className="space-y-5">
          {live.length > 0 ? (
            <FormGroup label="Live now" forms={live} onDelete={setFormToDelete} />
          ) : null}
          {rest.length > 0 ? (
            <FormGroup label="Not published yet" forms={rest} onDelete={setFormToDelete} />
          ) : null}
        </div>
      )}

      {deleteDialog}
    </div>
  );
}

function FormGroup({
  label,
  forms,
  onDelete,
}: {
  label: string;
  forms: WorkspaceForm[];
  onDelete: (form: WorkspaceForm) => void;
}) {
  return (
    <section className="space-y-2.5">
      <h2 className="type-caption-1 font-semibold tracking-wide text-text-muted uppercase">
        {label}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {forms.map((form) => (
          <FormCard key={form.id} form={form} onDelete={onDelete} />
        ))}
      </div>
    </section>
  );
}

function FormCard({
  form,
  onDelete,
}: {
  form: WorkspaceForm;
  onDelete: (form: WorkspaceForm) => void;
}) {
  const isEvent = form.target_type === "event";
  return (
    <div className="relative">
      <div className="absolute top-3 right-2 z-10">
        <RowActions label={`Actions for ${form.name}`}>
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onSelect={() => onDelete(form)}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete form
          </DropdownMenuItem>
        </RowActions>
      </div>
      <Link
        to="/registrations/$formId"
        params={{ formId: form.id }}
        className="block rounded-card border border-separator-strong bg-surface-0 p-5 pr-14 shadow-[var(--elevation-sm)] transition-[box-shadow,transform] duration-200 ease-[var(--ease-out-ui)] hover:-translate-y-0.5 hover:shadow-[var(--elevation-md)]"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <p className="truncate text-[1.0625rem] leading-snug font-semibold tracking-[-0.01em]">
              {form.name}
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-[0.8125rem] text-text-secondary">
              {isEvent ? (
                <CalendarRange className="size-3.5 shrink-0" aria-hidden />
              ) : (
                <Trophy className="size-3.5 shrink-0" aria-hidden />
              )}
              <span className="truncate">
                {isEvent ? "Event" : "Tournament"} · {form.target_name}
                {isEvent
                  ? ` · covers ${form.tournament_count} tournament${form.tournament_count === 1 ? "" : "s"}`
                  : ""}
              </span>
            </p>
          </div>
          <CenterPill tone={STATUS_TONES[form.display_status]}>
            {STATUS_LABELS[form.display_status]}
          </CenterPill>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-border pt-3.5 text-[0.8125rem] text-text-secondary">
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
    </div>
  );
}
