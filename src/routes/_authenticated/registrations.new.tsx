// Registration creation wizard — five steps.
//
//   1. Tournament or event   which tournament or event the form belongs to
//   2. Details               the public name players see
//   3. Registration form     the questions, added one by one or from a template
//   4. Entry fee & rules     entry fee (existing tournament payment settings) + capacity
//   5. Publish               review, then publish or save as draft
//
// Every entity here is real: targets come from listRegistrationTargets, templates
// from the existing template registry, fields from the existing builder helpers,
// and creation/publishing go through the existing registration server functions.

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { ArrowLeft, CalendarRange, Check, Trophy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MobileProgress, MobileTopBar } from "@/components/mobile/mobile-ui";
import { CenterPanel, CenterTitleRow } from "@/components/registration/center/CenterShell";
import { QuickFieldList } from "@/components/registration/builder/QuickFieldList";
import { toastError } from "@/lib/errors/toast";
import { cn } from "@/lib/utils";
import {
  REGISTRATION_TEMPLATES,
  getRegistrationTemplate,
  applyTemplate,
  type RegistrationTemplateId,
} from "@/lib/registration/templates";
import { toDescriptors, validateBuilderForm } from "@/lib/registration/builder";
import type { BuilderField } from "@/lib/registration/builder";
import { DEFAULT_TOURNAMENT_SELECTION } from "@/lib/registration/tournamentSelection";
import {
  createRegistrationForm,
  listRegistrationTargets,
} from "@/services/registration/registrationWorkspace.functions";
import {
  publishRegistrationForm,
  saveRegistrationForm,
} from "@/services/registration/registrationForms.functions";
import {
  getPaymentProviderSelection,
  saveEventFormPaymentSettings,
  saveTournamentPaymentSettings,
} from "@/services/payment/organizationPayment.functions";
import { listSelectablePaymentProviders } from "@/lib/payment";
import type { PaymentProviderId } from "@/lib/payment/types";
import { validateCouponConfiguration } from "@/services/registration/registrationForms.schema";

export const Route = createFileRoute("/_authenticated/registrations/new")({
  head: () => ({
    meta: [
      { title: "New registration — ChessManager" },
      {
        name: "description",
        content:
          "Set up a registration form for one tournament, or one form that covers every tournament in an event.",
      },
      { property: "og:title", content: "New registration — ChessManager" },
      {
        property: "og:description",
        content:
          "Set up a registration form for one tournament, or one form that covers every tournament in an event.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  // `?eventId=` / `?tournamentId=` preselect the target when the wizard is
  // opened from Event or Tournament Settings, so the organizer never picks
  // the event or tournament a second time.
  validateSearch: (
    search: Record<string, unknown>,
  ): { eventId?: string; tournamentId?: string } => {
    const eventId = typeof search["eventId"] === "string" ? search["eventId"] : undefined;
    const tournamentId =
      typeof search["tournamentId"] === "string" ? search["tournamentId"] : undefined;
    return { ...(eventId ? { eventId } : {}), ...(tournamentId ? { tournamentId } : {}) };
  },
  component: NewRegistrationWizard,
});

const STEPS = [
  { key: "start", label: "Tournament or event" },
  { key: "details", label: "Display Details" },
  { key: "form", label: "Registration form" },
  { key: "fee", label: "Entry fee & rules" },
  { key: "publish", label: "Publish" },
] as const;

type TargetType = "tournament" | "event";

function NewRegistrationWizard() {
  const navigate = useNavigate();
  const { eventId: presetEventId, tournamentId: presetTournamentId } = Route.useSearch();

  const [step, setStep] = useState(0);
  const [targetType, setTargetType] = useState<TargetType>(presetEventId ? "event" : "tournament");
  const [targetId, setTargetId] = useState<string>(presetEventId ?? presetTournamentId ?? "");
  const [templateId, setTemplateId] = useState<RegistrationTemplateId | null>(null);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [fields, setFields] = useState<readonly BuilderField[]>([]);
  const [entryFee, setEntryFee] = useState("0");
  const [provider, setProvider] = useState<PaymentProviderId | "">("");
  // Event forms: one fee for every tournament, or a fee per tournament.
  const [feeMode, setFeeMode] = useState<"same" | "per">("same");
  const [perFees, setPerFees] = useState<Record<string, string>>({});
  const [capacity, setCapacity] = useState("");
  const [couponEnabled, setCouponEnabled] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [couponDiscount, setCouponDiscount] = useState("");

  const targetsFn = useServerFn(listRegistrationTargets);
  const createFn = useServerFn(createRegistrationForm);
  const saveFn = useServerFn(saveRegistrationForm);
  const publishFn = useServerFn(publishRegistrationForm);
  const savePaymentFn = useServerFn(saveTournamentPaymentSettings);
  const saveEventPaymentFn = useServerFn(saveEventFormPaymentSettings);

  const targetsQuery = useQuery({
    queryKey: ["registration-workspace", "targets"],
    queryFn: () => targetsFn({ data: undefined }),
  });

  const selectionFn = useServerFn(getPaymentProviderSelection);
  const selectionQuery = useQuery({
    queryKey: ["payment-provider-selection"],
    queryFn: () => selectionFn(),
  });
  const providers = listSelectablePaymentProviders(selectionQuery.data ?? {});
  const effectiveProvider: PaymentProviderId | "" = provider || (providers[0]?.id ?? "");

  const targets = useMemo<
    { id: string; name: string; tournaments?: { id: string; name: string }[] }[]
  >(() => {
    const data = targetsQuery.data;
    if (!data) return [];
    return targetType === "tournament"
      ? data.tournaments.map((row) => ({ id: row.id, name: row.name }))
      : data.events.map((row) => ({ id: row.id, name: row.name, tournaments: row.tournaments }));
  }, [targetsQuery.data, targetType]);
  const target = targets.find((row) => row.id === targetId);
  const eventTournaments = targetType === "event" ? (target?.tournaments ?? []) : [];
  // True when any tournament of the target ends up with a paid entry.
  const anyFeeCharged =
    targetType === "tournament" || feeMode === "same"
      ? Number(entryFee) > 0
      : eventTournaments.some((row) => Number(perFees[row.id] ?? 0) > 0);
  const couponEntryFee =
    targetType === "tournament" || feeMode === "same"
      ? Number(entryFee)
      : eventTournaments.length > 0
        ? Math.min(...eventTournaments.map((row) => Number(perFees[row.id] ?? 0)))
        : 0;
  const couponDiscountValue = couponDiscount.trim() === "" ? null : Number(couponDiscount);
  const couponError = validateCouponConfiguration(
    {
      coupon_enabled: couponEnabled,
      coupon_code: couponCode,
      coupon_discount: couponDiscountValue,
    },
    couponEntryFee,
  );
  const template = (templateId ? getRegistrationTemplate(templateId) : null) ?? null;
  const settings = template?.settings ?? REGISTRATION_TEMPLATES[0]!.settings;
  const builderIssues = validateBuilderForm(fields).issues;

  const resolvedName = name.trim() || (target ? `${target.name} registration` : "");

  const chooseTargetType = (next: TargetType) => {
    setTargetType(next);
    setTargetId("");
  };

  const chooseTemplate = (next: RegistrationTemplateId) => {
    setTemplateId(next);
    setFields(applyTemplate(next));
  };

  const chooseTarget = (id: string) => {
    setTargetId(id);
    if (!nameTouched) {
      const picked = targets.find((row) => row.id === id);
      setName(picked ? `${picked.name} registration` : "");
    }
  };

  const create = useMutation({
    mutationFn: async (publish: boolean) => {
      if (!target) throw new Error("Pick a tournament or an event first.");

      const created = await createFn({
        data: {
          target_type: targetType,
          target_id: target.id,
          name: resolvedName,
          template_id: templateId,
        },
      });

      const parsedCapacity = capacity.trim() === "" ? null : Math.max(1, Number(capacity));
      const fee = Number(entryFee);
      const payload = {
        // Address the form we just created, so publishing never lands on an
        // older form that already exists for the same tournament or event.
        form_id: created.form_id,
        ...(targetType === "tournament"
          ? { tournament_id: target.id }
          : { event_id: target.id, tournament_selection: DEFAULT_TOURNAMENT_SELECTION }),

        settings: {
          name: resolvedName,
          description: null,
          opens_at: null,
          // No deadline is set while creating; the rules panel owns it later.
          closes_at: null,
          capacity: parsedCapacity,
          waitlist_enabled: settings.waitlistEnabled,
          approval_mode: settings.approvalMode,
          duplicate_policy: settings.duplicatePolicy,
          confirmation_message: null,
          coupon_enabled: couponEnabled,
          coupon_code: couponEnabled ? couponCode.trim() : null,
          coupon_discount: couponEnabled ? Number(couponDiscount) : null,
        },
        fields: toDescriptors(fields).map((field) => ({ ...field })),
      };

      if (!couponEnabled) {
        if (publish) await publishFn({ data: payload });
        else await saveFn({ data: payload });
      }

      // Entry fee lives in the existing per-tournament payment settings. Event
      // forms deliberately follow each tournament's own fee.
      if (targetType === "tournament" && Number.isFinite(fee)) {
        if (fee === 0) {
          await savePaymentFn({
            data: {
              tournamentId: target.id,
              provider: null,
              entryFee: 0,
              currency: "INR",
              customInstructions: null,
              allowFreeRegistration: true,
            },
          });
        } else if (effectiveProvider) {
          await savePaymentFn({
            data: {
              tournamentId: target.id,
              provider: effectiveProvider,
              entryFee: fee,
              currency: "INR",
              customInstructions: null,
              allowFreeRegistration: false,
            },
          });
        }
      }

      // Event forms: save the fee to each tournament of the event — either the
      // same fee everywhere, or the fee entered for that tournament.
      if (targetType === "event" && target.tournaments) {
        for (const tournament of target.tournaments) {
          const tournamentFee = feeMode === "same" ? fee : Number(perFees[tournament.id] ?? 0);
          if (!Number.isFinite(tournamentFee)) continue;
          if (tournamentFee === 0) {
            await savePaymentFn({
              data: {
                tournamentId: tournament.id,
                provider: null,
                entryFee: 0,
                currency: "INR",
                customInstructions: null,
                allowFreeRegistration: true,
              },
            });
          } else if (effectiveProvider) {
            await savePaymentFn({
              data: {
                tournamentId: tournament.id,
                provider: effectiveProvider,
                entryFee: tournamentFee,
                currency: "INR",
                customInstructions: null,
                allowFreeRegistration: false,
              },
            });
          }
        }

        // The event's own fee lives on the registration form itself — the
        // public flow charges it once on the parent registration and the fee
        // page reads it from there. Save the provider the organizer picked in
        // this wizard, so the fee page opens showing the chosen provider
        // instead of an empty one. Differing per-tournament fees cannot be
        // represented by the single event fee; a common fee is used when every
        // tournament fee matches, and otherwise the fee page stays the place
        // to set the one amount (players pay nothing until then, unchanged).
        const perValues = (target.tournaments ?? []).map((row) =>
          feeMode === "same" ? fee : Number(perFees[row.id] ?? 0),
        );
        const eventFee =
          feeMode === "same"
            ? fee
            : perValues.length > 0 && perValues.every((value) => value === perValues[0])
              ? (perValues[0] ?? 0)
              : 0;
        if (Number.isFinite(eventFee)) {
          if (eventFee === 0) {
            await saveEventPaymentFn({
              data: {
                formId: created.form_id,
                provider: null,
                entryFee: 0,
                currency: "INR",
                customInstructions: null,
                allowFreeRegistration: true,
              },
            });
          } else if (effectiveProvider) {
            await saveEventPaymentFn({
              data: {
                formId: created.form_id,
                provider: effectiveProvider,
                entryFee: eventFee,
                currency: "INR",
                customInstructions: null,
                allowFreeRegistration: false,
              },
            });
          }
        }
      }

      // When enabled, validate and save the coupon only after its current entry
      // fee has been written to the existing payment settings.
      if (couponEnabled) {
        if (publish) await publishFn({ data: payload });
        else await saveFn({ data: payload });
      }

      return created.form_id;
    },
    onSuccess: (formId, publish) => {
      toast.success(publish ? "Registration published" : "Saved as draft");
      void navigate({ to: "/registrations/$formId", params: { formId } });
    },
    onError: (error) => toastError(error, "Could not create this registration form"),
  });

  const canContinue = () => {
    if (step === 0) return Boolean(target);
    if (step === 1) return resolvedName.length > 0;
    if (step === 2) return fields.length > 0 && builderIssues.length === 0;
    if (step === 3) {
      return (!anyFeeCharged || Boolean(effectiveProvider)) && !couponError;
    }
    return true;
  };

  const targetLabel = targetType === "event" ? "Event" : "Tournament";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6">
      <div className="sm:hidden">
        <MobileTopBar
          title="New registration"
          leading={
            step === 0 ? (
              <Link
                to="/registrations"
                search={{ tab: "all" as const }}
                className="inline-flex min-h-11 items-center px-2 text-[0.9375rem] text-text-accent"
              >
                Cancel
              </Link>
            ) : (
              <button
                type="button"
                className="inline-flex min-h-11 items-center px-2 text-[0.9375rem] text-text-accent"
                onClick={() => setStep((value) => Math.max(0, value - 1))}
              >
                Back
              </button>
            )
          }
        />
        <div className="pt-3">
          <MobileProgress step={step + 1} total={STEPS.length} />
          <p className="mt-2 text-[0.8125rem] text-text-secondary">
            Step {step + 1} of {STEPS.length} · {STEPS[step]!.label}
          </p>
        </div>
      </div>

      <Link
        to="/registrations"
        search={{ tab: "all" as const }}
        className="hidden items-center gap-1.5 type-caption-1 text-text-muted hover:text-text-secondary sm:inline-flex"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        Back to registrations
      </Link>

      <div className="hidden sm:block">
        <CenterTitleRow
          title="New registration"
          description={`Step ${step + 1} of ${STEPS.length} · ${STEPS[step]!.label}`}
        />
      </div>

      <nav aria-label="Registration progress" className="hidden sm:block">
        <ol className="flex w-full items-start" role="list">
          {STEPS.map((entry, index) => {
            const done = index < step;
            const active = index === step;
            return (
              <li
                key={entry.key}
                aria-current={active ? "step" : undefined}
                className="flex min-w-0 flex-1 flex-col items-center gap-2 last:flex-none"
              >
                <div className="flex w-full items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-full text-[0.75rem] font-semibold transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : done
                          ? "bg-primary/12 text-primary"
                          : "bg-control text-text-tertiary",
                    )}
                  >
                    {done ? <Check className="size-3.5" /> : index + 1}
                  </span>
                  {index < STEPS.length - 1 ? (
                    <span
                      aria-hidden="true"
                      className={cn("h-0.5 flex-1 rounded-full", done ? "bg-primary" : "bg-border")}
                    />
                  ) : null}
                </div>
                <span
                  className={cn(
                    "w-full truncate text-center text-[0.75rem] sm:text-left",
                    active
                      ? "font-semibold text-primary"
                      : done
                        ? "font-medium text-text-secondary"
                        : "text-text-tertiary",
                  )}
                >
                  {entry.label}
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      {step === 0 ? (
        <CenterPanel className="space-y-5">
          <div>
            <h2 className="text-[1.25rem] font-semibold tracking-[-0.015em]">
              What are you setting up?
            </h2>
            <p className="mt-1 type-footnote text-text-secondary">
              Pick one tournament, or one form that covers every tournament in an event.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <ChoiceCard
              selected={targetType === "tournament"}
              icon={<Trophy className="size-4" aria-hidden />}
              title="One tournament"
              description="A single standalone tournament with its own sign-up form."
              onSelect={() => chooseTargetType("tournament")}
            />
            <ChoiceCard
              selected={targetType === "event"}
              icon={<CalendarRange className="size-4" aria-hidden />}
              title="A whole event"
              description="One form for an event — players choose their tournaments while registering."
              onSelect={() => chooseTargetType("event")}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="wizard-target">{targetLabel} name</Label>
            {targetsQuery.isLoading ? (
              <Skeleton className="h-11 rounded-md" />
            ) : targets.length === 0 ? (
              <p className="type-footnote text-text-secondary">
                No {targetType === "event" ? "events" : "tournaments"} available yet.{" "}
                <Link to="/workspace/tournaments" className="text-text-accent hover:underline">
                  Create one first
                </Link>
                , then come back here.
              </p>
            ) : (
              <Select value={targetId} onValueChange={chooseTarget}>
                <SelectTrigger id="wizard-target" className="min-h-11">
                  <SelectValue
                    placeholder={`Choose ${targetType === "event" ? "an" : "a"} ${targetLabel.toLowerCase()}`}
                  />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((row) => (
                    <SelectItem key={row.id} value={row.id}>
                      {row.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </CenterPanel>
      ) : null}

      {step === 1 ? (
        <CenterPanel className="space-y-4">
          <div>
            <h2 className="text-[1.25rem] font-semibold tracking-[-0.015em]">
              {target?.name ?? targetLabel} — {targetLabel.toLowerCase()} details
            </h2>
            <p className="mt-1 type-footnote text-text-secondary">
              This is what players see on the public registration page. The{" "}
              {targetLabel.toLowerCase()} itself keeps its own name and settings.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="wizard-name">Registration name</Label>
            <Input
              id="wizard-name"
              className="min-h-11"
              value={name}
              placeholder={target ? `${target.name} registration` : ""}
              onChange={(event) => {
                setNameTouched(true);
                setName(event.target.value);
              }}
            />
          </div>
        </CenterPanel>
      ) : null}

      {step === 2 ? (
        <CenterPanel className="space-y-5">
          <div>
            <h2 className="text-[1.25rem] font-semibold tracking-[-0.015em]">
              What should players fill in?
            </h2>
            <p className="mt-1 type-footnote text-text-secondary">
              Add the questions you need. System fields stay once added; anything else can be
              removed.
            </p>
          </div>

          <QuickFieldList fields={fields} onChange={setFields} />

          {builderIssues.length > 0 ? (
            <ul className="text-destructive type-caption-1">
              {builderIssues.map((issue) => (
                <li key={issue.message}>{issue.message}</li>
              ))}
            </ul>
          ) : null}

          <div className="flex items-center gap-3 pt-1">
            <span className="h-px flex-1 bg-border" aria-hidden />
            <span className="type-caption-2 uppercase tracking-wide text-text-muted">
              Or start from a template
            </span>
            <span className="h-px flex-1 bg-border" aria-hidden />
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {REGISTRATION_TEMPLATES.map((entry) => (
              <ChoiceCard
                key={entry.id}
                selected={templateId === entry.id}
                title={entry.name}
                description={entry.description}
                onSelect={() => chooseTemplate(entry.id)}
              />
            ))}
          </div>
        </CenterPanel>
      ) : null}

      {step === 3 ? (
        <CenterPanel className="space-y-4">
          <div>
            <h2 className="text-[1.25rem] font-semibold tracking-[-0.015em]">
              Entry fee &amp; rules
            </h2>
            <p className="mt-1 type-footnote text-text-secondary">
              {targetType === "event"
                ? "Choose how the entry fee applies to the tournaments of this event."
                : "Free entry is ready to go. To charge an entry fee, enter the amount and pick how players will pay."}
            </p>
          </div>
          {targetType === "tournament" ? (
            <div className="space-y-2">
              <Label htmlFor="wizard-fee">Entry fee</Label>
              <Input
                id="wizard-fee"
                type="number"
                min={0}
                className="min-h-11"
                value={entryFee}
                onChange={(event) => setEntryFee(event.target.value)}
              />
              {Number(entryFee) > 0 ? (
                <p className="type-caption-1 text-text-muted">
                  A paid entry needs a payment method — pick how players will pay below.
                </p>
              ) : null}
            </div>
          ) : null}
          {targetType === "event" ? (
            <div className="space-y-3">
              <Label>How should the entry fee apply to the tournaments?</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                <ChoiceCard
                  selected={feeMode === "same"}
                  title="Same fee for all tournaments"
                  description="One fee and payment method applied to every tournament."
                  onSelect={() => setFeeMode("same")}
                />
                <ChoiceCard
                  selected={feeMode === "per"}
                  title="Different fee per tournament"
                  description="Set a separate fee for each tournament."
                  onSelect={() => setFeeMode("per")}
                />
              </div>
              {feeMode === "same" ? (
                <div className="space-y-2">
                  <Label htmlFor="wizard-fee">Entry fee</Label>
                  <Input
                    id="wizard-fee"
                    type="number"
                    min={0}
                    className="min-h-11"
                    value={entryFee}
                    onChange={(event) => setEntryFee(event.target.value)}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  {eventTournaments.map((tournament) => (
                    <div key={tournament.id} className="space-y-2">
                      <Label htmlFor={`wizard-fee-${tournament.id}`}>{tournament.name}</Label>
                      <Input
                        id={`wizard-fee-${tournament.id}`}
                        type="number"
                        min={0}
                        className="min-h-11"
                        value={perFees[tournament.id] ?? "0"}
                        onChange={(event) =>
                          setPerFees((prev) => ({ ...prev, [tournament.id]: event.target.value }))
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
              {anyFeeCharged ? (
                <p className="type-caption-1 text-text-muted">
                  A paid entry needs a payment method — pick how players will pay below.
                </p>
              ) : null}
            </div>
          ) : null}
          {anyFeeCharged ? (
            <div className="space-y-2">
              <Label htmlFor="wizard-provider">Payment method</Label>
              {selectionQuery.isLoading ? (
                <Skeleton className="h-11 rounded-md" />
              ) : providers.length === 0 ? (
                <p className="type-footnote text-text-warning">
                  No payment method is available yet. Set one up under Payments after publishing.
                </p>
              ) : (
                <Select
                  value={effectiveProvider}
                  onValueChange={(value) => setProvider(value as PaymentProviderId)}
                >
                  <SelectTrigger id="wizard-provider" className="min-h-11">
                    <SelectValue placeholder="Choose a payment method" />
                  </SelectTrigger>
                  <SelectContent>
                    {providers.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {entry.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="wizard-capacity">Capacity</Label>
            <Input
              id="wizard-capacity"
              type="number"
              min={1}
              className="min-h-11"
              placeholder="Unlimited"
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
            />
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <Label htmlFor="wizard-coupon-enabled">Enable coupon</Label>
            <Switch
              id="wizard-coupon-enabled"
              checked={couponEnabled}
              onCheckedChange={setCouponEnabled}
            />
          </div>
          {couponEnabled ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="wizard-coupon-code">Coupon code</Label>
                <Input
                  id="wizard-coupon-code"
                  maxLength={64}
                  placeholder="WELCOME50"
                  value={couponCode}
                  onChange={(event) => setCouponCode(event.currentTarget.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wizard-coupon-discount">Fixed discount amount (₹)</Label>
                <Input
                  id="wizard-coupon-discount"
                  type="number"
                  min="0.01"
                  max="1000000"
                  step="0.01"
                  placeholder="50"
                  value={couponDiscount}
                  onChange={(event) => setCouponDiscount(event.currentTarget.value)}
                />
              </div>
              {couponError ? (
                <p role="alert" className="text-destructive type-caption-1">
                  {couponError}
                </p>
              ) : null}
            </div>
          ) : null}
        </CenterPanel>
      ) : null}

      {step === 4 ? (
        <CenterPanel className="space-y-4">
          <div>
            <h2 className="text-[1.25rem] font-semibold tracking-[-0.015em]">Ready to publish</h2>
            <p className="mt-1 type-footnote text-text-secondary">
              Publishing creates the public link. You can change anything afterwards.
            </p>
          </div>
          <dl className="divide-y divide-border">
            <SummaryRow label={targetLabel} value={target?.name ?? "—"} />
            <SummaryRow label="Registration name" value={resolvedName || "—"} />
            <SummaryRow label="Starting template" value={template?.name ?? "Custom fields"} />
            <SummaryRow label="Questions" value={`${fields.length}`} />
            <SummaryRow label="Capacity" value={capacity.trim() === "" ? "Unlimited" : capacity} />
            {couponEnabled ? (
              <SummaryRow
                label="Coupon"
                value={`${couponCode.trim() || "—"} · ₹${couponDiscount || "—"} off`}
              />
            ) : null}
            {targetType === "tournament" ? (
              <SummaryRow
                label="Entry fee"
                value={
                  Number(entryFee) > 0
                    ? `₹${entryFee} · ${providers.find((p) => p.id === effectiveProvider)?.label ?? "Payment method not chosen"}`
                    : "Free"
                }
              />
            ) : null}
            {targetType === "event" ? (
              feeMode === "same" ? (
                <SummaryRow
                  label="Entry fee"
                  value={
                    Number(entryFee) > 0
                      ? `₹${entryFee} per tournament · ${providers.find((p) => p.id === effectiveProvider)?.label ?? "Payment method not chosen"}`
                      : "Free"
                  }
                />
              ) : (
                eventTournaments.map((tournament) => {
                  const tournamentFee = Number(perFees[tournament.id] ?? 0);
                  return (
                    <SummaryRow
                      key={tournament.id}
                      label={`Entry fee · ${tournament.name}`}
                      value={
                        tournamentFee > 0
                          ? `₹${perFees[tournament.id]} · ${providers.find((p) => p.id === effectiveProvider)?.label ?? "Payment method not chosen"}`
                          : "Free"
                      }
                    />
                  );
                })
              )
            ) : null}
          </dl>
        </CenterPanel>
      ) : null}

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-background/95 px-4 py-3 backdrop-blur-md sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
        <Button
          type="button"
          variant="outline"
          className="max-sm:hidden"
          disabled={step === 0 || create.isPending}
          onClick={() => setStep((value) => Math.max(0, value - 1))}
        >
          Back
        </Button>
        {step < STEPS.length - 1 ? (
          <Button
            type="button"
            className="max-sm:min-h-12 max-sm:w-full"
            disabled={!canContinue()}
            onClick={() => setStep((value) => Math.min(STEPS.length - 1, value + 1))}
          >
            Continue
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:flex-col-reverse">
            <Button
              type="button"
              variant="outline"
              className="max-sm:min-h-12 max-sm:w-full"
              disabled={create.isPending}
              onClick={() => create.mutate(false)}
            >
              Save as draft
            </Button>
            <Button
              type="button"
              className="max-sm:min-h-12 max-sm:w-full"
              disabled={create.isPending}
              onClick={() => create.mutate(true)}
            >
              {create.isPending ? "Publishing…" : "Publish registration"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function ChoiceCard({
  selected,
  icon,
  title,
  description,
  onSelect,
}: {
  selected: boolean;
  icon?: React.ReactNode;
  title: string;
  description: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "rounded-block border p-4 text-left transition-[border-color,background-color,box-shadow] duration-150",
        selected
          ? "border-primary bg-bg-accent shadow-[0_0_0_1px_var(--primary)]"
          : "border-border bg-surface-0 hover:border-text-tertiary",
      )}
    >
      <span className="flex items-center gap-2 text-[0.9375rem] font-semibold tracking-[-0.01em]">
        {icon}
        {title}
      </span>
      <span className="mt-1 block text-[0.8125rem] leading-relaxed text-text-secondary">
        {description}
      </span>
    </button>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-3">
      <dt className="text-[0.8125rem] text-text-secondary">{label}</dt>
      <dd className="text-[0.8125rem] font-semibold text-text-primary">{value}</dd>
    </div>
  );
}
