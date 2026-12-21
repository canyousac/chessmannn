import { FloatingSaveBar } from "@/components/ui/floating-save-bar";
// Organizer "Feedback form" tab content, shared by the event management
// screen and the tournament dashboard. Authorization is server-side (RLS);
// this panel only renders what the organizer is already allowed to do.

import { TournamentFeedbackSkeleton } from "@/components/tournaments/TournamentSkeletons";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { CenterTabBar } from "@/components/registration/center/CenterShell";
import { CenterEmptyState, CenterSection } from "@/components/registration/center/CenterSection";
import {
  closeFeedbackForm,
  deleteFeedbackForm,
  getFeedbackForm,
  saveFeedbackForm,
  reopenFeedbackForm,
} from "@/services/feedback/feedbackForms.functions";
import {
  DEFAULT_DISPLAY_OPTIONS,
  defaultFeedbackFields,
  readDisplayOptions,
  validateFeedbackFields,
  type FeedbackField,
} from "@/lib/feedback/fields";
import {
  feedbackEligibilityReason,
  type FeedbackEligibilityInput,
} from "@/lib/feedback/eligibility";
import { FeedbackBuilder, type FeedbackBuilderValue } from "./FeedbackBuilder";
import { FeedbackResponses } from "./FeedbackResponses";
import { ShareFeedbackButton } from "./ShareFeedbackButton";

interface FeedbackFormPanelProps {
  target: { event_id: string } | { tournament_id: string };
  /** Public slug used for the shareable, name-based feedback link. */
  slug: string;
  /** Live lifecycle state of the target, for the eligibility hint. */
  eligibility: Omit<FeedbackEligibilityInput, "formStatus">;
}

type PanelTab = "builder" | "responses";

/** The section's guidance, collapsed behind an info marker so the title row
 *  stays compact. It opens on tap, click or keyboard, so the wording stays
 *  reachable on phones where a hover-only hint would be invisible. */
function FeedbackFormInfo() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="About the feedback form"
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info className="size-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 p-3 type-caption-1 leading-relaxed text-text-secondary"
      >
        Collect participant feedback once everything is finished. Changes apply as soon as you save.
      </PopoverContent>
    </Popover>
  );
}

export function FeedbackFormPanel({ target, slug, eligibility }: FeedbackFormPanelProps) {
  const queryClient = useQueryClient();
  const queryKey = ["feedback-form", target];
  const { data, isPending, isError } = useQuery({
    queryKey,
    queryFn: () => getFeedbackForm({ data: target }),
  });

  const [tab, setTab] = useState<PanelTab>("builder");
  const [draft, setDraft] = useState<FeedbackBuilderValue | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  const form = data?.form ?? null;

  // Seed the editor from the loaded bundle (or the starter template).
  useEffect(() => {
    if (!data || draft) return;
    if (data.form) {
      setDraft({
        settings: {
          title: data.form.title,
          description: data.form.description ?? undefined,
          thankYouMessage: data.form.thank_you_message ?? undefined,
        },
        fields: data.fields.map((row) => ({
          key: row.field_key,
          label: row.label,
          helpText: row.help_text ?? undefined,
          type: row.field_type,
          required: row.is_required,
          config: row.config ?? {},
        })),
        displayOptions: readDisplayOptions(data.displayOptions),
      });
    } else {
      setDraft({
        settings: { title: "Share your feedback" },
        fields: defaultFeedbackFields(),
        displayOptions: { ...DEFAULT_DISPLAY_OPTIONS },
      });
    }
  }, [data, draft]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const eligibilityHint = useMemo(() => {
    if (!form) return null;
    return feedbackEligibilityReason({ formStatus: form.status, ...eligibility });
  }, [form, eligibility]);

  if (isPending) return <TournamentFeedbackSkeleton />;
  if (isError || !draft) {
    return (
      <CenterEmptyState
        title="Could not load the feedback form"
        description="Please try again in a moment."
      />
    );
  }

  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      setDirty(false);
      setDraft(null);
      await invalidate();
      toast.success(success);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  // One save: changes go live immediately, like event details.
  const save = () => {
    const problems = validateFeedbackFields(draft.fields);
    if (problems.length > 0) {
      toast.error(problems[0]);
      return;
    }
    void run(
      () =>
        saveFeedbackForm({
          data: {
            ...target,
            settings: draft.settings,
            fields: draft.fields,
            displayOptions: draft.displayOptions,
          },
        }),
      "Changes saved.",
    );
  };

  const confirmDiscard = (next: PanelTab) => {
    setTab(next);
  };

  const previewFields: FeedbackField[] = draft.fields;

  return (
    <div className="feedback-workspace">
      <CenterSection
        title="Feedback form"
        titleExtra={<FeedbackFormInfo />}
        headerClassName="sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
        actions={
          form ? (
            <ShareFeedbackButton
              target={{ kind: "event_id" in target ? "event" : "tournament", slug }}
              status={form.status}
              availabilityHint={eligibilityHint}
              pending={busy}
              onToggleStatus={() =>
                form.status === "closed"
                  ? run(() => reopenFeedbackForm({ data: { form_id: form.id } }), "Form reopened.")
                  : run(() => closeFeedbackForm({ data: { form_id: form.id } }), "Form closed.")
              }
            />
          ) : undefined
        }
      >
        {eligibilityHint && (
          <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            {eligibilityHint}
          </p>
        )}

        <CenterTabBar<PanelTab>
          label="Feedback form sections"
          variant="pill"
          tabs={[
            { value: "builder", label: "Builder" },
            { value: "responses", label: "Responses" },
          ]}
          value={tab}
          onChange={confirmDiscard}
        />

        {tab === "builder" && (
          <div className="space-y-4">
            <FeedbackBuilder
              value={draft}
              dirty={dirty}
              settingsActions={
                <div className="feedback-delete-row">
                  <span className="font-medium text-destructive">Delete form</span>{" "}
                  {form ? (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button type="button" variant="destructive" disabled={busy}>
                          Delete
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete this feedback form?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This permanently removes the form and every response. The event or
                            tournament itself is not affected. This cannot be undone.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() =>
                              run(
                                () =>
                                  deleteFeedbackForm({
                                    data: { form_id: form.id, confirmation: "DELETE" },
                                  }),
                                "Form deleted.",
                              )
                            }
                          >
                            Delete permanently
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : null}
                </div>
              }
              onChange={(next) => {
                setDraft(next);
                setDirty(true);
              }}
            />
            {(dirty || !form) && (
              <FloatingSaveBar
                ariaLabel="Feedback save actions"
                label={dirty ? "Unsaved changes" : form ? "All changes saved" : "Not saved yet"}
                onDiscard={() => {
                  setDraft(null);
                  setDirty(false);
                }}
                discardDisabled={busy || !dirty}
                onSave={save}
                saving={busy}
                saveDisabled={!dirty && Boolean(form)}
                saveShortcut={false}
              />
            )}
          </div>
        )}

        {tab === "responses" &&
          (form ? (
            <FeedbackResponses formId={form.id} fields={previewFields} />
          ) : (
            <CenterEmptyState
              title="No form yet"
              description="Save the form first; responses will appear here."
            />
          ))}
      </CenterSection>
    </div>
  );
}
