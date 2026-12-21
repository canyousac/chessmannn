import { useEffect, useRef, useState } from "react";
import { Building2, Mail, Monitor, Moon, Sun, Trophy, type LucideIcon } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { useTheme, type ThemePreference } from "@/hooks/useTheme";
import { cn } from "@/lib/utils";
import {
  ONBOARDING_PERSONAS,
  ONBOARDING_PERSONA_COPY,
  canCreateAcademy,
  finishDestination,
  intentFor,
  isOnboardingPersona,
  stepsFor,
  type OnboardingPersona,
} from "@/lib/onboarding/first-run";
import { saveFirstRun, savePersona, type FirstRunState } from "@/lib/onboarding/first-run-store";
import { organizationNameError } from "@/services/organization/organization-identity";
import type { AcademyRole } from "@/services/academy/academy-authorization";

const PERSONA_ICONS: Record<OnboardingPersona, LucideIcon> = {
  academy_owner: Building2,
  organizer: Trophy,
};

const THEMES: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export function FirstRunOnboarding({
  userId,
  role,
  initial,
  onSaveOrganizationName,
  onDone,
}: {
  userId: string;
  role: AcademyRole | null | undefined;
  initial: FirstRunState;
  onSaveOrganizationName: (name: string) => Promise<boolean>;
  onDone: () => void;
}) {
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  // Legacy personas (coach, player, …) are not offered here; they re-pick.
  const [persona, setPersona] = useState<OnboardingPersona | null>(
    isOnboardingPersona(initial.persona) ? initial.persona : null,
  );
  const intent = intentFor(persona, role);
  const mayNameAcademy = canCreateAcademy(role);
  const steps = stepsFor(persona);
  const [index, setIndex] = useState(() => Math.min(initial.step, steps.length - 1));
  const [orgName, setOrgName] = useState("");
  const [orgError, setOrgError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const step = steps[Math.min(index, steps.length - 1)];

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const go = (nextIndex: number, p = persona) => {
    setIndex(nextIndex);
    void saveFirstRun(userId, {
      step: nextIndex,
      completed: false,
      persona: p,
      intent: intentFor(p, role),
    });
  };

  const finish = async () => {
    setBusy(true);
    await saveFirstRun(userId, { step: index, completed: true, persona, intent });
    onDone();
    void navigate({ to: finishDestination(intent) });
  };

  // The last setup step leads straight into the app: no completion screen.
  const advance = () => (index + 1 >= steps.length ? void finish() : go(index + 1));

  const submitOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = organizationNameError(orgName);
    if (err) {
      setOrgError(err);
      return;
    }
    setOrgError(null);
    setBusy(true);
    const ok = await onSaveOrganizationName(orgName.trim());
    setBusy(false);
    if (ok) advance();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-run-heading"
      className="onboarding-backdrop fixed inset-0 z-[60] flex flex-col overflow-y-auto"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-5 py-10">
        <ChessManagerLogo iconOnly className="h-14 w-14" />
        <div key={step} className="onboarding-step mt-8 flex w-full flex-col items-center">
          {step === "appearance" && (
            <>
              <Heading ref={headingRef} title="Welcome to ChessManager" />
              <p className="mt-3 text-center text-muted-foreground">
                Let's personalize your chess experience. Pick your look.
              </p>
              <div
                role="radiogroup"
                aria-label="Appearance"
                className="mt-8 grid w-full max-w-lg grid-cols-3 gap-3"
              >
                {THEMES.map((t) => (
                  <ChoiceCard
                    key={t.value}
                    icon={t.icon}
                    label={t.label}
                    selected={theme === t.value}
                    onSelect={() => setTheme(t.value)}
                  />
                ))}
              </div>
              <NextButton onClick={() => go(index + 1)}>Next</NextButton>
            </>
          )}

          {step === "persona" && (
            <>
              <Heading ref={headingRef} title="Which best describes you?" />
              <p className="mt-3 text-center text-muted-foreground">
                Choose how you want to use ChessManager. You can change your setup later.
              </p>
              <div
                role="radiogroup"
                aria-label="Role"
                className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2"
              >
                {ONBOARDING_PERSONAS.map((p) => (
                  <ChoiceCard
                    key={p}
                    icon={PERSONA_ICONS[p]}
                    label={ONBOARDING_PERSONA_COPY[p].label}
                    description={ONBOARDING_PERSONA_COPY[p].description}
                    selected={persona === p}
                    onSelect={() => setPersona(p)}
                    horizontal
                  />
                ))}
              </div>
              <NavRow
                onBack={() => go(index - 1)}
                nextDisabled={!persona}
                onNext={() => {
                  if (!persona) return;
                  void savePersona(persona);
                  go(index + 1, persona);
                }}
              />
            </>
          )}

          {step === "owner_setup" &&
            (mayNameAcademy ? (
              <form onSubmit={submitOrg} className="flex w-full max-w-md flex-col items-center">
                <Heading ref={headingRef} title="Set up your academy" />
                <p className="mt-3 text-center text-muted-foreground">
                  You're creating and configuring your own academy workspace. Its name appears on
                  your tournaments and public pages.
                </p>
                <div className="mt-8 w-full space-y-2">
                  <Label htmlFor="first-run-org">Academy or club name</Label>
                  <Input
                    id="first-run-org"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Kings Chess Academy"
                    aria-invalid={Boolean(orgError)}
                    aria-describedby={orgError ? "first-run-org-error" : "first-run-org-hint"}
                  />
                  {orgError ? (
                    <p id="first-run-org-error" className="text-sm text-destructive">
                      {orgError}
                    </p>
                  ) : (
                    <p id="first-run-org-hint" className="text-sm text-muted-foreground">
                      Joining an academy that already exists? Ask its admin to invite this email
                      instead.
                    </p>
                  )}
                </div>
                <NavRow onBack={() => go(index - 1)} nextLabel="Save" submit busy={busy} />
              </form>
            ) : (
              <>
                <Mail className="h-10 w-10 text-foreground" aria-hidden />
                <Heading ref={headingRef} title="Join your academy" className="mt-6" />
                <p className="mt-3 max-w-md text-center text-muted-foreground">
                  You're part of an academy that already exists. Its admin manages access: ask them
                  to invite this email, and your access appears the next time you sign in.
                </p>
                <NavRow onBack={() => go(index - 1)} onNext={advance} />
              </>
            ))}

          {step === "organizer_setup" && (
            <>
              <Trophy className="h-10 w-10 text-foreground" aria-hidden />
              <Heading ref={headingRef} title="Run your tournaments" className="mt-6" />
              <p className="mt-3 max-w-md text-center text-muted-foreground">
                Create tournaments, register players, generate pairings, manage rounds and publish
                results from your workspace. Organizing for an academy? Its admin can invite this
                email to give you access.
              </p>
              <NavRow onBack={() => go(index - 1)} onNext={advance} />
            </>
          )}
        </div>
      </div>
      <ol className="flex justify-center gap-2 pb-8" aria-label="Progress">
        {steps.map((s, i) => (
          <li
            key={s}
            aria-current={i === index ? "step" : undefined}
            className={cn(
              "h-2 rounded-full transition-all motion-reduce:transition-none",
              i === index ? "w-7 bg-foreground" : "w-2 bg-muted-foreground/40",
            )}
          >
            <span className="sr-only">
              Step {i + 1} of {steps.length}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Heading({
  title,
  className,
  ref,
}: {
  title: string;
  className?: string;
  ref: React.Ref<HTMLHeadingElement>;
}) {
  return (
    <h1
      id="first-run-heading"
      ref={ref}
      tabIndex={-1}
      className={cn(
        "text-center text-3xl font-semibold tracking-tight outline-none sm:text-4xl",
        className,
      )}
    >
      {title}
    </h1>
  );
}

function ChoiceCard({
  icon: Icon,
  label,
  description,
  selected,
  onSelect,
  horizontal = false,
}: {
  icon: LucideIcon;
  label: string;
  description?: string;
  selected: boolean;
  onSelect: () => void;
  horizontal?: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "onboarding-card rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        horizontal ? "flex items-start gap-3" : "flex flex-col items-center gap-3 py-6 text-center",
        selected ? "border-foreground bg-card" : "border-border/70 bg-card/60 hover:bg-card",
      )}
    >
      <Icon className="h-6 w-6 shrink-0 text-foreground" aria-hidden />
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        {description && (
          <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
        )}
      </span>
    </button>
  );
}

function NextButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      size="lg"
      className="mt-10 w-full max-w-md rounded-full"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}

function NavRow({
  onBack,
  onNext,
  nextDisabled,
  nextLabel = "Next",
  submit = false,
  busy = false,
}: {
  onBack: () => void;
  onNext?: () => void;
  nextDisabled?: boolean;
  nextLabel?: string;
  submit?: boolean;
  busy?: boolean;
}) {
  return (
    <div className="mt-10 flex w-full max-w-md gap-3">
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="flex-1 rounded-full"
        onClick={onBack}
      >
        Back
      </Button>
      <Button
        type={submit ? "submit" : "button"}
        size="lg"
        className="flex-1 rounded-full"
        onClick={submit ? undefined : onNext}
        disabled={nextDisabled || busy}
      >
        {nextLabel}
      </Button>
    </div>
  );
}
