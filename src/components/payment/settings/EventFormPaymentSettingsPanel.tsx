// Event-level entry fee — one fee for the whole event registration form.
//
// Presentation only: `saveEventFormPaymentSettings` re-validates everything
// through the same `validateTournamentPaymentSettings` engine the per-
// tournament fee uses. A fee of zero means free entry and the public flow
// skips the payment step. The fee is charged ONCE per registration, whatever
// the number of tournaments in the event and whatever the player selects.

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { toastError } from "@/lib/errors/toast";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CreditCard } from "lucide-react";
import { EntryFeeEditor, type FeeSaveHandle } from "./EntryFeeEditor";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DEFAULT_PAYMENT_CURRENCY,
  getPaymentProvider,
  listSelectablePaymentProviders,
  type PaymentProviderId,
} from "@/lib/payment";
import {
  getEventFormPaymentSettings,
  getOrganizationPaymentMethod,
  getPaymentProviderSelection,
  saveEventFormPaymentSettings,
} from "@/services/payment/organizationPayment.functions";

export interface EventFormPaymentSettingsPanelProps {
  /** The event registration form that owns the fee. */
  formId: string;
  /** Event id used to invalidate derived registration-form fee data. */
  eventId: string;
  /** Reports the panel's save handle so a host toolbar can trigger it. */
  onSaveHandleChange?: (handle: FeeSaveHandle | null) => void;
}

interface FormState {
  provider: PaymentProviderId | "none";
  entryFee: string;
  currency: string;
  customInstructions: string;
  allowFreeRegistration: boolean;
}

const EMPTY: FormState = {
  provider: "none",
  entryFee: "0",
  currency: DEFAULT_PAYMENT_CURRENCY,
  customInstructions: "",
  allowFreeRegistration: false,
};

export function EventFormPaymentSettingsPanel({
  formId,
  eventId,
  onSaveHandleChange,
}: EventFormPaymentSettingsPanelProps) {
  const qc = useQueryClient();
  const loadFn = useServerFn(getEventFormPaymentSettings);
  const methodFn = useServerFn(getOrganizationPaymentMethod);
  const selectionFn = useServerFn(getPaymentProviderSelection);
  const saveFn = useServerFn(saveEventFormPaymentSettings);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [showEventFeeEditor, setShowEventFeeEditor] = useState(false);
  // True once the organizer touches a field; while dirty, a background refetch
  // must not clobber the edits, and a save resyncs from the returned row.
  const [dirty, setDirty] = useState(false);
  const draftRevisionRef = useRef(0);
  const saveInFlightRef = useRef(false);
  const patch = (partial: Partial<FormState>) => {
    draftRevisionRef.current += 1;
    setDirty(true);
    setForm((current) => ({ ...current, ...partial }));
  };

  const settings = useQuery({
    queryKey: ["event-form-payment-settings", formId],
    queryFn: () => loadFn({ data: { formId } }),
  });
  const selection = useQuery({
    queryKey: ["payment-provider-selection"],
    queryFn: () => selectionFn(),
  });
  const method = useQuery({
    queryKey: ["organization-payment-method"],
    queryFn: () => methodFn(),
  });

  useEffect(() => {
    const row = settings.data;
    if (!row || dirty) return;
    setForm({
      provider: row.provider || "none",
      entryFee: String(Number(row.entry_fee)),
      currency: row.currency,
      customInstructions: row.custom_instructions ?? "",
      allowFreeRegistration: row.allow_free_registration,
    });
  }, [settings.data, dirty]);

  const save = useMutation({
    mutationFn: (input: { form: FormState; revision: number }) =>
      saveFn({
        data: {
          formId,
          provider: input.form.provider === "none" ? null : input.form.provider,
          entryFee: Number(input.form.entryFee) || 0,
          currency: input.form.currency.toUpperCase(),
          customInstructions:
            input.form.customInstructions.trim() === "" ? null : input.form.customInstructions,
          allowFreeRegistration: input.form.allowFreeRegistration,
        },
      }),
    onSuccess: async (row, input) => {
      const settingsKey = ["event-form-payment-settings", formId] as const;
      const formKey = ["registration-form", eventId] as const;
      await Promise.all([
        qc.cancelQueries({ queryKey: settingsKey, exact: true }),
        qc.cancelQueries({ queryKey: formKey, exact: true }),
      ]);
      qc.setQueryData(settingsKey, row);
      if (draftRevisionRef.current === input.revision) {
        setDirty(false);
        setForm({
          provider: row.provider || "none",
          entryFee: String(Number(row.entry_fee)),
          currency: row.currency,
          customInstructions: row.custom_instructions ?? "",
          allowFreeRegistration: row.allow_free_registration,
        });
      } else {
        setDirty(true);
      }
      void qc.invalidateQueries({ queryKey: formKey, exact: true });
      toast.success("Event entry fee saved");
    },
    onError: (error: unknown) => toastError(error, "Could not save the entry fee"),
  });

  // Let a host toolbar "Save changes" button persist the fee too; the panel
  // still owns the mutation, this only exposes a trigger for it.
  const { mutateAsync: saveMutateAsync, isPending: savePending } = save;
  const saveForWorkspace = useCallback(async () => {
    if (saveInFlightRef.current) return false;
    saveInFlightRef.current = true;
    try {
      await saveMutateAsync({ form, revision: draftRevisionRef.current });
      return true;
    } catch {
      return false;
    } finally {
      saveInFlightRef.current = false;
    }
  }, [form, saveMutateAsync]);
  const discardForWorkspace = useCallback(() => {
    if (saveInFlightRef.current || savePending) return;
    draftRevisionRef.current += 1;
    const row = settings.data;
    setForm(
      row
        ? {
            provider: row.provider || "none",
            entryFee: String(Number(row.entry_fee)),
            currency: row.currency,
            customInstructions: row.custom_instructions ?? "",
            allowFreeRegistration: row.allow_free_registration,
          }
        : EMPTY,
    );
    setDirty(false);
  }, [savePending, settings.data]);
  useEffect(() => {
    if (!onSaveHandleChange) return;
    onSaveHandleChange({
      save: saveForWorkspace,
      discard: discardForWorkspace,
      dirty,
      saving: savePending,
    });
    return () => onSaveHandleChange(null);
  }, [onSaveHandleChange, dirty, savePending, saveForWorkspace, discardForWorkspace]);

  const selectable = listSelectablePaymentProviders(selection.data ?? {});
  // A saved provider that is not selectable right now (e.g. a sandbox-gated
  // provider with the gate closed) must still render its label, not a blank.
  const providers =
    form.provider &&
    form.provider !== "none" &&
    !selectable.some((entry) => entry.id === form.provider)
      ? [...selectable, getPaymentProvider(form.provider)]
      : selectable;
  const missingMethod = method.isFetched && !method.data;
  const hasEventPricing = Boolean(
    settings.data &&
    (settings.data.provider !== null ||
      settings.data.entry_fee > 0 ||
      settings.data.custom_instructions !== null ||
      settings.data.allow_free_registration),
  );

  // The event fee lives in five columns added by
  // db/migrations/20260866000000_event_registration_entry_fee.sql. Until that
  // script has been run against the database, every read and write fails with
  // a schema-cache error. Say so plainly instead of showing the raw message.
  const loadMessage = settings.error instanceof Error ? settings.error.message : "";
  const schemaMissing = /schema cache|payment_allow_free_registration/i.test(loadMessage);

  if (!settings.isPending && !settings.isError && !hasEventPricing && !showEventFeeEditor) {
    return (
      <div className="ef-event-fee-setup">
        <div>
          <h2>Event entry fee</h2>
          <p>No single event fee is set. Tournament-specific fees remain available below.</p>
        </div>
        <Button type="button" variant="outline" onClick={() => setShowEventFeeEditor(true)}>
          Configure event fee
        </Button>
      </div>
    );
  }

  return (
    <Card className="ef-card">
      <CardHeader className="ef-card-header">
        <span className="ef-icon">
          <CreditCard size={20} aria-hidden="true" />
        </span>
        <div>
          <CardTitle className="ef-card-title">Event entry fee</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="ef-card-content space-y-4">
        {missingMethod ? (
          <Alert>
            <AlertTitle>No payment destination configured</AlertTitle>
            <AlertDescription>
              Add your UPI QR code on the Payments page before charging an entry fee.
            </AlertDescription>
          </Alert>
        ) : null}

        {settings.isError ? (
          <Alert variant="destructive">
            <AlertTitle>
              {schemaMissing
                ? "The database is missing the event entry fee columns"
                : "Could not load the entry fee"}
            </AlertTitle>
            <AlertDescription>
              {schemaMissing
                ? "Run db/migrations/20260866000000_event_registration_entry_fee.sql on your database, then reload this page."
                : loadMessage}
            </AlertDescription>
          </Alert>
        ) : null}

        {settings.isPending ? (
          <Skeleton className="h-56 w-full" />
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void saveForWorkspace();
            }}
          >
            <EntryFeeEditor form={form} patch={patch} providers={providers} scope="event" />
          </form>
        )}
      </CardContent>
    </Card>
  );
}
