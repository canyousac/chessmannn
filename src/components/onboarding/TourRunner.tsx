// Runs an active Getting Started tour on whichever page the user is on —
// workspace, tournament detail or the public tournament page. Mounted once at
// the root so the tour can follow the user onto the public page.

import { useEffect, useRef, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { driver, type Driver } from "driver.js";
import "driver.js/dist/driver.css";
import { toast } from "sonner";

import { completeOnboarding, saveStep } from "@/lib/onboarding/onboarding-store";
import {
  DEMO_SLUG,
  TOUR_SESSION_EVENT,
  decideTourStep,
  readTourSession,
  writeTourSession,
  type NavTarget,
  type TourAction,
  type TourButton,
  type TourSession,
} from "@/lib/onboarding/tour-flow";
import { tourStepsFor } from "@/lib/onboarding/tour-steps";
import { publicTournamentPath } from "@/lib/registration/public-link";

function isVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

function findTarget(targets: string[]): Element | undefined {
  for (const name of targets) {
    const match = Array.from(document.querySelectorAll(`[data-tour="${name}"]`)).find(isVisible);
    if (match) return match;
  }
  return undefined;
}

function waitForTarget(targets: string[], timeoutMs: number, isCancelled: () => boolean) {
  return new Promise<Element | undefined>((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (isCancelled()) return resolve(undefined);
      const el = findTarget(targets);
      if (el || targets.length === 0 || Date.now() - started > timeoutMs) resolve(el);
      else window.setTimeout(tick, 100);
    };
    tick();
  });
}

const navKey = (to: NavTarget) => (to.kind === "list" ? "list" : `${to.kind}:${to.slug}`);

export function TourRunner() {
  const [session, setSession] = useState<TourSession | null>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const lastNav = useRef<string | null>(null);
  const activeDriver = useRef<Driver | null>(null);

  useEffect(
    () => () => {
      activeDriver.current?.destroy();
      activeDriver.current = null;
    },
    [],
  );

  useEffect(() => {
    setSession(readTourSession());
    const on = () => setSession(readTourSession());
    window.addEventListener(TOUR_SESSION_EVENT, on);
    return () => window.removeEventListener(TOUR_SESSION_EVENT, on);
  }, []);

  useEffect(() => {
    if (!session) {
      activeDriver.current?.destroy();
      activeDriver.current = null;
      return;
    }
    let cancelled = false;
    let actionTaken = false;
    const update = (next: TourSession | null) => {
      writeTourSession(next);
      setSession(next);
    };
    const go = (to: NavTarget) => {
      lastNav.current = navKey(to);
      if (to.kind === "list") void navigate({ to: "/workspace/tournaments" });
      else if (to.kind === "public") void navigate({ href: publicTournamentPath(to.slug) });
      else
        void navigate({
          to: "/tournaments/$slug",
          params: { slug: to.slug },
          search: to.tab ? { tab: to.tab } : {},
        });
    };

    const decision = decideTourStep(session, pathname);
    if (decision.kind === "adopt") {
      update({ ...session, slug: decision.slug });
      return;
    }
    if (decision.kind === "navigate") {
      // Already tried this destination and ended up elsewhere: recover.
      if (lastNav.current === navKey(decision.to) && decision.to.kind !== "list") {
        lastNav.current = null;
        update({ ...session, slug: null });
        toast.message("That tournament isn't available. Choose another one to continue.");
        return;
      }
      go(decision.to);
      return;
    }
    lastNav.current = null;

    const steps = tourStepsFor(session.audience);
    const index = Math.max(0, Math.min(session.step, steps.length - 1));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const config = {
      animate: !reducedMotion,
      duration: 200,
      allowClose: false,
      overlayClickBehavior: "none" as const,
      allowKeyboardControl: false,
      smoothScroll: !reducedMotion,
      stagePadding: 6,
      stageRadius: 10,
      popoverClass: "cm-tour-popover",
    };
    // Keep the overlay alive between steps so driver.js can move the spotlight
    // from the previous target instead of restarting the entire tour.
    const d = activeDriver.current ?? driver(config);
    activeDriver.current = d;
    d.setConfig(config);

    const act = (action: TourAction) => {
      if (cancelled || actionTaken) return;
      actionTaken = true;
      d.getState("popover")
        ?.footerButtons.querySelectorAll("button")
        .forEach((button: HTMLButtonElement) => {
          button.disabled = true;
        });
      const moveTo = (step: number, patch: Partial<TourSession> = {}) =>
        update({ ...session, ...patch, step });
      switch (action) {
        case "next":
          return moveTo(index + 1);
        case "prev":
          return moveTo(Math.max(0, index - 1));
        case "view-public":
          if (session.slug) go({ kind: "public", slug: session.slug });
          return;
        case "back-to-tournament":
          if (!session.slug) return;
          // From the public page's share step, continue at the Share control.
          go({ kind: "tournament", slug: session.slug });
          if (steps[index]?.id === "standings") moveTo(index + 1);
          return;
        case "choose-another":
          update({ ...session, slug: null, noTournament: false });
          go({ kind: "list" });
          return;
        case "continue-without":
          return moveTo(index, { noTournament: true });
        case "finish":
          void (async () => {
            const ok = await completeOnboarding(session.userId, index);
            if (!ok) toast.message("Tour finished. Progress will sync when you're back online.");
            update(null);
          })();
      }
    };

    void (async () => {
      const view = decision.view;
      const el = await waitForTarget(view.targets, view.required ? 4000 : 2500, () => cancelled);
      if (cancelled) return;
      let { title, description, buttons } = view;
      if (view.required && !el && view.missing) ({ title, description, buttons } = view.missing);
      if (view.selecting) {
        const count = el?.getAttribute("data-tournament-count");
        if (!el || count === "0") {
          // No tournaments yet: continue inside the read-only demo tournament.
          update({ ...session, slug: DEMO_SLUG, noTournament: false });
          return;
        }
      }
      void saveStep(session.userId, index, session.replay);
      const render = (b: TourButton) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = b.label;
        // Driver's next/prev classes are intercepted at document capture phase.
        // Custom actions must use our own classes for their click handlers to run.
        btn.className = b.primary ? "cm-tour-primary" : "cm-tour-secondary";
        btn.addEventListener("click", () => act(b.action));
        return btn;
      };
      d.highlight({
        ...(el && !(view.required && !el) ? { element: el } : {}),
        popover: {
          title,
          description,
          side: "bottom",
          align: "start",
          showButtons: ["next"],
          onPopoverRender: (popover) => {
            popover.footer.style.display = "flex";
            popover.progress.style.display = "block";
            popover.progress.textContent = `Step ${index + 1} of ${steps.length}`;
            popover.footerButtons.replaceChildren(...buttons.map(render));
          },
        },
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [session, pathname, navigate]);

  return null;
}
