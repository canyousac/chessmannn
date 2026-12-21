// Registration Center — shared form-editor state (UI consolidation only).
//
// Extracted verbatim from the former standalone builder route so the Builder
// and Settings tabs of the Registration Center edit ONE piece of state and
// share the same save / publish / open / close mutations. No engine, service
// or schema behaviour changed.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  clearUnsavedDraft,
  readUnsavedDraft,
  writeUnsavedDraft,
} from "@/lib/registration/unsaved-draft";
import { toast } from "sonner";

import { toDescriptors, validateBuilderForm, type BuilderField } from "@/lib/registration/builder";
import {
  applyTemplate,
  getRegistrationTemplate,
  type RegistrationTemplatePaymentHint,
} from "@/lib/registration/templates";
import {
  bundleToBuilderFields,
  closeRegistrationForm,
  getRegistrationForm,
  publishRegistrationForm,
  reopenRegistrationForm,
  saveRegistrationForm,
} from "@/services/registration/registrationForms.functions";
import type { RegistrationFormBundle } from "@/services/registration/registrationForms.functions";
import type { WorkspaceForm } from "@/services/registration/registrationWorkspace.functions";
import type { FormSettingsInput } from "@/services/registration/registrationForms.schema";
import type { RegistrationFormStatus } from "@/services/registration/registration.types";
import {
  DEFAULT_TOURNAMENT_SELECTION,
  normalizeTournamentSelection,
  type TournamentSelectionConfig,
} from "@/lib/registration/tournamentSelection";

export const DEFAULT_FORM_SETTINGS: FormSettingsInput = {
  name: "Registration",
  description: null,
  opens_at: null,
  closes_at: null,
  capacity: null,
  waitlist_enabled: true,
  approval_mode: "manual",
  duplicate_policy: "warn",
  confirmation_message: null,
  coupon_enabled: false,
  coupon_code: null,
  coupon_discount: null,
};

/** Stored timestamps come back with a "+00:00" offset; the API expects UTC "Z". */
function toUtcIso(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function settingsFromBundle(
  bundle: RegistrationFormBundle,
  tournamentName: string | undefined,
): FormSettingsInput {
  const form = bundle.form;
  if (!form)
    return { ...DEFAULT_FORM_SETTINGS, name: `${tournamentName ?? "Tournament"} registration` };
  return {
    name: form.name,
    description: form.description,
    opens_at: toUtcIso(form.opens_at),
    closes_at: toUtcIso(form.closes_at),
    capacity: form.capacity,
    waitlist_enabled: form.waitlist_enabled,
    approval_mode: form.approval_mode,
    duplicate_policy: form.duplicate_policy,
    confirmation_message: form.confirmation_message,
    coupon_enabled: form.coupon_enabled,
    coupon_code: form.coupon_code,
    coupon_discount: form.coupon_discount === null ? null : Number(form.coupon_discount),
  };
}

export const FORM_STATUS_LABELS: Record<RegistrationFormStatus, string> = {
  draft: "Draft",
  published: "Published",
  closed: "Closed",
};

/** Which target the editor is editing the form of. Exactly one id is set. */
export interface RegistrationFormTarget {
  tournamentId?: string | undefined;
  eventId?: string | undefined;
}

export interface RegistrationFormEditor {
  fields: readonly BuilderField[];
  settings: FormSettingsInput;
  /** Event forms only: which tournaments participants may pick, and how many. */
  selection: TournamentSelectionConfig;
  dirty: boolean;
  status: RegistrationFormStatus;
  /** True once a saved form exists for the target. */
  hasForm: boolean;
  /** True while the saved form is still being read. */
  loading: boolean;
  version: number | null;
  validation: ReturnType<typeof validateBuilderForm>;
  paymentHint: RegistrationTemplatePaymentHint | null;
  couponEntryFee: number;
  saving: boolean;
  publishing: boolean;
  togglingStatus: boolean;
  setFields: (next: readonly BuilderField[]) => void;
  patchSettings: (patch: Partial<FormSettingsInput>) => void;
  patchSelection: (patch: Partial<TournamentSelectionConfig>) => void;
  applyFormTemplate: (templateId: string) => void;
  /** Word-style undo: restores the draft as it was before the last change. */
  undo: () => void;
  canUndo: boolean;
  /** Discard reverts every unsaved change back to the last saved form. */
  discard: () => void;
  save: () => void;
  publish: () => void;
  setFormStatus: (next: "closed" | "published") => void;
}

export function useRegistrationFormEditor(
  target: RegistrationFormTarget | string | undefined,
  tournamentName: string | undefined,
): RegistrationFormEditor {
  const resolved: RegistrationFormTarget =
    typeof target === "string" ? { tournamentId: target } : (target ?? {});
  const tournamentId = resolved.tournamentId;
  const eventId = resolved.eventId;
  const targetId = eventId ?? tournamentId;
  const qc = useQueryClient();
  const getForm = useServerFn(getRegistrationForm);
  const saveForm = useServerFn(saveRegistrationForm);
  const publishForm = useServerFn(publishRegistrationForm);
  const closeForm = useServerFn(closeRegistrationForm);
  const reopenForm = useServerFn(reopenRegistrationForm);

  const [fields, setFieldsState] = useState<readonly BuilderField[]>([]);
  const [settings, setSettings] = useState<FormSettingsInput>(DEFAULT_FORM_SETTINGS);
  const [dirty, setDirty] = useState(false);
  const [loadedFormId, setLoadedFormId] = useState<string | null>(null);
  const [paymentHint, setPaymentHint] = useState<RegistrationTemplatePaymentHint | null>(null);
  const [selection, setSelection] = useState<TournamentSelectionConfig>(
    DEFAULT_TOURNAMENT_SELECTION,
  );
  const draftRevisionRef = useRef(0);
  const selectionRevisionRef = useRef(0);
  const submissionInFlightRef = useRef(false);

  // Undo history: a snapshot of the draft before each change (capped, like
  // Word's undo stack). Cleared whenever a form is (re)loaded so undo never
  // reaches across forms or restores state the server no longer holds.
  interface DraftSnapshot {
    fields: readonly BuilderField[];
    settings: FormSettingsInput;
    selection: TournamentSelectionConfig;
    revision: number;
  }
  const pastRef = useRef<DraftSnapshot[]>([]);
  const savedRef = useRef<DraftSnapshot | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const pushHistory = (snapshot: DraftSnapshot) => {
    pastRef.current = [...pastRef.current.slice(-49), snapshot];
    setCanUndo(true);
  };

  const formQuery = useQuery({
    queryKey: ["registration-form", targetId],
    queryFn: () =>
      getForm({ data: eventId ? { event_id: eventId } : { tournament_id: tournamentId! } }),
    enabled: Boolean(targetId),
  });
  const selectionKey = eventId ? `tournament-selection:${eventId}` : null;
  const rememberSelection = (next: TournamentSelectionConfig) => {
    if (selectionKey) writeUnsavedDraft(selectionKey, next);
  };
  const forgetSelection = () => {
    if (selectionKey) clearUnsavedDraft(selectionKey);
  };

  // Hydrate editor state once per loaded form; later loads never clobber edits.
  useEffect(() => {
    const bundle = formQuery.data;
    if (!bundle) return;
    const identity = bundle.form?.id ?? "new";
    if (loadedFormId === identity) return;
    setLoadedFormId(identity);
    draftRevisionRef.current = 0;
    selectionRevisionRef.current = 0;
    const savedFields = bundleToBuilderFields(bundle.fields);
    const savedSettings = settingsFromBundle(bundle, tournamentName);
    const savedSelection = normalizeTournamentSelection(bundle.form?.tournament_selection ?? null);
    // Keep the saved snapshot for Discard: it reverts every unsaved change.
    savedRef.current = {
      fields: savedFields,
      settings: savedSettings,
      selection: savedSelection,
      revision: draftRevisionRef.current,
    };
    setFieldsState(savedFields);
    setSettings(savedSettings);
    setSelection(savedSelection);
    pastRef.current = [];
    setCanUndo(false);
    setDirty(false);
    // Unsaved tournament-selection edits survive leaving the workspace.
    if (selectionKey) {
      const unsaved = readUnsavedDraft<TournamentSelectionConfig>(selectionKey);
      if (unsaved) {
        setSelection(normalizeTournamentSelection(unsaved));
        setDirty(true);
      }
    }
  }, [formQuery.data, loadedFormId, tournamentName, selectionKey]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const validation = useMemo(() => validateBuilderForm(fields), [fields]);

  const payload = () => ({
    ...(eventId ? { event_id: eventId, tournament_selection: selection } : {}),
    ...(eventId ? {} : { tournament_id: tournamentId! }),
    settings,
    fields: toDescriptors(fields).map((field) => ({
      key: field.key,
      label: field.label,
      type: field.type,
      required: field.required,
      system: field.system ?? false,
      helpText: field.helpText ?? null,
      config: (field.config ?? {}) as Record<string, unknown>,
    })),
  });

  const formQueryKey = ["registration-form", targetId] as const;
  const workspaceFormsKey = ["registration-workspace", "forms"] as const;
  const workspaceSubmissionsKey = ["registration-workspace", "submissions"] as const;

  const updateWorkspaceSummary = (savedForm: NonNullable<RegistrationFormBundle["form"]>) => {
    const current = qc.getQueryData<WorkspaceForm[]>(workspaceFormsKey);
    if (!current) return;
    qc.setQueryData<WorkspaceForm[]>(
      workspaceFormsKey,
      current.map((row) => {
        if (row.id !== savedForm.id) return row;
        const deadlinePassed =
          savedForm.closes_at !== null && new Date(savedForm.closes_at).getTime() <= Date.now();
        const lifecycleClosed =
          savedForm.status === "published" &&
          row.status === "published" &&
          row.display_status === "closed";
        const displayStatus =
          savedForm.status === "published" && (deadlinePassed || lifecycleClosed)
            ? "closed"
            : savedForm.status;
        return {
          ...row,
          name: savedForm.name,
          status: savedForm.status,
          display_status: displayStatus,
        };
      }),
    );
  };

  const cancelWorkspaceReads = async () => {
    await Promise.all([
      qc.cancelQueries({ queryKey: formQueryKey, exact: true }),
      qc.cancelQueries({ queryKey: workspaceFormsKey, exact: true }),
      qc.cancelQueries({ queryKey: workspaceSubmissionsKey, exact: true }),
    ]);
  };

  const refreshWorkspaceReads = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: workspaceFormsKey, exact: true }),
      qc.invalidateQueries({ queryKey: workspaceSubmissionsKey, exact: true }),
    ]);
  };

  const applySavedBundle = async (
    bundle: RegistrationFormBundle,
    revision: number,
    selectionRevision: number,
  ) => {
    await cancelWorkspaceReads();
    qc.setQueryData(formQueryKey, bundle);
    if (bundle.form) updateWorkspaceSummary(bundle.form);

    const savedFields = bundleToBuilderFields(bundle.fields);
    const savedSettings = settingsFromBundle(bundle, tournamentName);
    const savedSelection = normalizeTournamentSelection(bundle.form?.tournament_selection ?? null);
    savedRef.current = {
      fields: savedFields,
      settings: savedSettings,
      selection: savedSelection,
      revision,
    };
    setLoadedFormId(bundle.form?.id ?? "new");

    if (draftRevisionRef.current === revision) {
      setFieldsState(savedFields);
      setSettings(savedSettings);
      setSelection(savedSelection);
      pastRef.current = [];
      setCanUndo(false);
      setDirty(false);
    } else {
      pastRef.current = pastRef.current.filter((snapshot) => snapshot.revision >= revision);
      setCanUndo(pastRef.current.length > 0);
      setDirty(true);
    }
    if (selectionRevisionRef.current === selectionRevision) forgetSelection();
    await refreshWorkspaceReads();
  };

  const applySavedStatus = async (savedForm: NonNullable<RegistrationFormBundle["form"]>) => {
    await cancelWorkspaceReads();
    const current = qc.getQueryData<RegistrationFormBundle>(formQueryKey) ?? formQuery.data;
    if (current) qc.setQueryData(formQueryKey, { ...current, form: savedForm });
    updateWorkspaceSummary(savedForm);
    await refreshWorkspaceReads();
  };

  const saveMut = useMutation({
    mutationFn: (input: {
      payload: ReturnType<typeof payload>;
      revision: number;
      selectionRevision: number;
    }) => saveForm({ data: input.payload }),
    onSuccess: async (bundle, input) => {
      await applySavedBundle(bundle, input.revision, input.selectionRevision);
      toast.success("Draft saved");
    },
    onError: (error) => toastError(error, "We couldn't save your changes. Please try again."),
    onSettled: () => {
      submissionInFlightRef.current = false;
    },
  });

  const publishMut = useMutation({
    mutationFn: (input: {
      payload: ReturnType<typeof payload>;
      revision: number;
      selectionRevision: number;
    }) => publishForm({ data: input.payload }),
    onSuccess: async (bundle, input) => {
      await applySavedBundle(bundle, input.revision, input.selectionRevision);
      toast.success(
        formQuery.data?.form?.status === "published" ? "Changes published" : "Form published",
      );
    },
    onError: (error) => toastError(error, "We couldn't publish this. Please try again."),
    onSettled: () => {
      submissionInFlightRef.current = false;
    },
  });

  const statusMut = useMutation({
    mutationFn: (next: "closed" | "published") => {
      const formId = formQuery.data?.form?.id;
      if (!formId) throw new Error("Save the form before changing its status");
      return next === "closed"
        ? closeForm({ data: { form_id: formId } })
        : reopenForm({ data: { form_id: formId } });
    },
    onSuccess: async (savedForm) => {
      await applySavedStatus(savedForm);
      toast.success("Registration status updated");
    },
    onError: (error) => toastError(error, "We couldn't save your changes. Please try again."),
    onSettled: () => {
      submissionInFlightRef.current = false;
    },
  });

  return {
    fields,
    settings,
    selection,
    dirty,
    status: formQuery.data?.form?.status ?? "draft",
    hasForm: Boolean(formQuery.data?.form),
    loading: formQuery.isLoading,
    version: formQuery.data?.form?.version ?? null,
    validation,
    paymentHint,
    couponEntryFee: formQuery.data?.coupon_entry_fee ?? 0,
    saving: saveMut.isPending,
    publishing: publishMut.isPending,
    togglingStatus: statusMut.isPending,
    setFields: (next) => {
      pushHistory({ fields, settings, selection, revision: draftRevisionRef.current });
      draftRevisionRef.current += 1;
      setFieldsState(next);
      setDirty(true);
    },
    patchSettings: (patch) => {
      pushHistory({ fields, settings, selection, revision: draftRevisionRef.current });
      draftRevisionRef.current += 1;
      setSettings((current) => ({ ...current, ...patch }));
      setDirty(true);
    },
    patchSelection: (patch) => {
      pushHistory({ fields, settings, selection, revision: draftRevisionRef.current });
      draftRevisionRef.current += 1;
      selectionRevisionRef.current += 1;
      const nextSelection = normalizeTournamentSelection({ ...selection, ...patch });
      setSelection(nextSelection);
      rememberSelection(nextSelection);
      setDirty(true);
    },
    undo: () => {
      const snapshot = pastRef.current.at(-1);
      if (!snapshot) return;
      pastRef.current = pastRef.current.slice(0, -1);
      setCanUndo(pastRef.current.length > 0);
      draftRevisionRef.current += 1;
      if (JSON.stringify(snapshot.selection) !== JSON.stringify(selection)) {
        selectionRevisionRef.current += 1;
      }
      setFieldsState(snapshot.fields);
      setSettings(snapshot.settings);
      setSelection(snapshot.selection);
      rememberSelection(snapshot.selection);
      setDirty(true);
    },
    canUndo,
    discard: () => {
      if (submissionInFlightRef.current) return;
      draftRevisionRef.current += 1;
      selectionRevisionRef.current += 1;
      const saved = savedRef.current;
      if (saved) {
        setFieldsState(saved.fields);
        setSettings(saved.settings);
        setSelection(saved.selection);
      }
      forgetSelection();
      pastRef.current = [];
      setCanUndo(false);
      setDirty(false);
    },
    applyFormTemplate: (templateId) => {
      const template = getRegistrationTemplate(templateId);
      if (!template) return;
      if (fields.length > 0 && !window.confirm("Replace the current fields with this template?")) {
        return;
      }
      pushHistory({ fields, settings, selection, revision: draftRevisionRef.current });
      draftRevisionRef.current += 1;
      setFieldsState(applyTemplate(templateId));
      setSettings((current) => ({
        ...current,
        waitlist_enabled: template.settings.waitlistEnabled,
        approval_mode: template.settings.approvalMode,
        duplicate_policy: template.settings.duplicatePolicy,
      }));
      setPaymentHint(template.settings.payment ?? null);
      setDirty(true);
    },
    // A live form stays live: saving publishes the changes instead of leaving
    // them unpublished behind a "Draft saved" message.
    save: () => {
      if (submissionInFlightRef.current) return;
      submissionInFlightRef.current = true;
      const input = {
        payload: payload(),
        revision: draftRevisionRef.current,
        selectionRevision: selectionRevisionRef.current,
      };
      if (formQuery.data?.form?.status === "published") publishMut.mutate(input);
      else saveMut.mutate(input);
    },
    publish: () => {
      if (submissionInFlightRef.current) return;
      submissionInFlightRef.current = true;
      publishMut.mutate({
        payload: payload(),
        revision: draftRevisionRef.current,
        selectionRevision: selectionRevisionRef.current,
      });
    },
    setFormStatus: (next) => {
      if (submissionInFlightRef.current) return;
      submissionInFlightRef.current = true;
      statusMut.mutate(next);
    },
  };
}
