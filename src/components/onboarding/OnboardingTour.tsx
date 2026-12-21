// One-time Getting Started tour entry point: shows the welcome dialog and
// starts a tour session. TourRunner (mounted at the root) drives the steps so
// the tour can follow the user into a tournament and its public page.

import { useEffect, useState } from "react";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  START_TOUR_EVENT,
  completeOnboarding,
  loadOnboarding,
} from "@/lib/onboarding/onboarding-store";
import { readTourSession, startTourSession } from "@/lib/onboarding/tour-flow";
import { audienceForRole, clampStep, tourStepsFor } from "@/lib/onboarding/tour-steps";

type Phase = "idle" | "loading" | "welcome";

export function OnboardingTour({
  userId,
  role,
  enabled,
}: {
  userId: string | null;
  role: string | null | undefined;
  /** False while blocking dialogs (org name, password change) are open. */
  enabled: boolean;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [resumeStep, setResumeStep] = useState(0);
  const audience = audienceForRole(role);
  const steps = tourStepsFor(audience);

  useEffect(() => {
    if (!enabled || !userId || phase !== "idle") return;
    // A tour already in progress in this tab (e.g. after refresh) resumes itself.
    if (readTourSession()?.userId === userId) return;
    setPhase("loading");
    void loadOnboarding(userId).then((state) => {
      if (state?.completed) {
        setPhase("idle");
        return;
      }
      setResumeStep(state?.currentStep ?? 0);
      setPhase("welcome");
    });
    // phase intentionally excluded: this runs once per enable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, userId]);

  useEffect(() => {
    const onReplay = () => {
      if (!userId) return;
      startTourSession({
        userId,
        audience,
        step: 0,
        replay: true,
        slug: null,
        noTournament: false,
      });
    };
    window.addEventListener(START_TOUR_EVENT, onReplay);
    return () => window.removeEventListener(START_TOUR_EVENT, onReplay);
  }, [audience, userId]);

  // The welcome is offered once per account: starting or skipping records it
  // as done, so it never returns on refresh, sign-in or another device. The
  // tour stays replayable from Settings → Help & Support → Take a Tour.
  const skip = () => {
    if (!userId) return;
    setPhase("idle");
    void completeOnboarding(userId, resumeStep);
  };

  const start = () => {
    if (!userId) return;
    setPhase("idle");
    void completeOnboarding(userId, resumeStep);
    startTourSession({
      userId,
      audience,
      step: clampStep(resumeStep, steps.length),
      replay: true,
      slug: null,
      noTournament: false,
    });
  };

  return (
    <AlertDialog open={phase === "welcome"}>
      <AlertDialogContent onEscapeKeyDown={(e) => e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle>Welcome to ChessManager ♟</AlertDialogTitle>
          <AlertDialogDescription>
            Take a quick interactive tour to learn how to navigate ChessManager, manage
            registrations, run tournament rounds and share results.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="type-footnote text-muted-foreground">
          {resumeStep > 0
            ? `You stopped at step ${resumeStep + 1} of ${steps.length}. Pick up where you left off.`
            : `${steps.length} short steps · use Back and Next to go at your own pace.`}
        </p>
        <AlertDialogFooter>
          <Button type="button" variant="ghost" onClick={skip}>
            Skip tour
          </Button>
          <Button type="button" onClick={start}>
            {resumeStep > 0 ? "Resume Tour" : "Start Tour"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
