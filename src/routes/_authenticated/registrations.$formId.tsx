// Registration form workspace — layout.
//
// Registration is a sibling workspace of Tournaments: every management page of
// a registration form lives under /registrations/$formId/*. A tournament or an
// event is only the *target* of a form, never its parent in navigation.

import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useRef, useState } from "react";
import { eventEntryCounts } from "@/lib/registration/eventEntryView";
import { listWorkspaceSubmissions } from "@/services/registration/registrationWorkspace.functions";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { toastError } from "@/lib/errors/toast";
import { RegistrationPermanentDeleteDialog } from "@/components/deletion/PermanentDeleteDialogs";
import { deleteRegistrationForm } from "@/services/registration/registrationForms.functions";

import { Button } from "@/components/ui/button";
import { PanelError } from "@/components/common/PanelStates";
import {
  CardListSkeleton,
  DetailHeaderSkeleton,
  StatsSkeleton,
  TabBarSkeleton,
} from "@/components/common/Skeletons";
import {
  CenterBreadcrumb,
  CenterPanel,
  CenterTabBar,
} from "@/components/registration/center/CenterShell";
import { RegistrationWorkspaceHeader } from "@/components/registration/workspace/RegistrationWorkspaceHeader";
import {
  RegistrationFormEditorProvider,
  useFormEditorContext,
} from "@/components/registration/workspace/FormEditorContext";
import { useWorkspaceForm } from "@/components/registration/workspace/useWorkspaceForm";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileChipRow, MobilePage, MobileTopBar } from "@/components/mobile/mobile-ui";
import { FloatingSaveBar } from "@/components/ui/floating-save-bar";
import { shareableRegistrationPath } from "@/lib/registration/public-link";
import { SharePublicFormButton } from "@/components/registration/SharePublicFormButton";
import { useEditShareSlug } from "@/components/registration/useEditShareSlug";

export const Route = createFileRoute("/_authenticated/registrations/$formId")({
  head: () => ({
    meta: [
      { title: "Registration form — ChessManager" },
      {
        name: "description",
        content: "Build a registration form, pick its tournaments and review who has registered.",
      },
      { property: "og:title", content: "Registration form — ChessManager" },
      {
        property: "og:description",
        content: "Build a registration form, pick its tournaments and review who has registered.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegistrationFormLayout,
});

const TABS = [
  { value: "details", label: "Display Details", to: "/registrations/$formId/details" },
  { value: "form", label: "Edit Form", to: "/registrations/$formId/form" },
  { value: "fee", label: "Form details", to: "/registrations/$formId/fee" },
  { value: "entries", label: "Entries", to: "/registrations/$formId/entries" },
] as const;

type FormTab = (typeof TABS)[number]["value"];

function RegistrationFormLayout() {
  const { formId } = Route.useParams();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { form, isLoading, error, isFetching, retry } = useWorkspaceForm(formId);
  // Event forms: the Entries tab counts displayed tournament entries (same
  // query and view model as the Entries table), never the parent registration.
  const submissions = useServerFn(listWorkspaceSubmissions);
  const submissionsQuery = useQuery({
    queryKey: ["registration-workspace", "submissions"],
    queryFn: () => submissions({ data: undefined }),
    enabled: Boolean(form && form.target_type === "event"),
  });
  const entriesCount = useMemo(() => {
    if (form?.target_type === "event" && submissionsQuery.data) {
      return eventEntryCounts(submissionsQuery.data, formId).total;
    }
    return form?.registrations ?? 0;
  }, [form?.target_type, form?.registrations, submissionsQuery.data, formId]);
  const isMobile = useIsMobile();
  const qc = useQueryClient();
  const removeForm = useServerFn(deleteRegistrationForm);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Same safe-delete rule as the registrations list: the server refuses forms
  // that already collected sign-ups or payments and explains why.
  const removeFormMut = useMutation({
    mutationFn: (confirmation: string) => removeForm({ data: { form_id: formId, confirmation } }),
    onSuccess: () => {
      setDeleteOpen(false);
      qc.invalidateQueries({ queryKey: ["registration-workspace"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Registration form deleted");
      void navigate({ to: "/registrations", search: { tab: "all" as const } });
    },
    onError: (e: unknown) => toastError(e, "We couldn't delete this form. Please try again."),
  });

  const deleteDialog = form ? (
    <RegistrationPermanentDeleteDialog
      target={deleteOpen ? { id: formId, name: form.name } : null}
      onCancel={() => setDeleteOpen(false)}
      busy={removeFormMut.isPending}
      onConfirm={(confirmation) => removeFormMut.mutate(confirmation)}
    />
  ) : null;

  const segment = pathname.replace(/\/+$/, "").split("/").pop();
  const active: FormTab =
    segment === "form" || segment === "details" || segment === "fee" || segment === "entries"
      ? segment
      : "entries";

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <DetailHeaderSkeleton />
        <StatsSkeleton items={3} />
        <TabBarSkeleton tabs={4} />
        <CardListSkeleton count={3} label="Loading registration" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        <PanelError
          message="Couldn't load this registration. Please try again."
          action={
            <Button type="button" variant="outline" size="sm" loading={isFetching} onClick={retry}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (!form) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
        <CenterPanel className="text-center">
          <p className="type-body font-medium">This registration form is no longer available</p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/registrations" search={{ tab: "all" as const }}>
              Back to registrations
            </Link>
          </Button>
        </CenterPanel>
      </div>
    );
  }

  // "Event · Name" line shared by both layouts: muted target label, the
  // target's own name brighter and clickable (matches the tournament list).
  const targetLabel = form.target_type === "event" ? "Event" : "Tournament";
  const targetDescription = (
    <>
      <span className="text-text-muted">{targetLabel}</span>
      <span aria-hidden> · </span>
      {form.target_type === "event" ? (
        <Link
          to="/events/$id"
          params={{ id: form.target_id }}
          className="text-text-primary hover:underline"
        >
          {form.target_name}
        </Link>
      ) : (
        <Link
          to="/tournaments/$slug"
          params={{ slug: form.target_slug }}
          className="text-text-primary hover:underline"
        >
          {form.target_name}
        </Link>
      )}
    </>
  );

  if (isMobile) {
    return (
      <RegistrationFormEditorProvider
        tournamentId={form.target_type === "tournament" ? form.target_id : undefined}
        eventId={form.target_type === "event" ? form.target_id : undefined}
        targetName={form.target_name}
        onDelete={() => setDeleteOpen(true)}
        deleteBusy={removeFormMut.isPending}
      >
        <MobilePage className="space-y-4">
          <MobileTopBar
            leading={
              <Link
                to="/registrations"
                search={{ tab: "all" as const }}
                className="inline-flex min-h-11 items-center gap-0.5 pl-1 text-[0.9375rem] text-text-accent"
              >
                <ChevronLeft className="size-5" aria-hidden />
                Registrations
              </Link>
            }
          />

          <RegistrationWorkspaceHeader
            title={form.name}
            status={form.display_status}
            description={targetDescription}
            actions={
              <>
                <RegistrationShare
                  publicToken={form.public_token}
                  targetType={form.target_type}
                  targetSlug={form.target_slug}
                  targetId={form.target_id}
                />
              </>
            }
          />

          <MobileChipRow<FormTab>
            label="Registration sections"
            value={active}
            onChange={(next) => {
              const target = TABS.find((tab) => tab.value === next);
              if (!target) return;
              void navigate({ to: target.to, params: { formId } });
            }}
            chips={TABS.map((tab) => ({
              value: tab.value,
              label: tab.label,
              ...(tab.value === "entries" && entriesCount > 0 ? { count: entriesCount } : {}),
            }))}
          />

          <Outlet />
          <WorkspaceSaveBar />
          {deleteDialog}
        </MobilePage>
      </RegistrationFormEditorProvider>
    );
  }

  return (
    <RegistrationFormEditorProvider
      tournamentId={form.target_type === "tournament" ? form.target_id : undefined}
      eventId={form.target_type === "event" ? form.target_id : undefined}
      targetName={form.target_name}
      onDelete={() => setDeleteOpen(true)}
      deleteBusy={removeFormMut.isPending}
    >
      <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        <CenterBreadcrumb
          items={[
            <Link key="root" to="/registrations" search={{ tab: "all" as const }}>
              Registrations
            </Link>,
            form.name,
            TABS.find((tab) => tab.value === active)?.label ?? "Entries",
          ]}
        />

        <RegistrationWorkspaceHeader
          title={form.name}
          status={form.display_status}
          description={targetDescription}
          actions={
            <>
              <RegistrationShare
                publicToken={form.public_token}
                targetType={form.target_type}
                targetSlug={form.target_slug}
                targetId={form.target_id}
              />
            </>
          }
          meta={
            form.target_type === "tournament" ? (
              <Link
                to="/tournaments/$slug"
                params={{ slug: form.target_slug }}
                className="inline-flex items-center gap-1 text-text-accent hover:underline"
              >
                Open in Tournaments
                <ExternalLink className="size-3" aria-hidden />
              </Link>
            ) : null
          }
        />

        <CenterTabBar<FormTab>
          variant="pill"
          label="Registration form"
          value={active}
          tabs={TABS.map((tab) => ({
            value: tab.value,
            label: tab.label,
            ...(tab.value === "entries" && entriesCount > 0 ? { count: entriesCount } : {}),
          }))}
          onChange={(next) => {
            const target = TABS.find((tab) => tab.value === next);
            if (!target) return;
            void navigate({ to: target.to, params: { formId } });
          }}
        />

        <Outlet />
        <WorkspaceSaveBar />
        {deleteDialog}
      </div>
    </RegistrationFormEditorProvider>
  );
}

/**
 * One floating Save for every tab, reusing the shared Players-style bar: it
 * persists the shared draft (fields, settings, tournament selection) plus the
 * fee panel's handle when that tab reported one. Saving a live form publishes
 * the changes, so the public form always matches what was saved — there is no
 * separate Publish/Republish step.
 */
function WorkspaceSaveBar() {
  const editor = useFormEditorContext();
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const saving = editor.saving || editor.publishing || (editor.feeSave?.saving ?? false);
  const dirty = editor.dirty || (editor.feeSave?.dirty ?? false);
  if (!dirty && !saving) return null;
  const blocked = !editor.validation.ok;
  return (
    <FloatingSaveBar
      ariaLabel="Registration save actions"
      onDiscard={() => {
        if (editor.feeSave?.dirty) editor.feeSave.discard();
        editor.discard();
      }}
      discardDisabled={saving || (!editor.dirty && !(editor.feeSave?.dirty ?? false))}
      saving={saving}
      saveDisabled={saving || blocked}
      saveTitle={blocked ? "Fix the listed problems before saving" : undefined}
      onSave={() => {
        void (async () => {
          const current = editorRef.current;
          if (current.feeSave?.dirty) {
            const feeSaved = await current.feeSave.save();
            if (!feeSaved) return;
          }
          const latest = editorRef.current;
          if (latest.dirty) latest.save();
        })();
      }}
    />
  );
}

function RegistrationShare({
  publicToken,
  targetType,
  targetSlug,
  targetId,
}: {
  publicToken: string;
  targetType: string;
  targetSlug: string;
  targetId: string;
}) {
  const editor = useFormEditorContext();
  const linkEdit = useEditShareSlug(
    targetType === "tournament" || targetType === "event"
      ? { kind: targetType, id: targetId, slug: targetSlug }
      : null,
  );
  return (
    <SharePublicFormButton
      path={shareableRegistrationPath({ token: publicToken, targetType, targetSlug })}
      label="Share"
      linkEdit={linkEdit}
      status={editor.status}
      onStatusChange={editor.setFormStatus}
      pending={editor.togglingStatus}
    />
  );
}
